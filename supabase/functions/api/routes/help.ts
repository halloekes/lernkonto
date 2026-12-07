// Ausführliche Hilfe, wenn ein Kind bei einer Aufgabe feststeckt (docs/DECISIONS.md 88 ff.).
// Ablauf pro Aufgabe: Erklärung → „Jetzt hab ich’s 💡“ (Prüfaufgabe) oder „Erklär’s mir bitte nochmal ausführlicher“.
// Höchstens drei Erklärungen, danach freundlich an die Eltern. Die Lösung der Aufgabe und die der Prüfaufgabe
// verlassen den Server nicht vorab. Eine nach Erklärung gelöste Prüfaufgabe zählt wie ein richtiger zweiter Versuch.
import { db, loadOwnSession, loadSettings, requireChild, requireStatus, setFlagged, type SessionRow } from "../../_shared/db.ts";
import { HttpError, json, str, uuid } from "../../_shared/http.ts";
import { callJson, checkDailyLimit, kindText, systemPrompt } from "../../_shared/ai.ts";
import type { Caller } from "../../_shared/db.ts";
import { afterAgain, afterCheck, isResolved, isStuckAnswer, MAX_EXPLANATIONS, type HelpStatus } from "../../_shared/help.ts";
import { loadPersistentTopics } from "../../_shared/memory.ts";
import { HELP_CHECK_WRONG, HELP_PARENTS, HELP_PRAISE } from "../../_shared/wording.ts";
import { notifyParents } from "../../_shared/notify.ts";
import { needsHelp } from "../../_shared/task_step.ts";

interface TaskRow {
  idx: number;
  question: string;
  hint: string;
  solution: string;
  answer_1: string | null;
  correct_1: boolean | null;
  answer_2: string | null;
  correct_2: boolean | null;
  comment_2: string | null;
}

interface HelpRow {
  id: string;
  task_idx: number;
  topic: string;
  reason: "button" | "stuck" | "wrong_twice";
  explanations: { text: string; at: string }[];
  check_question: string | null;
  check_solution: string | null;
  checks: { question: string; answer: string; correct: boolean; at: string }[];
  status: HelpStatus;
}

const HELP_COLS = "id, task_idx, topic, reason, explanations, check_question, check_solution, checks, status";
const TASK_COLS = "idx, question, hint, solution, answer_1, correct_1, answer_2, correct_2, comment_2";

