// Ausführliche Hilfe zu einer Aufgabe, nur auf Wunsch (docs/DECISIONS.md 88 ff., 115 ff.): Knopf „Versteh ich nicht“
// an jeder offenen Aufgabe oder „Versteh ich trotzdem nicht“ nach dem Lösungsweg. Ablauf: Erklärung →
// „Jetzt hab ich’s 💡“ (zurück zur SELBEN Aufgabe, falls sie noch offen ist, sonst weiter) oder „Erklär’s mir bitte
// nochmal ausführlicher“. Höchstens drei Erklärungen, danach freundlich an die Eltern (Lösungsweg wird aufgedeckt).
// Keine Prüfaufgaben mehr. Die Musterlösung verlässt den Server nicht vorab.
import { loadOwnSession, loadSettings, requireChild, requireStatus, setFlagged, type SessionRow } from "../../_shared/db.ts";
import { db } from "../../_shared/db.ts";
import { HttpError, json, uuid } from "../../_shared/http.ts";
import { callJson, checkDailyLimit, kindText, systemPrompt } from "../../_shared/ai.ts";
import type { Caller } from "../../_shared/db.ts";
import { afterAgain, isStuckAnswer, MAX_EXPLANATIONS, type HelpStatus } from "../../_shared/help.ts";
import { loadPersistentTopics } from "../../_shared/memory.ts";
import { HELP_BACK_TO_TASK, HELP_PARENTS, HELP_PRAISE } from "../../_shared/wording.ts";
import { notifyParents } from "../../_shared/notify.ts";
import { isDone, isSolved } from "../../_shared/task_step.ts";
import { loadState, reveal, updateSession } from "../../_shared/task_store.ts";

interface TaskRow {
  idx: number;
  question: string;
  hint: string;
  solution: string;
  answer_1: string | null;
  correct_1: boolean | null;
  answer_2: string | null;
  correct_2: boolean | null;
  answer_3: string | null;
  correct_3: boolean | null;
  revealed_at: string | null;
}

interface HelpRow {
  id: string;
  task_idx: number;
  topic: string;
  reason: "button" | "stuck" | "wrong_twice" | "after_solution";
  explanations: { text: string; at: string }[];
  check_question: string | null;
  check_solution: string | null;
  checks: { question: string; answer: string; correct: boolean; at: string }[];
  status: HelpStatus;
}

const HELP_COLS = "id, task_idx, topic, reason, explanations, check_question, check_solution, checks, status";
const TASK_COLS = "idx, question, hint, solution, answer_1, correct_1, answer_2, correct_2, answer_3, correct_3, revealed_at";

