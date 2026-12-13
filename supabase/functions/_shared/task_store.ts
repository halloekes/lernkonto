// Aufgaben einer Einheit laden und speichern (routes/task.ts, routes/help.ts). Regeln: task_step.ts.
import { db, loadChildSettings, loadSettings, type SessionRow } from "./db.ts";
import { berlinToday } from "./dates.ts";
import { HttpError } from "./http.ts";
import type { HelpStatus } from "./help.ts";
import { allDone, finishedBatches, tipsUsed, type StepTask } from "./task_step.ts";

export const TASK_COLS = "idx, question, hint, solution, answer_1, correct_1, comment_1, answer_2, correct_2, comment_2, answer_3, correct_3, comment_3, hint_shown, tips, revealed_at, reveal_reason, batch, reveal_note";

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

/**
 * Kennzahlen der Einheit nach jeder Aufgabe aktualisieren; alle erledigt → weiter zur Zusammenfassung.
 * Ist ein Extra-Schwung komplett bearbeitet, wird seine Aura gebucht (einmal pro Schwung). Gibt die eben gebuchte
 * Aura zurück (0 = nichts Neues).
 */
export async function updateSession(session: Pick<SessionRow, "id" | "status" | "child_id">, tasks: StepTask[], helpOf: Map<number, HelpStatus>): Promise<number> {
  await db().from("sessions").update({
    first_correct: tasks.filter((t) => t.correct_1 === true).length,
    task_count: tasks.length,
    hints_used: tasks.filter((t) => tipsUsed(t) > 0).length,
    ...(allDone(tasks, helpOf) && session.status === "started" ? { status: "tasks_done" } : {}),
  }).eq("id", session.id);
  return await bookFinishedRounds(session, tasks, helpOf);
}

/** Aura für abgeschlossene Extra-Schwünge (nur mit Aura Farming; die Datenbank verhindert Doppelbuchungen). */
export async function bookFinishedRounds(session: Pick<SessionRow, "id" | "child_id">, tasks: StepTask[], helpOf: Map<number, HelpStatus>): Promise<number> {
  const rounds = finishedBatches(tasks, helpOf);
  if (!rounds.length) return 0;
  const opts = await loadChildSettings(session.child_id);
  if (!opts.stars_enabled) return 0;
  const { data: prof } = await db().from("profiles").select("family_id").eq("id", session.child_id).single();
  if (!prof) return 0;
  const settings = await loadSettings(prof.family_id as string);
  let booked = 0;
  for (const r of rounds) {
    const { data, error } = await db().rpc("book_extra_round", {
      p_child: session.child_id, p_session: session.id, p_round: r, p_date: berlinToday(), p_stars: settings.stars_extra_round ?? 10,
    });
    if (error) throw new HttpError(500, "Die Aura konnte nicht gebucht werden.", error.message);
    booked += Number(data ?? 0);
  }
  return booked;
}

/** Lösungsweg aufdecken (nur, wenn er noch nicht aufgedeckt ist). */
export async function reveal(sessionId: string, idx: number, reason: "button" | "auto" | "parents") {
  const { error } = await db().from("session_tasks").update({ revealed_at: new Date().toISOString(), reveal_reason: reason })
    .eq("session_id", sessionId).eq("idx", idx).is("revealed_at", null);
  if (error) throw new HttpError(500, "Der Lösungsweg konnte nicht gespeichert werden.", error.message);
}
