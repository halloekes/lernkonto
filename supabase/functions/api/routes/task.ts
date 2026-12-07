// Aufgaben nacheinander (docs/DECISIONS.md 109 ff.): jede Aufgabe einzeln prüfen, sofort Rückmeldung.
// Aktionen: state (Zwischenstand, z. B. nach Neuladen), hint („Tipp zeigen“ merken), check (eine Antwort prüfen).
// Ein KI-Aufruf pro Prüfung (MODEL_QUICK). Notizblock und optionales Rechenweg-Foto dieser Aufgabe und dieses
// Versuchs gehen als Bild mit. Musterlösung erst nach dem letzten Versuch (solutionVisible).
import type Anthropic from "npm:@anthropic-ai/sdk@1.14.0";
import { db, loadOwnSession, loadSettings, requireChild, requireStatus, setFlagged, type SessionRow } from "../../_shared/db.ts";
import { HttpError, json, str, uuid } from "../../_shared/http.ts";
import { callJson, checkDailyLimit, kindText, photoBlocks, systemPrompt } from "../../_shared/ai.ts";
import { isResolved, type HelpStatus } from "../../_shared/help.ts";
import { attemptOf, CHECK_RULES, currentIdx, isStuckAnswer, needsHelp, nextAfter, publicTask, type StepTask } from "../../_shared/task_step.ts";
import { HELP_EMPATHY, HELP_OPEN_HINT } from "../../_shared/wording.ts";

const COLS = "idx, question, hint, solution, answer_1, correct_1, comment_1, answer_2, correct_2, comment_2, hint_shown";

const SCHEMA = {
  type: "object",
  properties: {
    richtig: { type: "boolean" },
    kommentar: { type: "string" },
    sorge: { type: "boolean" },
  },
  required: ["richtig", "kommentar", "sorge"],
  additionalProperties: false,
};

async function loadState(sessionId: string) {
  const [{ data: rows, error }, { data: helps }] = await Promise.all([
    db().from("session_tasks").select(COLS).eq("session_id", sessionId).order("idx"),
    db().from("task_help").select("task_idx, status").eq("session_id", sessionId),
  ]);
  if (error) throw new HttpError(500, "Die Aufgaben konnten nicht geladen werden.", error.message);
  const helpOf = new Map(((helps ?? []) as { task_idx: number; status: HelpStatus }[]).map((h) => [h.task_idx, h.status]));
  const tasks = (rows ?? []) as StepTask[];
  return { tasks, helpOf };
}

function stateJson(tasks: StepTask[], helpOf: Map<number, HelpStatus>) {
  return {
    tasks: tasks.map((t) => publicTask(t, helpOf.get(t.idx) ?? null)),
    current: currentIdx(tasks),
    done: tasks.length > 0 && tasks.every((t) => isResolved(t) && !needsHelp(t, helpOf.get(t.idx) ?? null)),
  };
}

/** Kennzahlen der Einheit nach jeder Aufgabe aktualisieren; alle erledigt → weiter zur Zusammenfassung. */
async function updateSession(session: SessionRow, tasks: StepTask[], helpOf: Map<number, HelpStatus>) {
  // fertig erst, wenn keine Hilfe mehr aussteht (sonst würde die Zusammenfassung die Hilfe überspringen)
  const all = tasks.length > 0 && tasks.every((t) => isResolved(t) && !needsHelp(t, helpOf.get(t.idx) ?? null));
  await db().from("sessions").update({
    first_correct: tasks.filter((t) => t.correct_1 === true).length,
    task_count: tasks.length,
    hints_used: tasks.filter((t) => t.hint_shown).length,
    ...(all && session.status === "started" ? { status: "tasks_done" } : {}),
  }).eq("id", session.id);
}

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const session = await loadOwnSession(caller, uuid(body, "session_id"));
  const action = String(body.action ?? "");

  if (action === "state") {
    const { tasks, helpOf } = await loadState(session.id);
    return json(stateJson(tasks, helpOf));
  }

  requireStatus(session, "started");
  const idx = Number(body.idx);
  if (!Number.isInteger(idx) || idx < 1 || idx > 20) throw new HttpError(400, "Die Anfrage war ungültig.", "bad idx");
  const { tasks, helpOf } = await loadState(session.id);
  const task = tasks.find((t) => t.idx === idx);
  if (!task) throw new HttpError(404, "Diese Aufgabe gibt es nicht.");

  if (action === "hint") {
    if (!task.hint_shown && task.correct_1 === null) {
      await db().from("session_tasks").update({ hint_shown: true }).eq("session_id", session.id).eq("idx", idx);
      task.hint_shown = true;
      await updateSession(session, tasks, helpOf);
    }
    return json({ hint: task.hint });
  }

  if (action !== "check") throw new HttpError(400, "Die Anfrage war ungültig.", "bad action");

  const attempt = attemptOf(task);
  // schon erledigt (z. B. doppelt angetippt oder nach Neuladen): Stand zurückgeben
  if (attempt === null) return json({ ...stateJson(tasks, helpOf), idx, next: "next", repeated: true });
  const help = helpOf.get(idx);
  if (help === "explaining" || help === "checking") throw new HttpError(409, HELP_OPEN_HINT);

  const answer = str(body, "answer", { max: 500, optional: true }).trim();
  const stuck = isStuckAnswer(answer);
  let correct = false;
  let comment = HELP_EMPATHY;
  let sorge = false;

  if (!stuck) {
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
    const prev = attempt === 2 ? `\nErster Versuch: ${kindText(task.answer_1)} (Hinweis damals: ${task.comment_1 ?? ""})` : "";
    const content: Anthropic.ContentBlockParam[] = [
      ...images,
      { type: "text", text: `Aufgabe ${idx}: ${task.question}\nMusterlösung (nur für dich, NICHT verraten): ${task.solution}${prev}\nAntwort des Kindes: ${kindText(answer)}` },
    ];
    const r = await callJson<{ richtig: boolean; kommentar: string; sorge: boolean }>({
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
        const o = v as { richtig?: unknown; kommentar?: unknown; sorge?: unknown };
        if (typeof o?.richtig !== "boolean" || typeof o.kommentar !== "string") return null;
        return { richtig: o.richtig, kommentar: o.kommentar.trim(), sorge: o.sorge === true };
      },
    });
    correct = r.richtig;
    comment = r.kommentar;
    sorge = r.sorge;
  }

  const patch = attempt === 1
    ? { answer_1: answer, correct_1: correct, comment_1: comment }
    : { answer_2: answer, correct_2: correct, comment_2: comment };
  // nur schreiben, wenn der Versuch noch offen ist (doppelte Anfrage)
  const col = attempt === 1 ? "correct_1" : "correct_2";
  const { error } = await db().from("session_tasks").update(patch).eq("session_id", session.id).eq("idx", idx).is(col, null);
  if (error) throw new HttpError(500, "Die Antwort konnte nicht gespeichert werden.", error.message);
  if (sorge) await setFlagged(session.id);

  const fresh = await loadState(session.id);
  await updateSession(session, fresh.tasks, fresh.helpOf);
  return json({
    ...stateJson(fresh.tasks, fresh.helpOf),
    idx,
    attempt,
    correct,
    comment,
    next: nextAfter(attempt, correct, stuck),
    flagged: sorge,
  });
}