/** Was das Kind zu sehen bekommt. */
function publicHelp(h: HelpRow) {
  return {
    idx: h.task_idx,
    topic: h.topic,
    status: h.status,
    explanations: h.explanations.map((e) => e.text),
    max: MAX_EXPLANATIONS,
  };
}

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const session = await loadOwnSession(caller, uuid(body, "session_id"));
  const action = String(body.action ?? "");

  if (action === "list") {
    const { data } = await db().from("task_help").select(HELP_COLS).eq("session_id", session.id).order("task_idx");
    return json({ helps: ((data ?? []) as HelpRow[]).map(publicHelp) });
  }

  requireStatus(session, "started", "tasks_done");
  const idx = Number(body.idx);
  if (!Number.isInteger(idx) || idx < 1 || idx > 20) throw new HttpError(400, "Die Anfrage war ungültig.", "bad idx");
  const task = await loadTask(session.id, idx);
  const { data: existing } = await db().from("task_help").select(HELP_COLS).eq("session_id", session.id).eq("task_idx", idx).maybeSingle();
  let help = existing as HelpRow | null;
  const settings = await loadSettings(caller.profile.family_id);

  if (action === "start") {
    if (isSolved(task)) throw new HttpError(409, "Diese Aufgabe hast du schon geschafft.");
    const last = [task.answer_3, task.answer_2, task.answer_1].find((a) => a !== null) ?? null;
    const reason: HelpRow["reason"] = task.revealed_at ? "after_solution" : last !== null && isStuckAnswer(last) ? "stuck" : "button";
    if (help) {
      // läuft schon (z. B. nach Neuladen) oder ist für die Eltern markiert: unverändert zurückgeben
      if (help.status !== "understood") return json({ help: publicHelp(help) });
      // nach „Jetzt hab ich’s“ nochmal „Versteh ich nicht“: weitere Erklärung, nach der dritten an die Eltern
      if (afterAgain(help.explanations.length) === "parents") {
        help = await toParents(session, task, help);
        return json({ help: publicHelp(help), outcome: "parents", message: HELP_PARENTS });
      }
      await checkDailyLimit(caller.userId, settings);
      help = await nextExplanation(caller, session, task, help, settings.school_state);
      return json({ help: publicHelp(help), outcome: "explain" });
    }
    await checkDailyLimit(caller.userId, settings);
    const ex = await explain(caller, session, task, [], reason, settings.school_state);
    const { data: inserted, error } = await db().from("task_help").insert({
      child_id: caller.userId, session_id: session.id, task_idx: idx, date: session.date, subject: session.subject,
      topic: ex.thema, reason, explanations: [{ text: ex.erklaerung, at: new Date().toISOString() }], status: "explaining",
    }).select(HELP_COLS).single();
    if (error) {
      // gleichzeitig doppelt angetippt: den vorhandenen Verlauf zurückgeben
      const { data: again } = await db().from("task_help").select(HELP_COLS).eq("session_id", session.id).eq("task_idx", idx).maybeSingle();
      if (again) return json({ help: publicHelp(again as HelpRow) });
      throw new HttpError(500, "Die Erklärung konnte nicht gespeichert werden.", error.message);
    }
    return json({ help: publicHelp(inserted as HelpRow) });
  }

  if (!help) throw new HttpError(409, "Dieser Schritt passt gerade nicht zur Aufgabe.", "no help");
  if (help.status === "understood" || help.status === "parents") return json({ help: publicHelp(help) });

  if (action === "again") {
    if (afterAgain(help.explanations.length) === "parents") {
      help = await toParents(session, task, help);
      return json({ help: publicHelp(help), outcome: "parents", message: HELP_PARENTS });
    }
    await checkDailyLimit(caller.userId, settings);
    help = await nextExplanation(caller, session, task, help, settings.school_state);
    return json({ help: publicHelp(help), outcome: "explain" });
  }

  if (action === "got_it") {
    // zurück zur selben Aufgabe (falls noch offen); keine Prüfaufgabe mehr
    help = await save(help.id, { status: "understood", check_question: null, check_solution: null });
    await finishIfDone(session);
    const back = !isDone(task);
    return json({ help: publicHelp(help), outcome: "understood", back, message: back ? HELP_BACK_TO_TASK : HELP_PRAISE });
  }

  throw new HttpError(400, "Die Anfrage war ungültig.", "bad action");
}

async function loadTask(sessionId: string, idx: number): Promise<TaskRow> {
  const { data, error } = await db().from("session_tasks").select(TASK_COLS).eq("session_id", sessionId).eq("idx", idx).maybeSingle();
  if (error) throw new HttpError(500, "Die Aufgabe konnte nicht geladen werden.", error.message);
  if (!data) throw new HttpError(404, "Diese Aufgabe gibt es nicht.");
  return data as TaskRow;
}

async function save(id: string, patch: Record<string, unknown>): Promise<HelpRow> {
  const { data, error } = await db().from("task_help").update(patch).eq("id", id).select(HELP_COLS).single();
  if (error) throw new HttpError(500, "Das konnte nicht gespeichert werden.", error.message);
  return data as HelpRow;
}

async function nextExplanation(caller: Caller, session: SessionRow, task: TaskRow, help: HelpRow, state: string): Promise<HelpRow> {
  const ex = await explain(caller, session, task, help.explanations.map((e) => e.text), help.reason, state);
  return await save(help.id, {
    explanations: [...help.explanations, { text: ex.erklaerung, at: new Date().toISOString() }],
    topic: help.topic || ex.thema,
    status: "explaining",
    check_question: null,
    check_solution: null,
  });
}

/** Alle Aufgaben erledigt und keine Erklärung mehr offen? Dann weiter zur Zusammenfassung. */
async function finishIfDone(session: SessionRow) {
  if (session.status !== "started") return;
  const { tasks, helpOf } = await loadState(session.id);
  await updateSession(session, tasks, helpOf);
}

/** Nach drei Erklärungen: an die Eltern, Lösungsweg aufdecken („Lösung angesehen“), Aufgabe ist erledigt. */
async function toParents(session: SessionRow, task: TaskRow, help: HelpRow): Promise<HelpRow> {
  const saved = await save(help.id, { status: "parents", check_question: null, check_solution: null });
  if (!isDone(task)) await reveal(session.id, task.idx, "parents");
  await finishIfDone(session);
  // Eltern sofort per E-Mail benachrichtigen (höchstens einmal pro Hilfe-Verlauf)
  await notifyParents({ kind: "parents", sessionId: session.id, dedupeKey: `parents:${help.id}`, topic: help.topic });
  return saved;
}

// ---------------------------------------------------------------- KI

const EXPLAIN_SCHEMA = {
  type: "object",
  properties: {
    thema: { type: "string" },
    erklaerung: { type: "string" },
    sorge: { type: "boolean" },
  },
  required: ["thema", "erklaerung", "sorge"],
  additionalProperties: false,
};

