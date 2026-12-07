// Alte Sammel-Korrektur (alle Aufgaben auf einmal), bleibt für ältere App-Stände. Neu: routes/task.ts (eine Aufgabe nach der anderen).
// Korrektur (SPEC 5.2 Schritt 4). Runde 1: alle Aufgaben, bei Fehler nur Hinweis.
// Runde 2: nur die falschen, danach Lösung + kurzer Weg. Musterlösung verlässt den Server erst nach Runde 2.
// Steckt das Kind fest („keine Ahnung“, „?“, Frust) oder liegt es zweimal falsch, startet die ausführliche Hilfe
// (routes/help.ts). Aufgaben, die schon über die Hilfe erledigt sind, werden hier nicht mehr bewertet.
import type Anthropic from "npm:@anthropic-ai/sdk@1.14.0";
import { db, loadOwnSession, loadSettings, requireChild, requireStatus, setFlagged } from "../../_shared/db.ts";
import { HttpError, json, uuid } from "../../_shared/http.ts";
import { callJson, checkDailyLimit, kindText, photoBlocks, systemPrompt } from "../../_shared/ai.ts";
import { isResolved, isStuckAnswer } from "../../_shared/help.ts";
import { HELP_EMPATHY } from "../../_shared/wording.ts";

interface TaskRow {
  idx: number;
  question: string;
  hint: string;
  solution: string;
  answer_1: string | null;
  correct_1: boolean | null;
  comment_1: string | null;
  answer_2: string | null;
  correct_2: boolean | null;
  comment_2: string | null;
}

interface Verdict {
  nr: number;
  richtig: boolean;
  kommentar: string;
}

