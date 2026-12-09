// Aura von Hand nachtragen (docs/DECISIONS.md 113): Eltern, die das Kind verwalten, buchen Aura für einen
// vergangenen Tag (oder heute), mit Pflicht-Grund. Reine Prüfregeln ohne I/O – getestet in manual_aura_test.ts.
// Buchung: SQL book_manual_aura (prüft das Datum noch einmal unter Sperre).
import {
  MANUAL_DATE_BAD, MANUAL_DATE_FUTURE, MANUAL_REASON_SHORT, MANUAL_STARS_BAD,
} from "./wording.ts";

export const MANUAL_MAX_STARS = 500;
export const MANUAL_REASON_MIN = 3;
export const MANUAL_REASON_MAX = 200;

export interface ManualInput {
  date: string;
  stars: number;
  reason: string;
  learn: boolean;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function validIso(s: string): boolean {
  if (!ISO.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Prüft Datum (nicht in der Zukunft), Betrag (1–500, ganze Zahl) und Grund (3–200 Zeichen). */
export function parseManual(body: Record<string, unknown>, today: string): ManualInput | { error: string } {
  const date = typeof body.date === "string" ? body.date.trim() : "";
  if (!validIso(date)) return { error: MANUAL_DATE_BAD };
  if (date > today) return { error: MANUAL_DATE_FUTURE };
  const stars = typeof body.stars === "number" ? body.stars : Number(body.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > MANUAL_MAX_STARS) return { error: MANUAL_STARS_BAD };
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < MANUAL_REASON_MIN || reason.length > MANUAL_REASON_MAX) return { error: MANUAL_REASON_SHORT };
  return { date, stars, reason, learn: body.learn === true };
}