async function explain(
  caller: Caller, session: SessionRow, task: TaskRow, previous: string[], reason: HelpRow["reason"],
  state: string,
): Promise<{ thema: string; erklaerung: string }> {
  const n = previous.length + 1;
  const known = await loadPersistentTopics(caller.userId, session.subject, session.date, session.id, 1).catch(() => [] as string[]);
  const rules = `Das Kind steckt bei einer Übungsaufgabe fest und braucht eine ausführliche Erklärung. Das ist Erklärung Nr. ${n} von höchstens ${MAX_EXPLANATIONS}.
– Erkläre das Thema der Aufgabe in kindgerechter Sprache, Schritt für Schritt, in kurzen Absätzen (nummerierte Schritte sind gut).
– Zeig ein komplett vorgerechnetes bzw. durchgearbeitetes Beispiel. Es muss andere Zahlen bzw. andere Inhalte haben als die Aufgabe.
${task.revealed_at
    ? "– Das Kind hat den Lösungsweg dieser Aufgabe schon gesehen, versteht ihn aber nicht. Erkläre, warum die Schritte so sind; du darfst dich auf die Aufgabe und ihren Lösungsweg beziehen."
    : "– Verrate die Lösung der Aufgabe selbst NICHT und rechne sie nicht vor. Das Kind soll sie danach selbst schaffen."}
– Passe dich dem Fach an (Mathe, Sprachen, Naturwissenschaften, Gesellschaft …): in Sprachen z. B. ein Beispielsatz, in Bio ein Beispiel aus dem Alltag.
– Ton: warm, ermutigend, nie belehrend, keine Vorwürfe.${n === 1 && reason !== "button" ? "\n– Beginne mit genau einem kurzen Satz, der den Frust ernst nimmt, z. B. „Verstehe, das nervt. Ich erklär’s dir in Ruhe.“" : ""}${n > 1 ? `
– Die bisherigen Erklärungen haben noch nicht geholfen. Wiederhole sie NICHT. Erkläre ausführlicher, mit anderen Worten und einem anderen Zugang (z. B. Vergleich aus dem Alltag, ein Bild in Worten, noch kleinere Schritte) und mit einem anderen Beispiel.` : ""}
– Länge: etwa ${n === 1 ? "150–300" : "250–450"} Wörter. Reiner Text, keine Überschriften mit #, keine Tabellen.
– „thema“: das Thema in höchstens 5 Wörtern (z. B. „Brüche kürzen“, „Simple Past“).${known.length ? ` Wenn es zu einem dieser früheren Themen passt, verwende genau diese Bezeichnung: ${known.map((k) => `„${k}“`).join(", ")}.` : ""}
– „sorge“: true, wenn die Antworten des Kindes Anzeichen von Belastung oder Gefahr zeigen (nicht bei normalem Frust über die Aufgabe).`;
  const lines = [
    `Fach: ${session.subject}`,
    `Wo das Kind beim Start hing: ${kindText(session.struggle)}`,
    `Aufgabe: ${task.question}`,
    `Tipp zur Aufgabe: ${task.hint}`,
    task.revealed_at ? `Lösungsweg, den das Kind schon gesehen hat: ${task.solution}` : `Musterlösung (nur für dich, NICHT verraten): ${task.solution}`,
  ];
  if (task.answer_1) lines.push(`Erster Versuch des Kindes: ${kindText(task.answer_1)}`);
  if (task.answer_2) lines.push(`Zweiter Versuch des Kindes: ${kindText(task.answer_2)}`);
  if (task.answer_3) lines.push(`Dritter Versuch des Kindes: ${kindText(task.answer_3)}`);
  previous.forEach((p, i) => lines.push(`Bisherige Erklärung Nr. ${i + 1}:\n${p}`));
  const r = await callJson<{ thema: string; erklaerung: string; sorge: boolean }>({
    caller,
    sessionId: session.id,
    purpose: `help_explain_${n}`,
    kind: "main",
    system: systemPrompt(caller.profile.grade, rules, state),
    messages: [{ role: "user", content: lines.join("\n\n") }],
    schema: EXPLAIN_SCHEMA,
    maxTokens: 3000,
    effort: "medium",
    validate: (v) => {
      const o = v as { thema?: unknown; erklaerung?: unknown; sorge?: unknown };
      if (typeof o?.erklaerung !== "string" || o.erklaerung.trim().length < 20 || typeof o.thema !== "string" || typeof o.sorge !== "boolean") return null;
      return { thema: o.thema.trim().slice(0, 80), erklaerung: o.erklaerung.trim(), sorge: o.sorge };
    },
  });
  if (r.sorge) await setFlagged(session.id);
  return r;
}

