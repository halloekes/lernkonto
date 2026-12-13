// Aufgaben nacheinander (docs/DECISIONS.md 109 ff., 115 ff.): jede Aufgabe einzeln prüfen, sofort Rückmeldung.
// Aktionen: state (Zwischenstand, z. B. nach Neuladen), hint („Tipp zeigen“ vor dem ersten Versuch), check (eine
// Antwort prüfen), tip („Tipp bitte“ nach einem falschen Versuch, ein KI-Hinweis ohne Ergebnis), reveal („Keine
// Ahnung – zeig mir den Lösungsweg“). Höchstens 3 Versuche und 2 Tipps; nach dem 3. falschen Versuch wird der
// Lösungsweg automatisch aufgedeckt. Die Musterlösung verlässt den Server erst dann (solutionVisible).
import type Anthropic from "npm:@anthropic-ai/sdk@1.14.0";
import { db, loadChildSettings, loadOwnSession, loadSettings, requireChild, requireStatus, setFlagged, type Caller, type SessionRow } from "../../_shared/db.ts";
import { HttpError, json, str, uuid } from "../../_shared/http.ts";
import { callJson, checkDailyLimit, kindText, photoBlocks, systemPrompt } from "../../_shared/ai.ts";
import type { HelpStatus } from "../../_shared/help.ts";
import {
  allDone, attemptLines, attemptOf, attemptsUsed, canTip, extraOffer, extraTaskCount, hasRealAttempt, lastBatch, MAX_EXTRA_ROUNDS, mistakeTasks, REVEAL_RULES, CHECK_RULES, currentIdx, helpOpen, isDone, isStuckAnswer, leaksResult, MAX_ATTEMPTS,
  nextAfter, publicTask, resultOf, TIP_RULES, tipsUsed, type StepTask,
} from "../../_shared/task_step.ts";
import { loadState, reveal, updateSession } from "../../_shared/task_store.ts";
import { extraRules, generateTasks } from "../../_shared/task_gen.ts";
import { differsInForm, normalizeApostrophes, sameAnswer } from "../../_shared/answer_norm.ts";
import { ANSWER_FORM_NOTE, EXTRA_LIMIT, EXTRA_NOT_YET, HELP_OPEN_HINT, TIP_FALLBACK, TIP_NONE_LEFT } from "../../_shared/wording.ts";

const SCHEMA = {
  type: "object",
  properties: {
    richtig: { type: "boolean" },
    kommentar: { type: "string" },
    hinweis: { type: "string" },
    sorge: { type: "boolean" },
  },
  required: ["richtig", "kommentar", "hinweis", "sorge"],
  additionalProperties: false,
};

const TIP_SCHEMA = {
  type: "object",
  properties: { tipp: { type: "string" }, sorge: { type: "boolean" } },
  required: ["tipp", "sorge"],
  additionalProperties: false,
};

/** „Noch ein Schwung?“: wie viele schon, ob anbieten, wie viel Aura ein abgeschlossener Schwung bringt (0 = ohne Aura). */
async function extraInfo(caller: Caller, session: SessionRow, done: boolean) {
  const [opts, settings] = await Promise.all([loadChildSettings(caller.userId), loadSettings(caller.profile.family_id)]);
  return {
    rounds: session.extra_rounds ?? 0,
    max: MAX_EXTRA_ROUNDS,
    offer: extraOffer(session, done),
    stars: opts.stars_enabled ? settings.stars_extra_round ?? 10 : 0,
  };
}

