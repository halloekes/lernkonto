// Aufgaben nacheinander (docs/DECISIONS.md 109 ff., 115 ff.): Regeln pro Aufgabe. Reine Funktionen, getestet in
// task_step_test.ts. Falsch → kurze Meldung und drei Knöpfe (Tipp, nochmal, Lösungsweg). Höchstens 3 Versuche
// und 2 Tipps; nach dem 3. falschen Versuch automatisch der Lösungsweg. Keine automatische Erklärung, keine
// neue Prüfaufgabe. Die Musterlösung verlässt den Server erst, wenn der Lösungsweg aufgedeckt ist.
import { isStuckAnswer, type HelpStatus } from "./help.ts";

export const MAX_ATTEMPTS = 3;
export const MAX_TIPS = 2;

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
  answer_3: string | null;
  correct_3: boolean | null;
  comment_3: string | null;
  hint_shown: boolean;
  tips: { text: string; at: string }[];
  revealed_at: string | null;
  reveal_reason: "button" | "auto" | "parents" | null;
  /** 0 = Aufgaben der Einheit, 1–3 = Extra-Schwung Nr. (DECISIONS 125) */
  batch?: number;
  /** ein Satz zum tatsächlichen Fehler des Kindes, beim Aufdecken erzeugt (DECISIONS 123) */
  reveal_note?: string | null;
}

type Attempts = Pick<StepTask, "correct_1" | "correct_2" | "correct_3">;
type Done = Attempts & Pick<StepTask, "revealed_at">;

/** Wie viele Versuche schon gemacht sind (0–3). */
export function attemptsUsed(t: Attempts): number {
  return [t.correct_1, t.correct_2, t.correct_3].filter((c) => c !== null).length;
}

/** Richtig gelöst (in irgendeinem Versuch). */
export function isSolved(t: Attempts): boolean {
  return t.correct_1 === true || t.correct_2 === true || t.correct_3 === true;
}

/** Erledigt: richtig gelöst oder Lösungsweg aufgedeckt. */
export function isDone(t: Done): boolean {
  return isSolved(t) || t.revealed_at !== null;
}

/** Welcher Versuch steht an? null = erledigt bzw. keine Versuche mehr. */
export function attemptOf(t: Done): 1 | 2 | 3 | null {
  if (isDone(t)) return null;
  const n = attemptsUsed(t) + 1;
  return n <= MAX_ATTEMPTS ? (n as 1 | 2 | 3) : null;
}

/** Benutzte Tipps: „Tipp zeigen“ vor dem ersten Versuch zählt mit. */
export function tipsUsed(t: Pick<StepTask, "hint_shown" | "tips">): number {
  return (t.hint_shown ? 1 : 0) + (t.tips?.length ?? 0);
}

/** „Tipp bitte“ geht nach einem falschen Versuch: höchstens ein KI-Tipp pro falschem Versuch, insgesamt 2 Tipps. */
export function canTip(t: Done & Pick<StepTask, "hint_shown" | "tips">): boolean {
  if (isDone(t)) return false;
  const wrong = attemptsUsed(t);
  return wrong >= 1 && tipsUsed(t) < MAX_TIPS && (t.tips?.length ?? 0) < wrong;
}

/** Die aktuelle Aufgabe: die erste, die noch nicht erledigt ist (null = alle erledigt). */
export function currentIdx(tasks: (Done & { idx: number })[]): number | null {
  return [...tasks].sort((a, b) => a.idx - b.idx).find((t) => !isDone(t))?.idx ?? null;
}

/** Musterlösung (Lösungsweg) nur, wenn sie aufgedeckt ist – per Knopf, nach dem 3. Fehlversuch oder für die Eltern. */
export function solutionVisible(t: Pick<StepTask, "revealed_at">): boolean {
  return t.revealed_at !== null;
}

export type Next = "next" | "retry" | "revealed";

/** Was nach „Prüfen“ passiert: richtig → weiter; falsch mit Versuchen übrig → Knöpfe; 3. falsch → Lösungsweg. */
export function nextAfter(attempt: 1 | 2 | 3, correct: boolean): Next {
  if (correct) return "next";
  return attempt >= MAX_ATTEMPTS ? "revealed" : "retry";
}

/** Erklärung läuft gerade (alte Zeilen: auch eine offene Prüfaufgabe). */
export function helpOpen(help: HelpStatus | null): boolean {
  return help === "explaining" || help === "checking";
}

export type Outcome = "ok" | "tip" | "help" | "revealed";

