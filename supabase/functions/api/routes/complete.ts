// Zusammenfassung prüfen und Einheit abschließen (SPEC 5.2 Schritt 5, 5.3).
// Geld gibt es fürs Dranbleiben: Bedingung ist nur ein ernsthafter eigener Versuch, nicht richtige Antworten.
import { db, loadChildSettings, loadOwnSession, loadSettings, requireChild, requireStatus, setFlagged } from "../../_shared/db.ts";
import { HttpError, json, str, uuid } from "../../_shared/http.ts";
import { callJson, checkDailyLimit, kindText, systemPrompt } from "../../_shared/ai.ts";
import { accountStatus, earningFor, loadLearnedDays, withoutAuraForm, withoutMoney } from "../../_shared/account.ts";
import { berlinToday } from "../../_shared/dates.ts";
import { childProgress } from "../../_shared/progress.ts";
import { bookUnitStars, learnedThisWeek, starStatus } from "../../_shared/stars.ts";
import { blitzInfo } from "../../_shared/blitz.ts";
import { reachedNow, teamStatus } from "../../_shared/team.ts";

const SCHEMA = {
  type: "object",
  properties: {
    ok: { type: "boolean" },
    kommentar: { type: "string" },
    sorge: { type: "boolean" },
  },
  required: ["ok", "kommentar", "sorge"],
  additionalProperties: false,
};

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const session = await loadOwnSession(caller, uuid(body, "session_id"));
  const settings = await loadSettings(caller.profile.family_id);
  const opts = await loadChildSettings(caller.userId);
  const money = opts.money_enabled;

  if (session.status === "completed") {
    return json({
      ok: true, kommentar: "Diese Einheit ist schon abgeschlossen.", already_completed: true,
      ...withoutAuraForm(withoutMoney(await accountStatus(caller.userId, settings, money), money), opts.stars_enabled),
      ...(opts.stars_enabled ? { stars: await starStatus(caller.userId) } : {}),
    });
  }
  requireStatus(session, "tasks_done");

  const summary = str(body, "summary", { max: 1000 });
  if (summary.length < 15 || summary.split(/\s+/).length < 4) {
    return json({ ok: false, kommentar: "Schreib ein bis zwei ganze Sätze in deinen eigenen Worten: Was hast du heute verstanden?" });
  }
  await checkDailyLimit(caller.userId, settings);

  const { data: tasks } = await db().from("session_tasks").select("question").eq("session_id", session.id).order("idx");
  const rules = `Prüfe die Zusammenfassung des Kindes. Frage: Ist das ein ernsthafter eigener Versuch, in eigenen Worten zu sagen, was es gelernt hat, mit Bezug zum Thema?
– Es muss nicht fachlich perfekt sein. Fehler sind erlaubt.
– Nein bei: „weiß nicht“, Unsinn, Themenfremdem, wörtlich kopierten Aufgabentexten oder nur einem Wort.
„kommentar“: ein freundlicher Satz an das Kind. Bei nein: sag, was fehlt. Bei ja: kurze ehrliche Rückmeldung, ggf. eine kleine Korrektur.
„sorge“: true, wenn der Text Anzeichen von Belastung oder Gefahr zeigt.`;

  const result = await callJson<{ ok: boolean; kommentar: string; sorge: boolean }>({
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
      const o = v as { ok?: unknown; kommentar?: unknown; sorge?: unknown };
      if (typeof o?.ok !== "boolean" || typeof o.kommentar !== "string" || typeof o.sorge !== "boolean") return null;
      return { ok: o.ok, kommentar: o.kommentar.trim(), sorge: o.sorge };
    },
  });

  if (result.sorge) await setFlagged(session.id);
  await db().from("sessions").update({ reflection_attempts: session.reflection_attempts + 1 }).eq("id", session.id);
  if (!result.ok) return json({ ok: false, kommentar: result.kommentar });

  const today = berlinToday();
  const learnedBefore = await loadLearnedDays(caller.userId, today);

  // Taschengeld an: abschließen und Tagesbetrag/Bonus buchen. Aus: nur abschließen, nichts ins Ledger.
  let money_part: Record<string, unknown> = {};
  let newDay: boolean;
  if (money) {
    const earning = await earningFor(caller.userId, settings, today);
    const { data: booked, error } = await db().rpc("complete_session_and_book", {
      p_session: session.id,
      p_reflection: summary,
      p_date: today,
      p_day_cents: earning.alreadyBookedToday ? 0 : earning.dayCents,
      p_bonus_cents: earning.alreadyBookedToday ? 0 : earning.bonusCents,
    });
    if (error) throw new HttpError(500, "Die Gutschrift konnte nicht gebucht werden.", error.message);
    const dayBooked = Boolean((booked as { day_booked?: boolean })?.day_booked);
    const bonusBooked = Boolean((booked as { bonus_booked?: boolean })?.bonus_booked);
    money_part = { credited_cents: dayBooked ? earning.dayCents : 0, bonus_cents: bonusBooked ? earning.bonusCents : 0 };
    newDay = dayBooked;
  } else {
    const { data: done, error: upErr } = await db().from("sessions")
      .update({ status: "completed", reflection: summary })
      .eq("id", session.id).eq("status", "tasks_done").select("id");
    if (upErr) throw new HttpError(500, "Die Einheit konnte nicht abgeschlossen werden.", upErr.message);
    newDay = !!done?.length && !learnedBefore.includes(today);
  }

  // Sterne an: Einheit, Prüfungsbonus, Wochenziel (je einmal pro Tag bzw. Woche, die Datenbank sichert das ab)
  let stars_part: Record<string, unknown> = {};
  if (opts.stars_enabled) {
    const week = learnedThisWeek(today, [...learnedBefore, today]);
    const credited = await bookUnitStars(caller.userId, session.id, today, settings, session.mode === "exam_prep", week);
    stars_part = { stars: { ...(await starStatus(caller.userId)), credited } };
  }

  const status = await accountStatus(caller.userId, settings, money);
  return json({
    progress: await childProgress(caller.userId, settings, { ...status, stars_enabled: opts.stars_enabled }).catch(() => null),
    ok: true,
    nickname: caller.profile.nickname,
    kommentar: result.kommentar,
    already_booked_today: !newDay,
    blitz_available: (await blitzInfo(caller.userId, today).catch(() => null))?.available === true,
    ...(await (async () => {
      // Teamziel: Hat genau dieser Abschluss das Ziel erreicht? (neuer Lerntag zählt einen Schritt)
      const team = await teamStatus(caller.profile.family_id, settings, today).catch(() => null);
      if (!team) return {};
      const { count, ...shown } = team;
      return { team: { ...shown, reached_now: newDay && reachedNow(count - 1, count, team.of) } };
    })()),
    ...withoutAuraForm(withoutMoney({ ...status, ...money_part }, money), opts.stars_enabled),
    ...stars_part,
  });
}