function stateJson(tasks: StepTask[], helpOf: Map<number, HelpStatus>) {
  return {
    tasks: tasks.map((t) => publicTask(t, helpOf.get(t.idx) ?? null)),
    current: currentIdx(tasks),
    done: allDone(tasks, helpOf),
  };
}

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const session = await loadOwnSession(caller, uuid(body, "session_id"));
  const action = String(body.action ?? "");

  if (action === "state") {
    const { tasks, helpOf } = await loadState(session.id);
    const st = stateJson(tasks, helpOf);
    return json({ ...st, extra: await extraInfo(caller, session, st.done) });
  }

  if (action === "no_more") {
    // „Nein, Schluss für heute“: nach Neuladen direkt zur Zusammenfassung
    requireStatus(session, "started", "tasks_done");
    await db().from("sessions").update({ extra_declined: true }).eq("id", session.id);
    return json({ ok: true });
  }

  if (action === "more") return await moreTasks(caller, session);

  requireStatus(session, "started");
  const idx = Number(body.idx);
  if (!Number.isInteger(idx) || idx < 1 || idx > 40) throw new HttpError(400, "Die Anfrage war ungültig.", "bad idx");
  const { tasks, helpOf } = await loadState(session.id);
  const task = tasks.find((t) => t.idx === idx);
  if (!task) throw new HttpError(404, "Diese Aufgabe gibt es nicht.");
  const help = helpOf.get(idx) ?? null;

  if (action === "hint") {
    // „Tipp zeigen“ (fester Tipp aus der Aufgabe) nur vor dem ersten Versuch; zählt als einer der 2 Tipps
    if (!task.hint_shown && attemptsUsed(task) === 0 && !isDone(task)) {
      await db().from("session_tasks").update({ hint_shown: true }).eq("session_id", session.id).eq("idx", idx);
      task.hint_shown = true;
      await updateSession(session, tasks, helpOf);
    }
    return json({ hint: task.hint });
  }

  if (action === "reveal") {
    // „Keine Ahnung – zeig mir den Lösungsweg“: erst jetzt verlässt die Musterlösung den Server
    if (!isDone(task)) {
      await reveal(session.id, idx, "button");
      await addRevealNote(caller, session, task);
    }
    const fresh = await loadState(session.id);
    const extraBooked = await updateSession(session, fresh.tasks, fresh.helpOf);
    return json({ ...stateJson(fresh.tasks, fresh.helpOf), idx, next: "revealed", extra_booked: extraBooked });
  }

  if (action === "tip") {
    if (helpOpen(help)) throw new HttpError(409, HELP_OPEN_HINT);
    if (!canTip(task)) {
      // doppelt angetippt: den letzten Tipp nochmal zeigen; sonst freundlich „keine Tipps mehr“
      return json({ ...stateJson(tasks, helpOf), idx, tip: task.tips.at(-1)?.text ?? null, message: TIP_NONE_LEFT, limit: true });
    }
    const settings = await loadSettings(caller.profile.family_id);
    await checkDailyLimit(caller.userId, settings);
    const text = await makeTip(caller, session, task, settings.school_state);
    const tips = [...task.tips, { text, at: new Date().toISOString() }];
    // nur speichern, wenn sich die Tipps inzwischen nicht geändert haben (doppelte Anfrage)
    const { data: saved, error } = await db().from("session_tasks").update({ tips })
      .eq("session_id", session.id).eq("idx", idx).eq("tips", JSON.stringify(task.tips)).select("idx");
    if (error) throw new HttpError(500, "Der Tipp konnte nicht gespeichert werden.", error.message);
    const fresh = await loadState(session.id);
    await updateSession(session, fresh.tasks, fresh.helpOf);
    const tip = saved?.length ? text : fresh.tasks.find((t) => t.idx === idx)?.tips.at(-1)?.text ?? text;
    return json({ ...stateJson(fresh.tasks, fresh.helpOf), idx, tip });
  }

  if (action !== "check") throw new HttpError(400, "Die Anfrage war ungültig.", "bad action");

  const attempt = attemptOf(task);
  // schon erledigt (z. B. doppelt angetippt oder nach Neuladen): Stand zurückgeben
  if (attempt === null) return json({ ...stateJson(tasks, helpOf), idx, next: "next", repeated: true });
  if (helpOpen(help)) throw new HttpError(409, HELP_OPEN_HINT);

  // Apostrophe vereinheitlichen (iPhone-Tastatur: ’), bevor geprüft und gespeichert wird
  const answer = normalizeApostrophes(str(body, "answer", { max: 500, optional: true }).trim());
  let correct = false;
  let comment = "";
  let note = "";
  let sorge = false;

  // „keine Ahnung“ o. Ä. zählt als falscher Versuch, ohne KI-Aufruf
  if (!isStuckAnswer(answer)) {
    const settings = await loadSettings(caller.profile.family_id);
    await checkDailyLimit(caller.userId, settings);
    // Notizblock (neuester dieses Versuchs) und optionale Rechenweg-Fotos dieser Aufgabe und dieses Versuchs
    const { data: photos } = await db().from("session_photos").select("kind, storage_path, created_at")
      .eq("session_id", session.id).eq("task_idx", idx).eq("round", attempt).in("kind", ["scratch", "solution"])
      .order("created_at");
    const list = (photos ?? []) as { kind: string; storage_path: string }[];
    const scratch = list.filter((p) => p.kind === "scratch").slice(-1);
    const sol = list.filter((p) => p.kind === "solution").slice(-4);
    const images = await photoBlocks([...scratch, ...sol].map((p) => p.storage_path));
    const prev = [task.answer_1, task.answer_2].slice(0, attempt - 1).map((a, i) => `\n${i + 1}. Versuch: ${kindText(a)}`).join("");
    const content: Anthropic.ContentBlockParam[] = [
      ...images,
      { type: "text", text: `Aufgabe ${idx}: ${task.question}\nMusterlösung (nur für dich, NICHT verraten): ${task.solution}${prev}\nAntwort des Kindes: ${kindText(answer)}` },
    ];
    const r = await callJson<{ richtig: boolean; kommentar: string; hinweis: string; sorge: boolean }>({
      caller,
      sessionId: session.id,
      purpose: `check_${attempt}`,
      kind: "quick",
      system: systemPrompt(caller.profile.grade, CHECK_RULES(attempt, scratch.length > 0, sol.length > 0), settings.school_state),
      messages: [{ role: "user", content }],
      schema: SCHEMA,
      maxTokens: 1200,
      effort: "low",
      validate: (v) => {
        const o = v as { richtig?: unknown; kommentar?: unknown; hinweis?: unknown; sorge?: unknown };
        if (typeof o?.richtig !== "boolean" || typeof o.kommentar !== "string") return null;
        const hinweis = typeof o.hinweis === "string" ? o.hinweis.trim() : "";
        return { richtig: o.richtig, kommentar: o.kommentar.trim(), hinweis, sorge: o.sorge === true };
      },
    });
    correct = r.richtig;
    // Sicherheitsnetz (DECISIONS 122): gleich dem Ergebnis bis auf Kleinigkeiten → richtig, auch wenn die KI
    // „falsch“ sagt. Macht nie aus richtig falsch.
    const result = resultOf(task.solution);
    const sameAsResult = sameAnswer(answer, result);
    const rescued = !correct && sameAsResult;
    if (rescued) correct = true;
    // richtig, aber nicht ganz perfekt: kurzer Lernhinweis (kein Punktabzug, zählt als „richtig“, nicht „mit Tipp“).
    // Vom Netz gerettet: Kommentar und Hinweis der KI galten einem „falsch“ und werden nicht gezeigt.
    note = correct && !rescued ? r.hinweis : "";
    if (correct && !note && differsInForm(answer, result)) note = ANSWER_FORM_NOTE.replace("{x}", result);
    // bei falsch keine Erklärung: der Kommentar wird gar nicht erst gespeichert
    comment = correct ? (note || (rescued ? "" : r.kommentar)) : "";
    sorge = r.sorge;
  }

  const col = `correct_${attempt}`;
  const patch = { [`answer_${attempt}`]: answer, [col]: correct, [`comment_${attempt}`]: comment };
  // nur schreiben, wenn der Versuch noch offen ist (doppelte Anfrage)
  const { error } = await db().from("session_tasks").update(patch).eq("session_id", session.id).eq("idx", idx).is(col, null);
  if (error) throw new HttpError(500, "Die Antwort konnte nicht gespeichert werden.", error.message);
  if (sorge) await setFlagged(session.id);
  const next = nextAfter(attempt, correct);
  // 3. Versuch falsch: Lösungsweg automatisch aufdecken
  if (next === "revealed") {
    await reveal(session.id, idx, "auto");
    await addRevealNote(caller, session, { ...task, [`answer_${attempt}`]: answer, [`correct_${attempt}`]: false });
  }

  const fresh = await loadState(session.id);
  const extraBooked = await updateSession(session, fresh.tasks, fresh.helpOf);
  return json({
    ...stateJson(fresh.tasks, fresh.helpOf),
    idx,
    attempt,
    attempts_left: correct ? 0 : MAX_ATTEMPTS - attempt,
    correct,
    comment,
    note,
    next,
    flagged: sorge,
    extra_booked: extraBooked,
  });
}