/** Markierung für Kind und Eltern: richtig, mit Tipp, mit Erklärung, Lösung angesehen (null = noch offen). */
export function outcomeOf(t: Done & Pick<StepTask, "hint_shown" | "tips">, help: HelpStatus | null): Outcome | null {
  if (isSolved(t)) {
    if (help !== null) return "help";
    return tipsUsed(t) > 0 ? "tip" : "ok";
  }
  return t.revealed_at !== null ? "revealed" : null;
}

/** Alle Aufgaben erledigt und keine Erklärung mehr offen → weiter zur Zusammenfassung. */
export function allDone(tasks: (Done & { idx: number })[], helpOf: Map<number, HelpStatus>): boolean {
  return tasks.length > 0 && tasks.every((t) => isDone(t) && !helpOpen(helpOf.get(t.idx) ?? null));
}

export { isStuckAnswer };

/** Was das Kind von einer Aufgabe sieht – die Musterlösung nur, wenn aufgedeckt. */
export function publicTask(t: StepTask, help: HelpStatus | null) {
  return {
    idx: t.idx,
    question: t.question,
    hint: t.hint,
    answer_1: t.answer_1,
    correct_1: t.correct_1,
    answer_2: t.answer_2,
    correct_2: t.correct_2,
    answer_3: t.answer_3,
    correct_3: t.correct_3,
    comment: [t.comment_3, t.comment_2, t.comment_1].find((c) => c !== null && c !== "") ?? null,
    hint_shown: t.hint_shown,
    tips: (t.tips ?? []).map((x) => x.text),
    can_tip: canTip(t),
    attempts: attemptsUsed(t),
    revealed: t.revealed_at !== null,
    reveal_reason: t.reveal_reason,
    solution: solutionVisible(t) ? t.solution : undefined,
    reveal_note: solutionVisible(t) ? t.reveal_note ?? null : null,
    batch: t.batch ?? 0,
    help_status: help,
    outcome: outcomeOf(t, help),
  };
}

/** Ergebnis aus der Musterlösung: Zeile „Ergebnis: …“, sonst die letzte Zeile (nach dem letzten „=“). */
export function resultOf(solution: string): string {
  const lines = solution.split("\n").map((l) => l.trim()).filter(Boolean);
  const tagged = lines.find((l) => /^(ergebnis|lösung|antwort)\s*:/i.test(l));
  const line = tagged ? tagged.replace(/^[^:]*:\s*/, "") : (lines[lines.length - 1] ?? "");
  const afterEq = line.includes("=") ? line.slice(line.lastIndexOf("=") + 1) : line;
  return afterEq.replace(/^\d+\.\s+/, "").replace(/[.!]+$/, "").trim();
}

function tokens(s: string): string[] {
  return s.toLowerCase().replace(/(\d),(\d)/g, "$1.$2").replace(/[^\p{L}\p{N}.\/]+/gu, " ").trim().split(" ").filter(Boolean);
}

/**
 * Verrät der Tipp das Ergebnis? Das Ergebnis (als Wortfolge) kommt im Tipp vor. Nur für kurze Ergebnisse
 * (bis 6 Wörter); bei langen Antworten (Sätzen) prüft die KI-Regel allein.
 */
export function leaksResult(tip: string, solution: string): boolean {
  const res = tokens(resultOf(solution).replace(/\.$/, ""));
  if (!res.length || res.length > 6) return false;
  const t = tokens(tip).map((w) => w.replace(/\.$/, ""));
  for (let i = 0; i + res.length <= t.length; i++) {
    if (res.every((w, j) => t[i + j] === w.replace(/\.$/, ""))) return true;
  }
  return false;
}

