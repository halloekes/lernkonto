// „Anders gelernt“ (docs/DECISIONS.md 104 ff.): Lernen außerhalb der App zählt als Lerntag.
// Reine Regeln ohne I/O – getestet in other_learning_test.ts. Buchung: SQL book_other_learning.
import type { FamilySettings } from "./db.ts";
import { addDays } from "./dates.ts";
import { MIN_WORDS, wordCount } from "./summary.ts";

export const OTHER_KINDS = ["tutoring", "parents", "exam", "other"] as const;
export type OtherKind = typeof OTHER_KINDS[number];

export function isOtherKind(v: unknown): v is OtherKind {
  return typeof v === "string" && (OTHER_KINDS as readonly string[]).includes(v);
}

/** Nur heute oder gestern (nicht weiter zurück). */
export function otherDate(day: unknown, today: string): string | null {
  if (day === "today") return today;
  if (day === "yesterday") return addDays(today, -1);
  return null;
}

/** Pflichtsatz: mindestens 3 Wörter, keine KI-Prüfung. */
export function noteOk(note: string): boolean {
  return wordCount(note) >= MIN_WORDS;
}

/** Aura für einen Eintrag: eigener Betrag aus den Einstellungen, sonst wie eine Einheit. */
export function starsForOther(settings: Pick<FamilySettings, "stars_other" | "stars_per_unit">): number {
  return settings.stars_other ?? settings.stars_per_unit;
}

/** Für welche Tage ein Eintrag noch möglich ist: kein Eintrag und keine abgeschlossene Einheit an dem Tag. */
export function otherOptions(today: string, learnedDays: Iterable<string>, loggedDays: Iterable<string>): { today: boolean; yesterday: boolean } {
  const taken = new Set([...learnedDays, ...loggedDays]);
  return { today: !taken.has(today), yesterday: !taken.has(addDays(today, -1)) };
}
