// Aufgaben einer Einheit laden und speichern (routes/task.ts, routes/help.ts). Regeln: task_step.ts.
import { db, type SessionRow } from "./db.ts";
import { HttpError } from "./http.ts";
import type { HelpStatus } from "./help.ts";
import { allDone, tipsUsed, type StepTask } from "./task_step.ts";

export const TASK_COLS = "idx, question, hint, solution, answer_1, correct_1, comment_1, answer_2, correct_2, comment_2, answer_3, correct_3, comment_3, hint_shown, tips, revealed_at, reveal_reason";

export async function loadState(sessionId: string) {
  const [{ data: rows, error }, { data: helps }] = await Promise.all([
    db().from("session_tasks").select(TASK_COLS).eq("session_id", sessionId).order("idx"),
    db().from("task_help").select("task_idx, status").eq("session_id", sessionId),
  ]);
  if (error) throw new HttpError(500, "Die Aufgaben konnten nicht geladen werden.", error.message);
  const helpOf = new Map(((helps ?? []) as { task_idx: number; status: HelpStatus }[]).map((h) => [h.task_idx, h.status]));
  const tasks = ((rows ?? []) as StepTask[]).map((t) => ({ ...t, tips: t.tips ?? [] }));
  return { tasks, helpOf };
}

/** Kennzahlen der Einheit nach jeder Aufgabe aktualisieren; alle erledigt → weiter zur Zusammenfassung. */
export async function updateSession(session: Pick<SessionRow, "id" | "status">, tasks: StepTask[], helpOf: Map<number, HelpStatus>) {
  await db().from("sessions").update({
    first_correct: tasks.filter((t) => t.correct_1 === true).length,
    task_count: tasks.length,
    hints_used: tasks.filter((t) => tipsUsed(t) > 0).length,
    ...(allDone(tasks, helpOf) && session.status === "started" ? { status: "tasks_done" } : {}),
  }).eq("id", session.id);
}

/** Lösungsweg aufdecken (nur, wenn er noch nicht aufgedeckt ist). */
export async function reveal(sessionId: string, idx: number, reason: "button" | "auto" | "parents") {
  const { error } = await db().from("session_tasks").update({ revealed_at: new Date().toISOString(), reveal_reason: reason })
    .eq("session_id", sessionId).eq("idx", idx).is("revealed_at", null);
  if (error) throw new HttpError(500, "Der Lösungsweg konnte nicht gespeichert werden.", error.message);
}
