// Abgleich mit beste.schule (SPEC 6.1): Stunden (letzter Schultag bis +7 Tage, großzügig ab −7),
// Klassenarbeiten/Hausaufgaben (bis +21 Tage) und schulfreie Tage. Schreibt nur Cache-Tabellen;
// nichts wird gelöscht – verschwundene Einträge werden inaktiv. Fällt beste.schule aus, bleibt die App
// mit manueller Fachwahl nutzbar; der Fehler steht in school_links.last_error (ohne Token).
import { db } from "./db.ts";
import { addDays, berlinToday } from "./dates.ts";
import { BESTE_SCHULE_BASE, BesteSchuleError, besteSchuleClient } from "./besteschule.ts";

export const SOURCE = "beste_schule";

export interface LinkRow {
  id: string;
  child_id: string;
  vault_secret_id: string | null;
  external_student_id: string | null;
  status: string;
}

export function besteSchuleBase(): string {
  return Deno.env.get("BESTE_SCHULE_BASE") || BESTE_SCHULE_BASE;
}

export async function readToken(secretId: string): Promise<string> {
  const { data, error } = await db().rpc("school_secret_read", { p_id: secretId });
  if (error || typeof data !== "string" || !data) throw new BesteSchuleError(0, "Der gespeicherte beste.schule-Zugang fehlt. Bitte im Elternbereich neu eintragen.");
  return data;
}

/** PostgREST-Liste für `in`/`not in` mit sicher gequoteten Werten. */
function pgList(values: string[]): string {
  return `(${values.map((v) => `"${v.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`).join(",")})`;
}

export async function syncLink(link: LinkRow, tokenCache = new Map<string, string>()): Promise<{ ok: boolean; error?: string; lessons?: number; events?: number }> {
  const today = berlinToday();
  const from = addDays(today, -7);
  const to = addDays(today, 21);
  const startedAt = new Date().toISOString();
  try {
    if (!link.vault_secret_id || !link.external_student_id) throw new BesteSchuleError(0, "Zugang unvollständig. Bitte im Elternbereich neu verbinden.");
    let token = tokenCache.get(link.vault_secret_id);
    if (!token) {
      token = await readToken(link.vault_secret_id);
      tokenCache.set(link.vault_secret_id, token);
    }
    const client = besteSchuleClient(token, besteSchuleBase());
    const [days, noSchool] = await Promise.all([
      client.days(link.external_student_id, from, to),
      client.noSchoolDates(link.external_student_id),
    ]);

    // Stunden
    if (days.lessons.length) {
      const rows = days.lessons.map((l) => ({
        child_id: link.child_id, date: l.date, period: l.period, subject: l.subject, subject_short: l.subject_short,
        cancelled: l.cancelled, note: l.topic, source: SOURCE, active: true,
      }));
      const { error } = await db().from("lessons").upsert(rows, { onConflict: "child_id,date,period,source" });
      if (error) throw new Error(`lessons: ${error.message}`);
    }
    // Stunden, die im Zeitraum nicht mehr vorkommen → inaktiv
    for (const date of new Set([...days.lessons.map((l) => l.date)])) {
      const periods = days.lessons.filter((l) => l.date === date).map((l) => String(l.period));
      await db().from("lessons").update({ active: false }).eq("child_id", link.child_id).eq("source", SOURCE).eq("date", date)
        .not("period", "in", `(${periods.join(",")})`);
    }

    // Klassenarbeiten / Hausaufgaben
    if (days.events.length) {
      const rows = days.events.map((e) => ({
        child_id: link.child_id, kind: e.kind, subject: e.subject, subject_short: e.subject_short, date: e.date,
        title: e.title, external_id: e.external_id, source: SOURCE, active: true, seen_at: startedAt,
      }));
      const { error } = await db().from("school_events").upsert(rows, { onConflict: "child_id,source,external_id" });
      if (error) throw new Error(`school_events: ${error.message}`);
    }
    let stale = db().from("school_events").update({ active: false }).eq("child_id", link.child_id).eq("source", SOURCE)
      .gte("date", from).lte("date", to).eq("active", true);
    if (days.events.length) stale = stale.not("external_id", "in", pgList(days.events.map((e) => e.external_id)));
    const { error: staleErr } = await stale;
    if (staleErr) throw new Error(`school_events stale: ${staleErr.message}`);

    // Schulfreie Tage (nur sinnvoller Zeitraum)
    const free = [...new Set([...noSchool, ...days.no_school])].filter((d) => d >= addDays(today, -400) && d <= addDays(today, 400));
    if (free.length) {
      const { error } = await db().from("school_free_days").upsert(
        free.map((date) => ({ child_id: link.child_id, date, source: SOURCE })),
        { onConflict: "child_id,date,source", ignoreDuplicates: true },
      );
      if (error) throw new Error(`school_free_days: ${error.message}`);
    }

    await db().from("school_links").update({ status: "ok", last_sync_at: startedAt, last_error: null }).eq("id", link.id);
    return { ok: true, lessons: days.lessons.length, events: days.events.length };
  } catch (e) {
    const msg = e instanceof BesteSchuleError ? e.message : "Der Abgleich ist fehlgeschlagen. Er wird beim nächsten Mal wiederholt.";
    if (!(e instanceof BesteSchuleError)) console.error("sync_school:", e instanceof Error ? e.message : String(e));
    await db().from("school_links").update({ status: "error", last_error: msg }).eq("id", link.id);
    return { ok: false, error: msg };
  }
}

export async function syncLinks(links: LinkRow[]) {
  const cache = new Map<string, string>();
  const results = [];
  for (const l of links) results.push({ child_id: l.child_id, ...(await syncLink(l, cache)) });
  return results;
}
