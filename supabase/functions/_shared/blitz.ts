// Blitzrunde (SPEC-belohnungen 5): 5 Fragen aus eigenen früheren Aufgaben der letzten 8 Wochen,
// bevorzugt solche mit Fehler im ersten Versuch. Nur aus abgeschlossenen Einheiten (dort hat das Kind
// die Musterlösung schon gesehen). Unter 5 Aufgaben: keine Blitzrunde.
import { db } from "./db.ts";
import { addDays } from "./dates.ts";
import { HttpError } from "./http.ts";

export const BLITZ_SIZE = 5;
export const BLITZ_WEEKS = 8;

export interface BlitzTask { id: string; question: string; solution: string; correct_1: boolean | null }
export interface BlitzQuestion { task_id: string; question: string; options: string[]; correct: number }

/** Fisher-Yates mit austauschbarem Zufall (für Tests). */
export function shuffle<T>(list: T[], rnd: () => number = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Fehler im ersten Versuch zuerst, dann der Rest; jeweils gemischt. */
export function pickTasks(tasks: BlitzTask[], n = BLITZ_SIZE, rnd: () => number = Math.random): BlitzTask[] {
  const wrong = shuffle(tasks.filter((t) => t.correct_1 === false), rnd);
  const rest = shuffle(tasks.filter((t) => t.correct_1 !== false), rnd);
  return [...wrong, ...rest].slice(0, n);
}

/** Richtige Antwort plus drei falsche, gemischt; doppelte oder leere Optionen werden aussortiert. */
export function buildQuestion(task: BlitzTask, right: string, wrong: string[], rnd: () => number = Math.random): BlitzQuestion | null {
  const r = right.trim();
  const seen = new Set([r.toLowerCase()]);
  const w: string[] = [];
  for (const x of wrong.map((s) => s.trim())) {
    if (x && !seen.has(x.toLowerCase())) {
      seen.add(x.toLowerCase());
      w.push(x);
    }
  }
  if (!r || w.length < 3) return null;
  const options = shuffle([r, ...w.slice(0, 3)], rnd);
  return { task_id: task.id, question: task.question, options, correct: options.indexOf(r) };
}

/** Richtige Antworten zählen (der Server rechnet selbst, der Client schickt nur die gewählten Indizes). */
export function countCorrect(questions: { correct: number }[], answers: unknown): number {
  if (!Array.isArray(answers)) return 0;
  return questions.reduce((n, q, i) => n + (answers[i] === q.correct ? 1 : 0), 0);
}

/** Aufgaben aus abgeschlossenen Einheiten der letzten 8 Wochen. */
export async function loadBlitzMaterial(childId: string, today: string): Promise<BlitzTask[]> {
  const { data, error } = await db()
    .from("session_tasks")
    .select("id, question, solution, correct_1, sessions!inner(child_id, status, date)")
    .eq("sessions.child_id", childId)
    .eq("sessions.status", "completed")
    .gte("sessions.date", addDays(today, -7 * BLITZ_WEEKS))
    .limit(400);
  if (error) throw new HttpError(500, "Die alten Aufgaben konnten nicht geladen werden.", error.message);
  return (data ?? []).map((t) => ({ id: t.id, question: t.question, solution: t.solution, correct_1: t.correct_1 }));
}

/** Für Startseite und Abschluss: gibt es genug Material? Wurde heute schon gespielt? Bisheriger Rekord? */
export async function blitzInfo(childId: string, today: string) {
  const [material, { data: runs }] = await Promise.all([
    loadBlitzMaterial(childId, today),
    db().from("blitz_runs").select("date, correct, finished_at").eq("child_id", childId).not("finished_at", "is", null),
  ]);
  const done = runs ?? [];
  return {
    available: material.length >= BLITZ_SIZE,
    done_today: done.some((r) => r.date === today),
    best: done.length ? Math.max(...done.map((r) => r.correct ?? 0)) : null,
  };
}