export const CHECK_RULES = (attempt: number, withScratch: boolean, withPhoto: boolean) => `Prüfe die Antwort des Kindes auf genau diese eine Aufgabe (Versuch ${attempt} von ${MAX_ATTEMPTS}).
Grundsatz: korrigieren ja, wegen Kleinigkeiten ablehnen nein.
– Richtig ist eine Antwort, wenn sie inhaltlich bzw. grammatisch das trifft, was die Aufgabe prüft. Kleinigkeiten, die nicht Kern der Aufgabe sind, machen eine Antwort nie falsch.
– Gleichwertig und damit richtig: andere Schreibweisen (z. B. 0,5 = 1/2 = ,5), Kurz- und Langform (wasn't = was not, didn't = did not, I'm = I am, can't = cannot), andere korrekte Formulierungen, Groß-/Kleinschreibung, fehlender oder anderer Satzpunkt, Einheit weggelassen, wenn eindeutig.
– Apostrophe sind schon vereinheitlicht (’ ‘ \` ´ ' gelten alle gleich).
– Kleine Schreibfehler, bei denen klar ist, dass das Kind es kann (z. B. „was'nt“ statt „wasn't“), gelten als richtig. Nur wenn genau die Schreibweise das Geprüfte ist (z. B. Rechtschreib- oder Vokabelaufgabe), zählt sie.
– Falsch ist eine Antwort nur, wenn genau das nicht stimmt, was die Aufgabe prüft.
– Beispiele (Musterlösung „She wasn't in the kitchen.“, geprüft wird die Verneinung von „to be“ in der Vergangenheit):
  „She was not in the kitchen“ → richtig, hinweis: „Stimmt! Man sagt auch kurz: She wasn't in the kitchen.“
  „She was'nt in the kitchen“ → richtig, hinweis: „Richtig! Kleiner Tipp: Man schreibt wasn't.“
  „she wasn't in the kitchen“ → richtig, kein hinweis
  „She were not in the kitchen“ → falsch, denn genau die Form von „to be“ wird geprüft.
${withScratch || withPhoto ? `– ${withScratch ? "Das Bild zeigt den Notizblock des Kindes (Nebenrechnungen)" : "Das Foto zeigt den Rechenweg des Kindes"}. Bewertet wird nur das Ergebnis. Ist auf dem Bild nichts Lesbares, ignoriere es.\n` : ""}– Bei richtig, aber nicht ganz perfekt: „hinweis“ = ein kurzer, freundlicher Satz zum Lernen – was nicht ganz stimmte oder wie man es (üblicher) ausdrückt. Das ist eine Korrektur zum Lernen, kein Punktabzug: die Aufgabe zählt trotzdem als richtig gelöst (nicht als „mit Tipp“). Sonst „hinweis“ leer.
– Bei richtig: „kommentar“ höchstens ein kurzer Satz zum Weg${withScratch || withPhoto ? " (beziehe den Weg auf dem Bild ein)" : ""}, sonst leer.
– Bei falsch: „kommentar“ und „hinweis“ leer lassen. Keine Erklärung, kein Hinweis, keine Lösung – das Kind holt sich selbst einen Tipp, wenn es einen möchte.
– „sorge“ = true nur bei Anzeichen von Belastung oder Gefahr.`;

export const TIP_RULES = (n: number) => `Das Kind hat diese Aufgabe falsch gelöst und bittet um einen Tipp (Tipp ${n} von höchstens ${MAX_TIPS}).
– Genau EIN kurzer Hinweis zu genau dieser Aufgabe: 1–2 Sätze, höchstens 30 Wörter.
– Der Hinweis stößt den nächsten Schritt an (z. B. „Was musst du zuerst ausrechnen?“, „Schau, welche Zeitform das Signalwort verlangt.“).
– Verrate NIE das Ergebnis, nicht die Lösung, auch nicht teilweise, und rechne den Weg nicht vor. Nenne keine Zahl und kein Wort, das die Antwort ist.
– Keine Erklärung des ganzen Themas, kein Beispiel mit Lösung, keine Aufzählung.${n >= 2 ? `
– Das ist der zweite Tipp: Er darf konkreter sein als der erste (z. B. auf den Fehler im letzten Versuch zeigen oder den genauen nächsten Rechenschritt nennen), verrät aber trotzdem nicht das Ergebnis. Wiederhole den ersten Tipp nicht.` : ""}
– Bezieh dich auf die tatsächlichen Antworten des Kindes (unten) und auf seinen konkreten Fehler, nicht auf allgemeine Fehler, die es gar nicht gemacht hat. Beispiel: Hat das Kind „She were not …“ geschrieben, passt „Schau, welche Form von ‚to be‘ zu ‚she‘ gehört.“ – nicht „Denk an didn't“, wenn es nie „didn't“ geschrieben hat.
– Ton: warm und ermutigend, Du-Form.
– „sorge“ = true nur bei Anzeichen von Belastung oder Gefahr in den Antworten.`;

/** Die bisherigen Versuche des Kindes für den Prompt (Tipp, Fehler-Satz zum Lösungsweg). */
export function attemptLines(t: Pick<StepTask, "answer_1" | "answer_2" | "answer_3" | "correct_1" | "correct_2" | "correct_3">, wrap: (s: string) => string): string[] {
  const answers = [t.answer_1, t.answer_2, t.answer_3];
  const correct = [t.correct_1, t.correct_2, t.correct_3];
  return answers.flatMap((a, i) => a === null ? [] : [`${i + 1}. Versuch des Kindes (${correct[i] === true ? "richtig" : "falsch"}): ${wrap(a)}`]);
}

/** Hat das Kind echte Antworten gegeben (nicht nur „keine Ahnung“)? Dann lohnt ein Satz zu seinem Fehler. */
export function hasRealAttempt(t: Pick<StepTask, "answer_1" | "answer_2" | "answer_3">): boolean {
  return [t.answer_1, t.answer_2, t.answer_3].some((a) => a !== null && a.trim() !== "" && !isStuckAnswer(a));
}

