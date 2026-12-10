// Markierung einer Aufgabe für Eltern und Heft (wie supabase/functions/_shared/task_step.ts outcomeOf):
// richtig, mit Tipp, mit Erklärung, Lösung angesehen. Ältere, abgeschlossene Einheiten (vor dem 10.12.2026) hatten
// nur zwei Versuche: dort zählt ein falscher zweiter Versuch als „Lösung angesehen“ (finished = true).
export type Outcome = "ok" | "tip" | "help" | "revealed";

export interface OutcomeRow {
  correct_1: boolean | null;
  correct_2: boolean | null;
  correct_3?: boolean | null;
  hint_shown?: boolean | null;
  tips?: unknown[] | null;
  revealed_at?: string | null;
}

export function taskOutcome(t: OutcomeRow, hadHelp: boolean, finished = false): Outcome | null {
  const solved = t.correct_1 === true || t.correct_2 === true || t.correct_3 === true;
  if (solved) {
    if (hadHelp) return "help";
    return t.hint_shown || (t.tips?.length ?? 0) > 0 ? "tip" : "ok";
  }
  if (t.revealed_at) return "revealed";
  if (finished && (t.correct_1 === false || t.correct_2 === false)) return "revealed";
  return null;
}