const SCHEMA = {
  type: "object",
  properties: {
    sorge: { type: "boolean" },
    ergebnisse: {
      type: "array",
      items: {
        type: "object",
        properties: {
          nr: { type: "integer" },
          richtig: { type: "boolean" },
          kommentar: { type: "string" },
        },
        required: ["nr", "richtig", "kommentar"],
        additionalProperties: false,
      },
    },
  },
  required: ["sorge", "ergebnisse"],
  additionalProperties: false,
};

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const session = await loadOwnSession(caller, uuid(body, "session_id"));
  const round = Number(body.round);
  if (round !== 1 && round !== 2) throw new HttpError(400, "Die Anfrage war ungültig.", "bad round");

  const { data: taskData, error: tErr } = await db()
    .from("session_tasks")
    .select("idx, question, hint, solution, answer_1, correct_1, comment_1, answer_2, correct_2, comment_2")
    .eq("session_id", session.id)
    .order("idx");
  if (tErr) throw new HttpError(500, "Die Aufgaben konnten nicht geladen werden.", tErr.message);
  const tasks = (taskData ?? []) as TaskRow[];
  if (!tasks.length) throw new HttpError(409, "Es gibt noch keine Aufgaben.");

  const due = round === 1 ? tasks.filter((t) => t.correct_1 === null) : tasks.filter((t) => t.correct_1 === false && t.correct_2 === null);
  if (round === 2 && tasks.some((t) => t.correct_1 === null)) throw new HttpError(409, "Erst die erste Runde abgeben.");
  if (due.length === 0) {
    // idempotent (z. B. nach Neuladen) bzw. alles schon über die Hilfe erledigt
    if (session.status === "started" && tasks.every(isResolved)) await db().from("sessions").update({ status: "tasks_done" }).eq("id", session.id);
    return json(responseFor(round, tasks));
  }
  requireStatus(session, "started");

  // Antworten einlesen
  const answersIn = Array.isArray(body.answers) ? (body.answers as { idx?: unknown; answer?: unknown }[]) : [];
  const answers = new Map<number, string>();
  for (const a of answersIn) {
    if (typeof a?.idx === "number" && typeof a?.answer === "string") answers.set(a.idx, a.answer.trim().slice(0, 500));
  }
  for (const t of due) {
    if (!answers.get(t.idx)) throw new HttpError(400, `Bei Aufgabe ${t.idx} fehlt noch deine Antwort.`);
  }
  // „keine Ahnung“, „?“, Frust: nicht bewerten, sondern ausführlich helfen
  const stuck = due.filter((t) => isStuckAnswer(answers.get(t.idx)));
  const graded = due.filter((t) => !stuck.includes(t));

  const settings = await loadSettings(caller.profile.family_id);
  const { data: solPhotos } = await db()
    .from("session_photos")
    .select("storage_path")
    .eq("session_id", session.id)
    .eq("kind", "solution")
    .eq("round", round)
    .is("task_idx", null)
    .order("created_at");
  // Rechenweg-Foto ist seit 7.12.2026 nirgends mehr Pflicht (docs/DECISIONS.md 110)
  if (graded.length) await checkDailyLimit(caller.userId, settings);

  const rules = round === 1
    ? `Korrigiere die Antworten des Kindes (Runde 1).
– Gleichwertige Schreibweisen (z. B. 0,5 = 1/2 = ,5; Groß-/Kleinschreibung; Einheit weggelassen, wenn eindeutig) und kleine Tippfehler gelten als richtig.
– Bei richtig: kurzes, ehrliches Lob (ein paar Wörter).
– Bei falsch: benenne knapp, wo der Fehler liegt oder worauf es achten soll. Verrate die Lösung NICHT.
– Falls ein Foto des Rechenwegs dabei ist, werte es aus und beziehe dich bei Fehlern darauf.
– Kommentar höchstens 25 Wörter.`
    : `Korrigiere die Antworten des Kindes (Runde 2, letzter Versuch).
– Gleichwertige Schreibweisen und kleine Tippfehler gelten als richtig.
– Bei richtig: kurzes, ehrliches Lob.
– Bei falsch: nenne jetzt die richtige Lösung und den Weg dorthin in einem Satz.
– Falls ein Foto des Rechenwegs dabei ist, werte es aus.
– Kommentar höchstens 35 Wörter.`;

  const list = graded.map((t) => {
    const prev = round === 2 ? `\nErster Versuch: ${kindText(t.answer_1)} (Hinweis damals: ${t.comment_1 ?? ""})` : "";
    return `Aufgabe ${t.idx}: ${t.question}\nMusterlösung (nur für dich): ${t.solution}${prev}\nAntwort des Kindes: ${kindText(answers.get(t.idx))}`;
  }).join("\n\n");

  const images = await photoBlocks((solPhotos ?? []).map((p) => p.storage_path));
  const content: Anthropic.ContentBlockParam[] = [
    ...images,
    { type: "text", text: `${images.length ? "Die Fotos zeigen den handschriftlichen Rechenweg des Kindes.\n\n" : ""}${list}\n\nGib für jede Aufgabe ein Ergebnis mit „nr“ = Aufgabennummer zurück. Setze „sorge“ auf true, wenn die Antworten Anzeichen von Belastung oder Gefahr zeigen.` },
  ];

  const dueIdx = new Set(graded.map((t) => t.idx));
  const result = !graded.length ? { sorge: false, ergebnisse: [] as Verdict[] } : await callJson<{ sorge: boolean; ergebnisse: Verdict[] }>({
    caller,
    sessionId: session.id,
    purpose: `grade_${round}`,
    kind: "main",
    system: systemPrompt(caller.profile.grade, rules, settings.school_state),
    messages: [{ role: "user", content }],
    schema: SCHEMA,
    maxTokens: 4000,
    effort: "medium",
    validate: (v) => {
      const o = v as { sorge?: unknown; ergebnisse?: unknown };
      if (typeof o?.sorge !== "boolean" || !Array.isArray(o.ergebnisse)) return null;
      const res = (o.ergebnisse as Verdict[]).filter((e) => dueIdx.has(e?.nr) && typeof e.richtig === "boolean" && typeof e.kommentar === "string");
      const seen = new Set(res.map((e) => e.nr));
      if (seen.size !== dueIdx.size) return null;
      return { sorge: o.sorge, ergebnisse: res };
    },
  });

  if (result.sorge) await setFlagged(session.id);

  for (const e of result.ergebnisse) {
    const patch = round === 1
      ? { answer_1: answers.get(e.nr), correct_1: e.richtig, comment_1: e.kommentar.trim() }
      : { answer_2: answers.get(e.nr), correct_2: e.richtig, comment_2: e.kommentar.trim() };
    const { error } = await db().from("session_tasks").update(patch).eq("session_id", session.id).eq("idx", e.nr);
    if (error) throw new HttpError(500, "Die Korrektur konnte nicht gespeichert werden.", error.message);
  }
  for (const t of stuck) {
    const patch = round === 1
      ? { answer_1: answers.get(t.idx), correct_1: false, comment_1: HELP_EMPATHY }
      : { answer_2: answers.get(t.idx), correct_2: false, comment_2: HELP_EMPATHY };
    const { error } = await db().from("session_tasks").update(patch).eq("session_id", session.id).eq("idx", t.idx);
    if (error) throw new HttpError(500, "Die Korrektur konnte nicht gespeichert werden.", error.message);
  }

  // aktualisierten Stand laden
  const { data: fresh } = await db()
    .from("session_tasks")
    .select("idx, question, hint, solution, answer_1, correct_1, comment_1, answer_2, correct_2, comment_2")
    .eq("session_id", session.id)
    .order("idx");
  const updated = (fresh ?? []) as TaskRow[];

  const hintsUsed = Math.max(0, Math.min(updated.length, Number(body.hints_used) || 0));
  if (round === 1) {
    const firstCorrect = updated.filter((t) => t.correct_1).length;
    const allRight = updated.every(isResolved);
    await db().from("sessions").update({
      first_correct: firstCorrect,
      task_count: updated.length,
      hints_used: hintsUsed,
      ...(allRight ? { status: "tasks_done" } : {}),
    }).eq("id", session.id);
  } else if (updated.every(isResolved)) {
    await db().from("sessions").update({ status: "tasks_done" }).eq("id", session.id);
  }

  // Ausführliche Hilfe anbieten: festgesteckt (Runde 1 und 2) oder zweimal falsch (Runde 2)
  const help = updated.filter((t) => due.some((d) => d.idx === t.idx) && (round === 1 ? t.correct_1 === false && stuck.some((s) => s.idx === t.idx) : t.correct_2 === false)).map((t) => t.idx);
  return json({ ...responseFor(round, updated), help, flagged: result.sorge });
}

function responseFor(round: number, tasks: TaskRow[]) {
  const finished = round === 2 || tasks.every(isResolved);
  return {
    round,
    next: finished ? "summary" : "round2",
    results: tasks.map((t) => ({
      idx: t.idx,
      question: t.question,
      answer_1: t.answer_1,
      correct_1: t.correct_1,
      comment_1: t.comment_1,
      answer_2: t.answer_2,
      correct_2: t.correct_2,
      comment_2: t.comment_2,
      // Musterlösung erst nach dem letzten Versuch dieser Aufgabe
      solution: finished && t.correct_1 === false ? t.solution : undefined,
    })),
  };
}
