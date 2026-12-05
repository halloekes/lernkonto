// KI-Verbrauch im laufenden Monat (Europe/Berlin), nur für das Hauptkonto der Familie.
// Liest ai_calls der Familienkinder serverseitig und gibt nur Summen zurück, keine einzelnen Aufrufe.
// Preise aus family_settings.ai_price_table; unbekannte Modelle werden gemeldet statt geschätzt.
import { db, loadSettings, requireParent } from "../../_shared/db.ts";
import { HttpError, json } from "../../_shared/http.ts";
import { berlinToday } from "../../_shared/dates.ts";
import { summarize, type CallRow, type PriceTable } from "../../_shared/ai_cost.ts";

const PAGE = 1000;

export default async function handler(req: Request): Promise<Response> {
  const caller = await requireParent(req);
  if (!caller.profile.is_owner) throw new HttpError(403, "Den KI-Verbrauch sieht nur das Hauptkonto der Familie.");
  const familyId = caller.profile.family_id;
  const settings = await loadSettings(familyId);

  const today = berlinToday();
  const month = today.slice(0, 7);
  // Ein Tag Puffer vor dem Monatsbeginn (UTC vs. Berlin), gefiltert wird danach nach Berliner Kalendertag.
  const since = new Date(`${month}-01T00:00:00Z`);
  since.setUTCDate(since.getUTCDate() - 1);

  const { data: kids, error: kidsErr } = await db()
    .from("profiles").select("id, display_name").eq("family_id", familyId).eq("role", "child").order("created_at");
  if (kidsErr) throw new HttpError(500, "Die Kinder konnten nicht geladen werden.", kidsErr.message);
  const childIds = (kids ?? []).map((k) => k.id as string);

  const calls: CallRow[] = [];
  if (childIds.length) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db()
        .from("ai_calls")
        .select("child_id, session_id, model, input_tokens, output_tokens, created_at")
        .in("child_id", childIds)
        .gte("created_at", since.toISOString())
        .order("created_at")
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) throw new HttpError(500, "Der KI-Verbrauch konnte nicht geladen werden.", error.message);
      for (const r of data ?? []) {
        calls.push({
          child_id: r.child_id, session_id: r.session_id, model: r.model,
          input_tokens: r.input_tokens, output_tokens: r.output_tokens, day: berlinToday(new Date(r.created_at)),
        });
      }
      if ((data ?? []).length < PAGE) break;
    }
  }

  const completed: string[] = [];
  if (childIds.length) {
    const { data, error } = await db()
      .from("sessions").select("id").in("child_id", childIds).eq("status", "completed")
      .gte("date", `${month}-01`).lte("date", `${month}-31`);
    if (error) throw new HttpError(500, "Die Einheiten konnten nicht geladen werden.", error.message);
    for (const s of data ?? []) completed.push(s.id as string);
  }

  const summary = summarize({
    month,
    today,
    calls,
    children: (kids ?? []).map((k) => ({ id: k.id as string, name: k.display_name as string })),
    completedSessions: completed,
    table: settings.ai_price_table as PriceTable,
    budgetUsd: Number(settings.monthly_ai_budget_usd),
    configuredModels: [Deno.env.get("MODEL_MAIN") ?? "", Deno.env.get("MODEL_QUICK") ?? ""],
  });
  return json(summary);
}
