// Übungsaufgaben erzeugen (SPEC 5.2 Schritt 3). Lösung bleibt auf dem Server; Client bekommt Frage + Tipp.
import { db, loadOwnSession, loadSettings, requireChild, requireStatus, setFlagged } from "../../_shared/db.ts";
import { HttpError, json, uuid } from "../../_shared/http.ts";
import { checkDailyLimit, SORGE_MESSAGE } from "../../_shared/ai.ts";
import { loadPersistentTopics } from "../../_shared/memory.ts";
import { generateTasks } from "../../_shared/task_gen.ts";
import { tasksFor } from "../../_shared/task_step.ts";

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const session = await loadOwnSession(caller, uuid(body, "session_id"));
  requireStatus(session, "started");

  // idempotent: vorhandene Aufgaben zurückgeben
  const existing = await publicTasks(session.id);
  if (existing.length) return json({ tasks: existing });

  const settings = await loadSettings(caller.profile.family_id);
  await checkDailyLimit(caller.userId, settings);

  // Wiederholt festgesteckt (task_help über mehrere Einheiten): mehr Übung, gezielt zu diesen Themen
  const stuckTopics = await loadPersistentTopics(caller.userId, session.subject, session.date, session.id).catch(() => [] as string[]);
  // Aufgaben pro Einheit (Familie, Standard 4); Prüfungsmodus bzw. wiederholte Schwachstellen: 2 mehr, höchstens 10
  const n = tasksFor(settings.tasks_per_unit, session.mode === "exam_prep" || stuckTopics.length > 0);
  const result = await generateTasks({ caller, session, settings, n, purpose: "generate_tasks", stuckTopics });

  if (result.sorge) {
    await setFlagged(session.id);
    return json({
      tasks: [],
      flagged: true,
      message: SORGE_MESSAGE,
    });
  }

  const rows = result.aufgaben.map((t, i) => ({
    session_id: session.id,
    idx: i + 1,
    question: t.frage.trim(),
    hint: t.tipp.trim(),
    solution: t.loesung.trim(),
  }));
  const { error } = await db().from("session_tasks").upsert(rows, { onConflict: "session_id,idx", ignoreDuplicates: true });
  if (error) throw new HttpError(500, "Die Aufgaben konnten nicht gespeichert werden.", error.message);
  await db().from("sessions").update({ task_count: rows.length }).eq("id", session.id);

  return json({ tasks: await publicTasks(session.id) });
}

async function publicTasks(sessionId: string) {
  const { data, error } = await db()
    .from("session_tasks")
    .select("idx, question, hint, answer_1, correct_1, comment_1, answer_2, correct_2, comment_2")
    .eq("session_id", sessionId)
    .order("idx");
  if (error) throw new HttpError(500, "Die Aufgaben konnten nicht geladen werden.", error.message);
  return data ?? [];
}
