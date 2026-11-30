// Verdienstlogik (SPEC 5.3). Reine Funktionen ohne I/O – vollständig getestet in earnings_test.ts.
// Gebucht wird in SQL (complete_session_and_book), idempotent über den Unique-Index.

import { addDays, isWeekend, weekStart } from "./dates.ts";

export interface EarningSettings {
  cents_per_day: number;
  streak_days: number;
  streak_bonus_cents: number;
  weekly_cap_cents: number;
}

export interface LedgerEntry {
  date: string; // YYYY-MM-DD
  kind: "day" | "streak_bonus" | "payout" | "correction";
  cents: number;
}

export interface EarningInput {
  today: string;
  settings: EarningSettings;
  /** Buchungen des Kindes (mindestens: alle `day` der letzten ~400 Tage und alle Buchungen der aktuellen Woche). */
  ledger: LedgerEntry[];
  /** Schulfreie Tage (Ferien, Feiertage) als YYYY-MM-DD. Wochenenden sind immer schulfrei. */
  holidays: Iterable<string>;
}

export interface EarningResult {
  /** true, wenn heute schon eine `day`-Buchung existiert → nichts gutschreiben. */
  alreadyBookedToday: boolean;
  /** Serie inklusive heute (nur sinnvoll, wenn nicht alreadyBookedToday). */
  streak: number;
  dayCents: number;
  bonusCents: number;
}

const MAX_LOOKBACK_DAYS = 400;

export function isSchoolDay(iso: string, holidays: Set<string>): boolean {
  return !isWeekend(iso) && !holidays.has(iso);
}

/**
 * Anzahl aufeinanderfolgender Tage mit `day`-Buchung, rückwärts ab `fromDay` (inklusive).
 * Schulfreie Tage ohne Buchung unterbrechen nicht; schulfreie Tage mit Buchung zählen mit.
 * Ein Schultag ohne Buchung beendet die Serie.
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

/** Serie, wie sie im Heute-Screen angezeigt wird. */
export function currentStreak(today: string, ledger: LedgerEntry[], holidays: Iterable<string>): number {
  const hol = new Set(holidays);
  const booked = new Set(ledger.filter((e) => e.kind === "day").map((e) => e.date));
  if (booked.has(today)) return chainLength(today, booked, hol);
  return chainLength(addDays(today, -1), booked, hol);
}

export function computeEarning(input: EarningInput): EarningResult {
  const { today, settings, ledger } = input;
  const holidays = new Set(input.holidays);
  const bookedDays = new Set(ledger.filter((e) => e.kind === "day").map((e) => e.date));

  if (bookedDays.has(today)) {
    return { alreadyBookedToday: true, streak: chainLength(today, bookedDays, holidays), dayCents: 0, bonusCents: 0 };
  }

  const streak = chainLength(addDays(today, -1), bookedDays, holidays) + 1;

  const monday = weekStart(today);
  const earnedThisWeek = ledger
    .filter((e) => (e.kind === "day" || e.kind === "streak_bonus") && e.date >= monday && e.date <= today)
    .reduce((sum, e) => sum + e.cents, 0);
  let remaining = Math.max(0, settings.weekly_cap_cents - earnedThisWeek);

  const dayCents = Math.max(0, Math.min(settings.cents_per_day, remaining));
  remaining -= dayCents;

  let bonusCents = 0;
  if (settings.streak_days > 0 && streak % settings.streak_days === 0) {
    bonusCents = Math.max(0, Math.min(settings.streak_bonus_cents, remaining));
  }

  return { alreadyBookedToday: false, streak, dayCents, bonusCents };
}