export const REVEAL_RULES = `Das Kind bekommt gleich den Lösungsweg zu dieser Aufgabe. Schreib davor GENAU EINEN kurzen Satz (höchstens 25 Wörter) zu seinem tatsächlichen Fehler.
– Bezieh dich nur auf das, was das Kind wirklich geschrieben hat (seine Versuche stehen unten), nicht auf allgemeine Fehler, die es nicht gemacht hat.
– Beispiel: Musterlösung „She wasn't in the kitchen.“, Kind schrieb „She were not in the kitchen“ → „Bei ‚she‘ heißt es was, nicht were.“ Nicht: „Achtung, kein didn't!“, wenn das Kind nie didn't geschrieben hat.
– Kein Vorwurf, Du-Form, freundlich. Hat das Kind nichts Verwertbares geschrieben, lass „fehler“ leer.
– „sorge“ = true nur bei Anzeichen von Belastung oder Gefahr in den Antworten.`;

export const MAX_EXTRA_ROUNDS = 3;

/** Aufgaben pro Extra-Schwung: 3 bei kleinen Einheiten (bis 4 Aufgaben), sonst 4. */
export function extraTaskCount(perUnit: number | null | undefined): number {
  return (perUnit ?? 4) <= 4 ? 3 : 4;
}

/** Größter Schwung (0 = nur die Aufgaben der Einheit). */
export function lastBatch(tasks: { batch?: number }[]): number {
  return tasks.reduce((m, t) => Math.max(m, t.batch ?? 0), 0);
}

/** Extra-Schwünge, deren Aufgaben alle erledigt sind (für die Aura, die erst nach Abschluss kommt). */
export function finishedBatches(tasks: (Done & { idx: number; batch?: number })[], helpOf: Map<number, HelpStatus>): number[] {
  const batches = [...new Set(tasks.map((t) => t.batch ?? 0))].filter((b) => b > 0);
  return batches.filter((b) => allDone(tasks.filter((t) => (t.batch ?? 0) === b), helpOf)).sort();
}

/** „Noch ein Schwung?“ anbieten: alles erledigt, weniger als 3 Extra-Schwünge, nicht schon „Nein“ gesagt. */
export function extraOffer(s: { extra_rounds?: number; extra_declined?: boolean; status: string }, done: boolean): boolean {
  return done && (s.status === "started" || s.status === "tasks_done") && (s.extra_rounds ?? 0) < MAX_EXTRA_ROUNDS && !s.extra_declined;
}

/** Aufgaben mit Fehlern (für den nächsten Schwung: bevorzugt diese Aufgabentypen). */
export function mistakeTasks<T extends Attempts & Pick<StepTask, "revealed_at">>(tasks: T[]): T[] {
  return tasks.filter((t) => t.correct_1 === false || (t.revealed_at !== null && !isSolved(t)));
}

/** Aufgaben pro Einheit: Einstellung der Familie (3–10, Standard 4); Prüfungsmodus bzw. wiederholte Schwachstellen 2 mehr, höchstens 10. */
export function tasksFor(perUnit: number | null | undefined, more: boolean): number {
  const base = Number.isInteger(perUnit) && perUnit! >= 3 && perUnit! <= 10 ? perUnit! : 4;
  return Math.min(10, base + (more ? 2 : 0));
}

/** Erste Aufgabe, die noch nicht erledigt ist oder deren Erklärung noch läuft (null = alles erledigt). */
export function firstOpen(tasks: (Done & { idx: number })[], helpOf: Map<number, HelpStatus>): number | null {
  return [...tasks].sort((a, b) => a.idx - b.idx).find((t) => !isDone(t) || helpOpen(helpOf.get(t.idx) ?? null))?.idx ?? null;
}

export type CompleteGate = { ok: true; heal: boolean } | { ok: false; openIdx: number | null };

/**
 * Darf die Einheit abgeschlossen werden? „tasks_done“ → ja. Noch „started“, aber nach Serverlogik alles erledigt
 * (z. B. Status nicht nachgezogen) → ja, Status selbst nachziehen. Sonst: welche Aufgabe noch offen ist.
 */
export function completeGate(status: string, tasks: (Done & { idx: number })[], helpOf: Map<number, HelpStatus>): CompleteGate {
  if (status === "tasks_done") return { ok: true, heal: false };
  if (status === "started" && allDone(tasks, helpOf)) return { ok: true, heal: true };
  return { ok: false, openIdx: firstOpen(tasks, helpOf) };
}
