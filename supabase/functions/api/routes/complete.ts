// Zusammenfassung prüfen und Einheit abschließen (SPEC 5.2 Schritt 5, 5.3).
// Aura gibt es fürs Dranbleiben: Bedingung ist nur ein ernsthafter eigener Versuch, nicht richtige Antworten.
import { db, loadChildSettings, loadOwnSession, loadSettings, requireChild, requireStatus, setFlagged } from "../../_shared/db.ts";
import { HttpError, json, str, uuid } from "../../_shared/http.ts";
import { callJson, checkDailyLimit, kindText, systemPrompt } from "../../_shared/ai.ts";
import { accountStatus, loadLearnedDays, withoutAuraForm } from "../../_shared/account.ts";
import { berlinToday } from "../../_shared/dates.ts";
import { childProgress } from "../../_shared/progress.ts";
import { bookUnitStars, learnedThisWeek, starStatus } from "../../_shared/stars.ts";
import { blitzInfo } from "../../_shared/blitz.ts";
import { reachedNow, teamStatus } from "../../_shared/team.ts";
import { decide, precheck, SUMMARY_RULES } from "../../_shared/summary.ts";
import { SUMMARY_EXCUSE, SUMMARY_SHORT, TASK_STILL_OPEN, TASKS_NOT_READY } from "../../_shared/wording.ts";
import { completeGate } from "../../_shared/task_step.ts";
import { loadState } from "../../_shared/task_store.ts";

const SCHEMA = {
  type: "object",
  properties: {
    ok: { type: "boolean" },
    unsinn: { type: "boolean" },
    kommentar: { type: "string" },
    sorge: { type: "boolean" },
  },
  required: ["ok", "unsinn", "kommentar", "sorge"],
  additionalProperties: false,
};

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const session = await loadOwnSession(caller, uuid(body, "session_id"));
  const settings = await loadSettings(caller.profile.family_id);
  const opts = await loadChildSettings(caller.userId);

  if (session.status === "completed") {
    return json({
      ok: true, kommentar: "Diese Einheit ist schon abgeschlossen.", already_completed: true,
      ...withoutAuraForm(await accountStatus(caller.userId, settings), opts.stars_enabled),
      ...(opts.stars_enabled ? { stars: await starStatus(caller.userId) } : {}),
    });
  }
  if (session.status === "started" || session.status === "tasks_done") {
    // Selbstheilung (docs/DECISIONS.md 119): alles erledigt, aber Status noch „started“ → nachziehen und abschließen;
    // ist wirklich noch eine Aufgabe offen, sagt die Antwort welche, und die App springt hin.
    const { tasks: rows, helpOf } = await loadState(session.id);
    const gate = completeGate(session.status, rows, helpOf);
    if (!gate.ok) {
      return json({
        error: gate.openIdx ? TASK_STILL_OPEN.replace("{n}", String(gate.openIdx)) : TASKS_NOT_READY,
        open_idx: gate.openIdx,
      }, 409);
    }
    if (gate.heal) {
      await db().from("sessions").update({ status: "tasks_done" }).eq("id", session.id).eq("status", "started");
      session.status = "tasks_done";
    }
  }
  requireStatus(session, "tasks_done");

  const summary = str(body, "summary", { max: 1000 });
  // Nur Ausreden abfangen (docs/DECISIONS.md 101): zu kurz oder „weiß nicht“ → ohne KI, zählt nicht als Versuch
  const pre = precheck(summary);
  if (pre) return json({ ok: false, kommentar: pre === "short" ? SUMMARY_SHORT : SUMMARY_EXCUSE });
  await checkDailyLimit(caller.userId, settings);

  const { data: tasks } = await db().from("session_tasks").select("question").eq("session_id", session.id).order("idx");
  const rules = SUMMARY_RULES;

  const result = await callJson<{ ok: boolean; unsinn: boolean; kommentar: string; sorge: boolean }>({
    caller,
    sessionId: session.id,
    purpose: "complete",
    kind: "quick",
    system: systemPrompt(caller.profile.grade, rules, settings.school_state),
    messages: [{
      role: "user",
      content: `Fach: ${session.subject}\nWo das Kind hing: ${kindText(session.struggle)}\nAufgaben waren:\n${(tasks ?? []).map((t) => `– ${t.question}`).join("\n")}\n\nZusammenfassung des Kindes: ${kindText(summary)}`,
    }],
    schema: SCHEMA,
    maxTokens: 1500,
    effort: "low",
    validate: (v) => {
      const o = v as { ok?: unknown; unsinn?: unknown; kommentar?: unknown; sorge?: unknown };
      if (typeof o?.ok !== "boolean" || typeof o.kommentar !== "string" || typeof o.sorge !== "boolean") return null;
      return { ok: o.ok, unsinn: o.unsinn === true, kommentar: o.kommentar.trim(), sorge: o.sorge };
    },
  });

  if (result.sorge) await setFlagged(session.id);
  await db().from("sessions").update({ reflection_attempts: session.reflection_attempts + 1 }).eq("id", session.id);
  // Spätestens der zweite geprüfte Versuch zählt, wenn er kein Unsinn ist
  const verdict = decide(session.reflection_attempts + 1, result);
  if (!verdict.ok) return json({ ok: false, kommentar: verdict.kommentar });

  const today = berlinToday();
  const learnedBefore = await loadLearnedDays(caller.userId, today);

  // Abschließen. Geld wird seit dem 5.12.2026 nicht mehr gebucht (Tabelle ledger bleibt unverändert).
  const { data: done, error: upErr } = await db().from("sessions")
    .update({ status: "completed", reflection: summary })
    .eq("id", session.id).eq("status", "tasks_done").select("id");
  if (upErr) throw new HttpError(500, "Die Einheit konnte nicht abgeschlossen werden.", upErr.message);
  const newDay = !!done?.length && !learnedBefore.includes(today);

  // Sterne an: Einheit, Prüfungsbonus, Wochenziel (je einmal pro Tag bzw. Woche, die Datenbank sichert das ab)
  let stars_part: Record<string, unknown> = {};
  if (opts.stars_enabled) {
    const week = learnedThisWeek(today, [...learnedBefore, today]);
    const credited = await bookUnitStars(caller.userId, session.id, today, settings, session.mode === "exam_prep", week);
    stars_part = { stars: { ...(await starStatus(caller.userId)), credited } };
  }

  const status = await accountStatus(caller.userId, settings);
  return json({
    progress: await childProgress(caller.userId, settings, { ...status, stars_enabled: opts.stars_enabled }).catch(() => null),
    ok: true,
    nickname: caller.profile.nickname,
    kommentar: verdict.kommentar,
    already_booked_today: !newDay,
    blitz_available: (await blitzInfo(caller.userId, today).catch(() => null))?.available === true,
    ...(await (async () => {
      // Teamziel: Hat genau dieser Abschluss das Ziel erreicht? (neuer Lerntag zählt einen Schritt)
      const team = await teamStatus(caller.profile.family_id, settings, today).catch(() => null);
      if (!team) return {};
      const { count, ...shown } = team;
      return { team: { ...shown, reached_now: newDay && reachedNow(count - 1, count, team.of) } };
    })()),
    ...withoutAuraForm(status, opts.stars_enabled),
    ...stars_part,
  });
}
