// Spielelemente für die Kinder-Ansicht: Wochenleiste, Weg zum Serienbonus, Stufen und Sticker.
// Alles belohnt Dranbleiben und Neugier, nie richtige Antworten (CLAUDE.md). Keine Noten, kein Vergleich
// zwischen Geschwistern. Reine Funktionen hier, Laden in childProgress().
import { db, type FamilySettings } from "./db.ts";
import { addDays } from "./dates.ts";
import { chainLength, isSchoolDay, type LedgerEntry } from "./earnings.ts";
import { learnedEntries, loadHolidays, loadLearnedDays, loadLedgerWindow } from "./account.ts";
import { subjectKey } from "./memory.ts";

export type DayState = "done" | "missed" | "free" | "open" | "future";
export interface WeekDay { date: string; label: string; state: DayState }

const LABELS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
function weekday(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Mo–Fr der aktuellen Woche, Sa/So nur wenn dort gelernt wurde. */
export function weekStrip(today: string, booked: Set<string>, holidays: Set<string>): WeekDay[] {
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  const out: WeekDay[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(monday, i);
    const wd = weekday(date);
    const weekend = wd === 0 || wd === 6;
    if (weekend && !booked.has(date)) continue;
    let state: DayState;
    if (booked.has(date)) state = "done";
    else if (date > today) state = isSchoolDay(date, holidays) ? "future" : "free";
    else if (date === today) state = isSchoolDay(date, holidays) ? "open" : "free";
    else state = isSchoolDay(date, holidays) ? "missed" : "free";
    out.push({ date, label: LABELS[wd], state });
  }
  return out;
}

/** Fortschritt zum nächsten Serienbonus: `filled` von `of` Punkten. `streak` inkl. heute, falls heute geschafft. */
export function bonusProgress(streak: number, streakDays: number, doneToday: boolean): { filled: number; of: number; days_left: number } | null {
  if (streakDays <= 0) return null;
  const rest = streak % streakDays;
  // heute geschafft und genau beim Bonus gelandet → alle Punkte voll
  const filled = doneToday && streak > 0 && rest === 0 ? streakDays : rest;
  // wie viele Lerntage (inkl. heute, falls noch offen) bis zum nächsten Bonus
  const days_left = filled === streakDays ? streakDays : streakDays - rest;
  return { filled, of: streakDays, days_left };
}

/** Ohne Taschengeld: Wochenziel = Lerntage in dieser Woche (Mo–So) von `goal` (höchstens 7). */
export function weeklyGoal(today: string, learned: Set<string>, goal: number): { filled: number; of: number; days_left: number } {
  const of = Math.max(1, Math.min(7, goal));
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  let count = 0;
  for (let i = 0; i < 7; i++) if (learned.has(addDays(monday, i))) count++;
  const filled = Math.min(count, of);
  return { filled, of, days_left: of - filled };
}

export const LEVELS = [
  { at: 0, name: "Samenkorn", emoji: "🌰" },
  { at: 1, name: "Keimling", emoji: "🌱" },
  { at: 4, name: "Pflänzchen", emoji: "🌿" },
  { at: 8, name: "Kleeblatt", emoji: "🍀" },
  { at: 13, name: "Blüte", emoji: "🌷" },
  { at: 20, name: "Bäumchen", emoji: "🌳" },
  { at: 30, name: "Baum", emoji: "🌲" },
  { at: 45, name: "Wald", emoji: "🏞️" },
  { at: 65, name: "Berg", emoji: "⛰️" },
  { at: 90, name: "Sternschnuppe", emoji: "🌠" },
  { at: 125, name: "Rakete", emoji: "🚀" },
];

/** Stufe nach Anzahl abgeschlossener Einheiten (jede Einheit zählt, egal wie gut sie lief). */
export function levelFor(units: number) {
  let i = 0;
  while (i + 1 < LEVELS.length && units >= LEVELS[i + 1].at) i++;
  const cur = LEVELS[i];
  const next = LEVELS[i + 1] ?? null;
  return {
    level: i + 1,
    name: cur.name,
    emoji: cur.emoji,
    units,
    next_at: next?.at ?? null,
    next_name: next?.name ?? null,
    progress: next ? (units - cur.at) / (next.at - cur.at) : 1,
  };
}

export interface Stats {
  units: number;
  subjects: number;
  exam_units: number;
  best_streak: number;
  follow_ups: number;
  weekend_units: number;
}

export interface Sticker { id: string; emoji: string; title: string; text: string; earned: boolean; have: number; need: number }

const STICKERS: { id: string; emoji: string; title: string; text: string; stat: keyof Stats; need: number }[] = [
  { id: "start", emoji: "🎒", title: "Los geht’s", text: "Deine erste Einheit", stat: "units", need: 1 },
  { id: "units5", emoji: "🖐️", title: "Fünf auf einen Streich", text: "5 Einheiten geschafft", stat: "units", need: 5 },
  { id: "units10", emoji: "🔟", title: "Zehner-Club", text: "10 Einheiten geschafft", stat: "units", need: 10 },
  { id: "units25", emoji: "🏅", title: "Fleißmedaille", text: "25 Einheiten geschafft", stat: "units", need: 25 },
  { id: "units50", emoji: "🏆", title: "Pokal", text: "50 Einheiten geschafft", stat: "units", need: 50 },
  { id: "units100", emoji: "💯", title: "Hundert!", text: "100 Einheiten geschafft", stat: "units", need: 100 },
  { id: "streak3", emoji: "🔥", title: "Feuer gefangen", text: "3 Lerntage am Stück", stat: "best_streak", need: 3 },
  { id: "streak5", emoji: "🗓️", title: "Ganze Woche", text: "5 Lerntage am Stück", stat: "best_streak", need: 5 },
  { id: "streak10", emoji: "🌈", title: "Zwei Wochen dran", text: "10 Lerntage am Stück", stat: "best_streak", need: 10 },
  { id: "streak20", emoji: "💎", title: "Diamant-Serie", text: "20 Lerntage am Stück", stat: "best_streak", need: 20 },
  { id: "subjects3", emoji: "🧭", title: "Entdeckungsreise", text: "3 verschiedene Fächer geübt", stat: "subjects", need: 3 },
  { id: "subjects6", emoji: "🌍", title: "Weltenbummel", text: "6 verschiedene Fächer geübt", stat: "subjects", need: 6 },
  { id: "exam1", emoji: "🎯", title: "Gut vorbereitet", text: "Für eine Klassenarbeit geübt", stat: "exam_units", need: 1 },
  { id: "exam5", emoji: "🛡️", title: "Arbeiten-Profi", text: "5-mal für Arbeiten geübt", stat: "exam_units", need: 5 },
  { id: "curious", emoji: "❓", title: "Neugiernase", text: "10 Nachfragen gestellt", stat: "follow_ups", need: 10 },
  { id: "weekend", emoji: "🛋️", title: "Sonntagsschlau", text: "Am Wochenende gelernt", stat: "weekend_units", need: 1 },
];

export function stickers(s: Stats): Sticker[] {
  return STICKERS.map((d) => ({
    id: d.id, emoji: d.emoji, title: d.title, text: d.text,
    earned: s[d.stat] >= d.need, have: Math.min(s[d.stat], d.need), need: d.need,
  }));
}

/** Längste Serie im geladenen Zeitraum (gleiche Regeln wie die Gutschrift). */
export function bestStreak(ledger: LedgerEntry[], holidays: Set<string>): number {
  const booked = new Set(ledger.filter((e) => e.kind === "day").map((e) => e.date));
  let best = 0;
  // Serien enden an Tagen, deren Folgetag-Kette abreißt; es reicht, jede Buchung als Endpunkt zu prüfen
  for (const d of booked) if (!booked.has(addDays(d, 1))) best = Math.max(best, chainLength(d, booked, holidays));
  return best;
}

export interface ProgressInput {
  today: string;
  streak: number;
  money_streak: number;
  done_today: boolean;
}

/**
 * Ziele unter der Wochenleiste (SPEC-belohnungen 2, 3):
 * Taschengeld an → Weg zum Serienbonus (Euro). Sterne an → Wochenziel mit Sternen. Beides an → beide.
 * Nichts an → Wochenziel ohne Betrag.
 */
export type Goal =
  | { kind: "bonus"; filled: number; of: number; days_left: number; bonus_cents: number }
  | { kind: "week"; filled: number; of: number; days_left: number; stars?: number };

export function goalsFor(
  settings: FamilySettings,
  opts: { money_enabled: boolean; stars_enabled: boolean },
  st: { money_streak: number; done_today: boolean },
  week: { filled: number; of: number; days_left: number },
): Goal[] {
  const goals: Goal[] = [];
  if (opts.money_enabled) {
    const b = bonusProgress(st.money_streak, settings.streak_days, st.done_today);
    if (b) goals.push({ kind: "bonus", ...b, bonus_cents: settings.streak_bonus_cents });
  }
  if (opts.stars_enabled) goals.push({ kind: "week", ...week, stars: settings.stars_week_goal });
  else if (!opts.money_enabled) goals.push({ kind: "week", ...week });
  return goals;
}

export async function childProgress(
  childId: string, settings: FamilySettings, st: ProgressInput & { money_enabled: boolean; stars_enabled: boolean },
) {
  const { today, streak } = st;
  const [ledger, holidayList, learnedDays, { data: sessions }] = await Promise.all([
    loadLedgerWindow(childId, today),
    loadHolidays(settings.school_state, today, childId),
    loadLearnedDays(childId, today),
    db().from("sessions").select("subject, mode, follow_ups, date").eq("child_id", childId).eq("status", "completed"),
  ]);
  const holidays = new Set(holidayList);
  const learned = learnedEntries(learnedDays, ledger);
  const booked = new Set(learned.map((e) => e.date));
  const done = sessions ?? [];
  const stats: Stats = {
    units: done.length,
    subjects: new Set(done.map((s) => subjectKey(s.subject))).size,
    exam_units: done.filter((s) => s.mode === "exam_prep").length,
    best_streak: Math.max(bestStreak(learned, holidays), streak),
    follow_ups: done.reduce((n, s) => n + (s.follow_ups ?? 0), 0),
    weekend_units: done.filter((s) => [0, 6].includes(weekday(s.date))).length,
  };
  return {
    week: weekStrip(today, booked, holidays),
    goals: goalsFor(settings, st, st, weeklyGoal(today, booked, settings.week_goal_days)),
    level: levelFor(stats.units),
    stickers: stickers(stats),
    stats,
  };
}