// ---------------------------------------------------------------- „Noch ein Schwung?“ (DECISIONS 125)

async function moreTasks(caller: Caller, session: SessionRow): Promise<Response> {
  requireStatus(session, "started", "tasks_done");
  const { tasks, helpOf } = await loadState(session.id);
  const done = allDone(tasks, helpOf);
  const round = (session.extra_rounds ?? 0) + 1;
  // schon da (doppelt angetippt): Stand zurückgeben
  if (lastBatch(tasks) >= round) return json({ ...stateJson(tasks, helpOf), round });
  if (!done) throw new HttpError(409, EXTRA_NOT_YET);
  if (round > MAX_EXTRA_ROUNDS) throw new HttpError(409, EXTRA_LIMIT);
  const settings = await loadSettings(caller.profile.family_id);
  await checkDailyLimit(caller.userId, settings);
  const n = extraTaskCount(settings.tasks_per_unit);
  const mistakes = mistakeTasks(tasks).map((t) => t.question).slice(0, 6);
  const result = await generateTasks({
    caller, session, settings, n, purpose: `extra_round_${round}`,
    extra: extraRules(round, mistakes, tasks.map((t) => t.question).slice(-12)),
  });
  if (result.sorge) {
    await setFlagged(session.id);
    return json({ ...stateJson(tasks, helpOf), flagged: true });
  }
  const start = tasks.reduce((m, t) => Math.max(m, t.idx), 0);
  const rows = result.aufgaben.map((t, i) => ({
    session_id: session.id, idx: start + i + 1, batch: round,
    question: t.frage.trim(), hint: t.tipp.trim(), solution: t.loesung.trim(),
  }));
  const { error } = await db().from("session_tasks").upsert(rows, { onConflict: "session_id,idx", ignoreDuplicates: true });
  if (error) throw new HttpError(500, "Die Aufgaben konnten nicht gespeichert werden.", error.message);
  // Schwung zählen (nur einmal, auch bei doppelter Anfrage) und die Einheit wieder öffnen
  await db().from("sessions").update({ extra_rounds: round, extra_declined: false, status: "started" })
    .eq("id", session.id).eq("extra_rounds", round - 1);
  const fresh = await loadState(session.id);
  await updateSession({ ...session, status: "started" }, fresh.tasks, fresh.helpOf);
  return json({ ...stateJson(fresh.tasks, fresh.helpOf), round });
}

