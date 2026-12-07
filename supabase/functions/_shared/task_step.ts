// Aufgaben nacheinander (docs/DECISIONS.md 109 ff.): Regeln pro Aufgabe. Reine Funktionen, getestet in task_step_test.ts.
import { isResolved, isStuckAnswer, type HelpStatus } from "./help.ts";

export interface StepTask {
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
  hint_shown: boolean;
}

/** Welcher Versuch steht an? null = Aufgabe erledigt. */
export function attemptOf(t: Pick<StepTask, "correct_1" | "correct_2">): 1 | 2 | null {
  if (isResolved(t)) return null;
  return t.correct_1 === null ? 1 : 2;
}

/** Die aktuelle Aufgabe: die erste, die noch nicht erledigt ist (null = alle erledigt). */
export function currentIdx(tasks: Pick<StepTask, "idx" | "correct_1" | "correct_2">[]): number | null {
  return [...tasks].sort((a, b) => a.idx - b.idx).find((t) => !isResolved(t))?.idx ?? null;
}

/**
 * Musterlösung erst nach dem letzten Versuch dieser Aufgabe: im zweiten Versuch richtig, oder – nach einem
 * falschen zweiten Versuch bzw. „Versteh ich nicht“ – erst wenn die ausführliche Hilfe abgeschlossen ist.
 * Im ersten Versuch richtig: keine Lösung nötig.
 */
export function solutionVisible(t: Pick<StepTask, "correct_1" | "correct_2">, help: HelpStatus | null): boolean {
  if (!isResolved(t) || t.correct_1 === true) return false;
  if (t.correct_2 === true && help === null) return true;
  return help === "understood" || help === "parents";
}

export type Next = "next" | "retry" | "help";

/** Was nach „Prüfen“ passiert: richtig → weiter; erster Versuch falsch → Hinweis, nochmal; sonst Hilfe. */
export function nextAfter(attempt: 1 | 2, correct: boolean, stuck: boolean): Next {
  if (stuck) return "help";
  if (correct) return "next";
  return attempt === 1 ? "retry" : "help";
}

export { isStuckAnswer };

/** Was das Kind von einer Aufgabe sieht. */
/** Ausführliche Hilfe steht an (oder läuft): zweiter Versuch falsch bzw. festgesteckt, Hilfe noch nicht abgeschlossen. */
export function needsHelp(t: Pick<StepTask, "correct_1" | "correct_2" | "answer_1">, help: HelpStatus | null): boolean {
  if (help === "understood" || help === "parents") return false;
  if (help === "explaining" || help === "checking") return true;
  if (t.correct_1 === true || t.correct_2 === true) return false;
  return t.correct_2 === false || (t.correct_1 === false && isStuckAnswer(t.answer_1));
}

export function publicTask(t: StepTask, help: HelpStatus | null) {
  return {
    idx: t.idx,
    question: t.question,
    hint: t.hint,
    answer_1: t.answer_1,
    correct_1: t.correct_1,
    comment_1: t.comment_1,
    answer_2: t.answer_2,
    correct_2: t.correct_2,
    comment_2: t.comment_2,
    hint_shown: t.hint_shown,
    solution: solutionVisible(t, help) ? t.solution : undefined,
    help_status: help,
    needs_help: needsHelp(t, help),
  };
}

export const CHECK_RULES = (attempt: 1 | 2, withScratch: boolean, withPhoto: boolean) => `Prüfe die Antwort des Kindes auf genau diese eine Aufgabe (Versuch ${attempt} von 2).
– Bewertet wird das Ergebnis. Gleichwertige Schreibweisen (z. B. 0,5 = 1/2 = ,5; Groß-/Kleinschreibung; Einheit weggelassen, wenn eindeutig) und kleine Tippfehler gelten als richtig.
${withScratch || withPhoto ? `– ${withScratch ? "Das Bild zeigt den Notizblock des Kindes (Nebenrechnungen)" : "Das Foto zeigt den Rechenweg des Kindes"}. Beziehe den Weg in deinen Kommentar ein (z. B. „Dein Ansatz ist richtig, nur beim Kürzen …“), bewertet wird aber nur das Ergebnis. Ist auf dem Bild nichts Lesbares, ignoriere es.\n` : ""}– Bei richtig: „kommentar“ höchstens ein kurzer Satz zum Weg, sonst leer.
– Bei falsch: ein konkreter Hinweis, wo der Fehler liegt oder worauf das Kind achten soll. Verrate die Lösung NICHT. Höchstens 25 Wörter.
– „sorge“ = true nur bei Anzeichen von Belastung oder Gefahr.`;
