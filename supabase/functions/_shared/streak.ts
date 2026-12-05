// Serie (Lerntage am Stück). Reine Funktionen ohne I/O – getestet in streak_test.ts.
// Geld wird seit dem 5.12.2026 nicht mehr berechnet oder gebucht; Belohnung läuft über Aura (stars.ts).

import { addDays, isWeekend } from "./dates.ts";

/** Ein Lerntag. `ledger`-Zeilen (historisch) haben dieselbe Form; gezählt werden nur `kind = "day"`. */
export interface LedgerEntry {
  date: string; // YYYY-MM-DD
  kind: "day" | "streak_bonus" | "payout" | "correction";
  cents: number;
}

const MAX_LOOKBACK_DAYS = 400;

export function isSchoolDay(iso: string, holidays: Set<string>): boolean {
  return !isWeekend(iso) && !holidays.has(iso);
}

/**
 * Anzahl aufeinanderfolgender Lerntage, rückwärts ab `fromDay` (inklusive).
 * Schulfreie Tage ohne Lernen unterbrechen nicht; schulfreie Tage mit Lernen zählen mit.
 * Ein Schultag ohne Lernen beendet die Serie.
 */
export function chainLength(fromDay: string, bookedDays: Set<string>, holidays: Set<string>): number {
  let count = 0;
  let d = fromDay;
  for (let i = 0; i < MAX_LOOKBACK_DAYS; i++) {
    if (bookedDays.has(d)) {
      count++;
    } else if (isSchoolDay(d, holidays)) {
      break;
    }
    d = addDays(d, -1);
  }
  return count;
}

/** Serie, wie sie angezeigt wird: heute gelernt → inklusive heute, sonst bis gestern (heute ist noch offen). */
export function currentStreak(today: string, entries: LedgerEntry[], holidays: Iterable<string>): number {
  const hol = new Set(holidays);
  const booked = new Set(entries.filter((e) => e.kind === "day").map((e) => e.date));
  if (booked.has(today)) return chainLength(today, booked, hol);
  return chainLength(addDays(today, -1), booked, hol);
}