// ---------------------------------------------------------------- Lösungsweg: ein Satz zum Fehler des Kindes

const REVEAL_SCHEMA = {
  type: "object",
  properties: { fehler: { type: "string" }, sorge: { type: "boolean" } },
  required: ["fehler", "sorge"],
  additionalProperties: false,
};

/** Beim Aufdecken: ein Satz zum tatsächlichen Fehler (nur wenn das Kind echte Antworten gegeben hat). Fehler → ohne Satz. */
async function addRevealNote(caller: Caller, session: SessionRow, task: StepTask) {
  if (!hasRealAttempt(task)) return;
  try {
    const settings = await loadSettings(caller.profile.family_id);
    const lines = [
      `Fach: ${session.subject}`,
      `Aufgabe: ${task.question}`,
      `Lösungsweg (bekommt das Kind gleich zu sehen): ${task.solution}`,
      ...attemptLines(task, kindText),
    ];
    const r = await callJson<{ fehler: string; sorge: boolean }>({
      caller, sessionId: session.id, purpose: "reveal_note", kind: "quick",
      system: systemPrompt(caller.profile.grade, REVEAL_RULES, settings.school_state),
      messages: [{ role: "user", content: lines.join("\n") }],
      schema: REVEAL_SCHEMA, maxTokens: 600, effort: "low",
      validate: (v) => {
        const o = v as { fehler?: unknown; sorge?: unknown };
        if (typeof o?.fehler !== "string") return null;
        return { fehler: o.fehler.trim().slice(0, 300), sorge: o.sorge === true };
      },
    });
    if (r.sorge) await setFlagged(session.id);
    if (r.fehler) await db().from("session_tasks").update({ reveal_note: r.fehler }).eq("session_id", session.id).eq("idx", task.idx);
  } catch (e) {
    console.error("task/reveal_note:", e instanceof Error ? e.message : String(e));
  }
}

// ---------------------------------------------------------------- KI: ein kurzer Tipp ohne Ergebnis

async function makeTip(
  caller: Caller, session: SessionRow, task: StepTask, state: string,
): Promise<string> {
  const n = tipsUsed(task) + 1;
  const lines = [
    `Fach: ${session.subject}`,
    `Aufgabe: ${task.question}`,
    `Musterlösung (nur für dich, NICHT verraten): ${task.solution}`,
    ...attemptLines(task, kindText),
    ...(task.hint_shown ? [`Schon gezeigter Tipp: ${task.hint}`] : []),
    ...task.tips.map((t, i) => `Bisheriger Tipp ${i + 1}: ${t.text}`),
  ];
  try {
    const r = await callJson<{ tipp: string; sorge: boolean }>({
      caller,
      sessionId: session.id,
      purpose: `tip_${n}`,
      kind: "quick",
      system: systemPrompt(caller.profile.grade, TIP_RULES(n), state),
      messages: [{ role: "user", content: lines.join("\n") }],
      schema: TIP_SCHEMA,
      maxTokens: 800,
      effort: "low",
      // verrät der Tipp das Ergebnis, gilt die Antwort als ungültig (ein zweiter Versuch, sonst Ersatz-Tipp)
      validate: (v) => {
        const o = v as { tipp?: unknown; sorge?: unknown };
        if (typeof o?.tipp !== "string") return null;
        const tip = o.tipp.trim();
        if (tip.length < 5 || tip.length > 300 || leaksResult(tip, task.solution)) return null;
        return { tipp: tip, sorge: o.sorge === true };
      },
    });
    if (r.sorge) await setFlagged(session.id);
    return r.tipp;
  } catch (e) {
    // KI liefert keinen brauchbaren Tipp: fester Tipp der Aufgabe (falls noch nicht gezeigt und ohne Ergebnis), sonst allgemein
    console.error("task/tip:", e instanceof Error ? e.message : String(e));
    if (!task.hint_shown && !leaksResult(task.hint, task.solution)) return task.hint;
    return TIP_FALLBACK;
  }
}