/** Was das Kind zu sehen bekommt – nie die Lösung der Prüfaufgabe. */
function publicHelp(h: HelpRow) {
  return {
    idx: h.task_idx,
    topic: h.topic,
    status: h.status,
    explanations: h.explanations.map((e) => e.text),
    check_question: h.status === "checking" ? h.check_question : null,
    checks: h.checks.map((c) => ({ question: c.question, answer: c.answer, correct: c.correct })),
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
    if (help) return json({ help: publicHelp(help) }); // schon gestartet (z. B. nach Neuladen)
    if (task.correct_1 === true || task.correct_2 === true) throw new HttpError(409, "Diese Aufgabe hast du schon geschafft.");
    const reason: HelpRow["reason"] = task.correct_2 === false
      ? "wrong_twice"
      : task.correct_1 === false && isStuckAnswer(task.answer_1) ? "stuck" : "button";
    await checkDailyLimit(caller.userId, settings);
    const ex = await explain(caller, session, task, [], reason, null, settings.school_state);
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
    help = await nextExplanation(caller, session, task, help, null, settings.school_state);
    return json({ help: publicHelp(help), outcome: "explain" });
  }

  if (action === "got_it") {
    if (help.status === "checking") return json({ help: publicHelp(help) });
    await checkDailyLimit(caller.userId, settings);
    const check = await checkTask(caller, session, task, help, settings.school_state);
    help = await save(help.id, { check_question: check.frage, check_solution: check.loesung, status: "checking" });
    return json({ help: publicHelp(help) });
  }

  if (action === "answer") {
    if (help.status !== "checking" || !help.check_question || !help.check_solution) throw new HttpError(409, "Dieser Schritt passt gerade nicht zur Aufgabe.", "not checking");
    const answer = str(body, "answer", { max: 500, optional: true }).trim();
    let correct = false;
    if (!isStuckAnswer(answer)) {
      await checkDailyLimit(caller.userId, settings);
      correct = await gradeCheck(caller, session, help.check_question, help.check_solution, answer, settings.school_state);
    }
    const checks = [...help.checks, { question: help.check_question, answer, correct, at: new Date().toISOString() }];
    help = await save(help.id, { checks });
    const next = afterCheck(help.explanations.length, correct);
    if (next === "understood") {
      help = await save(help.id, { status: "understood" });
      await resolveTask(session, task, true, HELP_PRAISE);
      return json({ help: publicHelp(help), outcome: "understood", message: HELP_PRAISE });
    }
    if (next === "parents") {
      help = await toParents(session, task, help);
      return json({ help: publicHelp(help), outcome: "parents", message: HELP_PARENTS });
    }
    await checkDailyLimit(caller.userId, settings);
    help = await nextExplanation(caller, session, task, help, answer, settings.school_state);
    return json({ help: publicHelp(help), outcome: "explain", message: HELP_CHECK_WRONG });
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

async function nextExplanation(caller: Caller, session: SessionRow, task: TaskRow, help: HelpRow, wrongCheck: string | null, state: string): Promise<HelpRow> {
  const ex = await explain(caller, session, task, help.explanations.map((e) => e.text), help.reason, wrongCheck ? { question: help.check_question ?? "", answer: wrongCheck } : null, state);
  return await save(help.id, {
    explanations: [...help.explanations, { text: ex.erklaerung, at: new Date().toISOString() }],
    topic: help.topic || ex.thema,
    status: "explaining",
    check_question: null,
    check_solution: null,
  });
}

/** Aufgabe abschließen: „verstanden“ zählt wie ein richtiger zweiter Versuch, „Eltern“ wie ein falscher. */
async function resolveTask(session: SessionRow, task: TaskRow, ok: boolean, comment: string) {
  const patch: Record<string, unknown> = {};
  if (task.correct_1 === null) patch.correct_1 = false;
  if (ok) {
    patch.correct_2 = true;
    if (task.correct_2 === null) patch.comment_2 = comment;
  } else if (task.correct_2 === null) {
    patch.correct_2 = false;
    patch.comment_2 = comment;
  }
  if (Object.keys(patch).length) {
    const { error } = await db().from("session_tasks").update(patch).eq("session_id", session.id).eq("idx", task.idx);
    if (error) throw new HttpError(500, "Die Aufgabe konnte nicht gespeichert werden.", error.message);
  }
  // Alle Aufgaben erledigt? Dann weiter zur Zusammenfassung
  if (session.status === "started") {
    const [{ data }, { data: hs }] = await Promise.all([
      db().from("session_tasks").select("idx, correct_1, correct_2, answer_1").eq("session_id", session.id),
      db().from("task_help").select("task_idx, status").eq("session_id", session.id),
    ]);
    const helpOf = new Map(((hs ?? []) as { task_idx: number; status: HelpStatus }[]).map((h) => [h.task_idx, h.status]));
    const rows = (data ?? []) as { idx: number; correct_1: boolean | null; correct_2: boolean | null; answer_1: string | null }[];
    // erst fertig, wenn bei keiner Aufgabe mehr Hilfe aussteht (Aufgaben nacheinander, docs/DECISIONS.md 109)
    if (rows.length && rows.every((r) => isResolved(r) && !needsHelp(r, helpOf.get(r.idx) ?? null))) await db().from("sessions").update({ status: "tasks_done" }).eq("id", session.id).eq("status", "started");
  }
}

async function toParents(session: SessionRow, task: TaskRow, help: HelpRow): Promise<HelpRow> {
  const saved = await save(help.id, { status: "parents", check_question: null, check_solution: null });
  await resolveTask(session, task, false, HELP_PARENTS);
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
  wrongCheck: { question: string; answer: string } | null, state: string,
): Promise<{ thema: string; erklaerung: string }> {
  const n = previous.length + 1;
  const known = await loadPersistentTopics(caller.userId, session.subject, session.date, session.id, 1).catch(() => [] as string[]);
  const rules = `Das Kind steckt bei einer Übungsaufgabe fest und braucht eine ausführliche Erklärung. Das ist Erklärung Nr. ${n} von höchstens ${MAX_EXPLANATIONS}.
– Erkläre das Thema der Aufgabe in kindgerechter Sprache, Schritt für Schritt, in kurzen Absätzen (nummerierte Schritte sind gut).
– Zeig ein komplett vorgerechnetes bzw. durchgearbeitetes Beispiel. Es muss andere Zahlen bzw. andere Inhalte haben als die Aufgabe.
– Verrate die Lösung der Aufgabe selbst NICHT und rechne sie nicht vor. Das Kind soll sie danach selbst schaffen.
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
    `Musterlösung (nur für dich, NICHT verraten): ${task.solution}`,
  ];
  if (task.answer_1) lines.push(`Erster Versuch des Kindes: ${kindText(task.answer_1)}`);
  if (task.answer_2) lines.push(`Zweiter Versuch des Kindes: ${kindText(task.answer_2)}`);
  if (wrongCheck) lines.push(`Nach der letzten Erklärung war eine ähnliche Prüfaufgabe falsch:\n${wrongCheck.question}\nAntwort des Kindes: ${kindText(wrongCheck.answer)}`);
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

const CHECK_SCHEMA = {
  type: "object",
  properties: { frage: { type: "string" }, loesung: { type: "string" } },
  required: ["frage", "loesung"],
  additionalProperties: false,
};

async function checkTask(caller: Caller, session: SessionRow, task: TaskRow, help: HelpRow, state: string): Promise<{ frage: string; loesung: string }> {
  const rules = `Erzeuge eine Prüfaufgabe, mit der das Kind zeigt, dass es die Erklärung verstanden hat.
– Sehr ähnlich zur Aufgabe: gleicher Aufgabentyp, gleich schwer, aber andere Zahlen bzw. andere Beispiele.
– Nicht dieselbe Aufgabe, nicht das Beispiel aus den Erklärungen und keine der bisherigen Prüfaufgaben.
– Eindeutig lösbar mit einer kurzen Antwort (Zahl, Wort oder kurzer Satz).
– „loesung“: die richtige Antwort, kurz. Sie wird dem Kind nicht gezeigt.`;
  const lines = [
    `Fach: ${session.subject}`,
    `Aufgabe: ${task.question}`,
    `Thema: ${help.topic}`,
    ...help.explanations.map((e, i) => `Erklärung Nr. ${i + 1}:\n${e.text}`),
    ...help.checks.map((c) => `Bisherige Prüfaufgabe: ${c.question}`),
  ];
  return await callJson<{ frage: string; loesung: string }>({
    caller,
    sessionId: session.id,
    purpose: "help_check",
    kind: "main",
    system: systemPrompt(caller.profile.grade, rules, state),
    messages: [{ role: "user", content: lines.join("\n\n") }],
    schema: CHECK_SCHEMA,
    maxTokens: 1500,
    effort: "low",
    validate: (v) => {
      const o = v as { frage?: unknown; loesung?: unknown };
      if (typeof o?.frage !== "string" || typeof o.loesung !== "string" || !o.frage.trim() || !o.loesung.trim()) return null;
      return { frage: o.frage.trim().slice(0, 600), loesung: o.loesung.trim().slice(0, 300) };
    },
  });
}

const GRADE_SCHEMA = {
  type: "object",
  properties: { richtig: { type: "boolean" } },
  required: ["richtig"],
  additionalProperties: false,
};

async function gradeCheck(caller: Caller, session: SessionRow, question: string, solution: string, answer: string, state: string): Promise<boolean> {
  const rules = `Prüfe die Antwort des Kindes auf eine Prüfaufgabe. Gleichwertige Schreibweisen (z. B. 0,5 = 1/2), Groß-/Kleinschreibung, weggelassene eindeutige Einheiten und kleine Tippfehler gelten als richtig. Antworte nur mit „richtig“ true oder false.`;
  const r = await callJson<{ richtig: boolean }>({
    caller,
    sessionId: session.id,
    purpose: "help_grade",
    kind: "quick",
    system: systemPrompt(caller.profile.grade, rules, state),
    messages: [{ role: "user", content: `Prüfaufgabe: ${question}\nMusterlösung: ${solution}\nAntwort des Kindes: ${kindText(answer)}` }],
    schema: GRADE_SCHEMA,
    maxTokens: 300,
    effort: "low",
    validate: (v) => (typeof (v as { richtig?: unknown })?.richtig === "boolean" ? { richtig: (v as { richtig: boolean }).richtig } : null),
  });
  return r.richtig;
}
