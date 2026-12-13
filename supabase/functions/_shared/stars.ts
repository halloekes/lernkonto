// Sterne (SPEC-belohnungen 3): fürs Dranbleiben, nie für Richtigkeit. Buchen nur über book_stars (SQL,
// transaktional, einmal pro Tag bzw. Woche). Reine Rechenfunktionen hier, damit sie testbar sind.
import { db, type FamilySettings } from "./db.ts";
import { addDays, berlinToday, weekStart } from "./dates.ts";
import { HttpError } from "./http.ts";
import { AURA } from "./wording.ts";

/** Lerntage (Mo–So) in der Woche von `today`. */
export function learnedThisWeek(today: string, learnedDays: Iterable<string>): number {
  const monday = weekStart(today);
  const sunday = addDays(monday, 6);
  let n = 0;
  for (const d of new Set(learnedDays)) if (d >= monday && d <= sunday) n++;
  return n;
}

/** Was eine abgeschlossene Einheit an Sternen bringen kann (die Datenbank verhindert Doppelbuchungen). */
export function starsForUnit(settings: FamilySettings, isExam: boolean, weekCount: number) {
  return {
    unit: settings.stars_per_unit,
    exam: isExam ? settings.stars_exam_bonus : 0,
    week: weekCount >= settings.week_goal_days ? settings.stars_week_goal : 0,
  };
}

// other = „anders gelernt“, other_revoke = dessen Rücknahme durch die Eltern (negativ, gleicht aus)
const EARNED_KINDS = new Set(["unit", "exam_bonus", "week_goal", "blitz", "other", "other_revoke", "extra_round"]);

/** Gutschriften dieser Woche (Mo–So): Einheiten, anders gelernt, Prüfungsbonus, Wochenziel, Blitzrunde. Einlösungen,
 *  Rückgaben und Korrekturen zählen nicht – „+X Aura diese Woche“ zeigt nur Verdientes. */
export function auraThisWeek(today: string, rows: { date: string; kind: string; stars: number }[]): number {
  const monday = weekStart(today);
  const sunday = addDays(monday, 6);
  return rows.filter((r) => EARNED_KINDS.has(r.kind) && r.date >= monday && r.date <= sunday).reduce((s, r) => s + r.stars, 0);
}

export interface StarStatus {
  balance: number;
  reserved: number;
  /** Gutschriften dieser Woche */
  week: number;
}

/** Stand = Summe aller Buchungen; reserviert = Sterne offener Einlösungen (sind schon abgezogen). */
export async function starStatus(childId: string, today = berlinToday()): Promise<StarStatus> {
  const [{ data: rows, error }, { data: open, error: e2 }] = await Promise.all([
    db().from("star_ledger").select("stars, kind, date").eq("child_id", childId),
    db().from("wish_redemptions").select("stars").eq("child_id", childId).eq("status", "requested"),
  ]);
  if (error || e2) throw new HttpError(500, `Die ${AURA} konnte nicht geladen werden.`, (error ?? e2)?.message);
  return {
    balance: (rows ?? []).reduce((s, r) => s + (r.stars as number), 0),
    reserved: (open ?? []).reduce((s, r) => s + (r.stars as number), 0),
    week: auraThisWeek(today, (rows ?? []) as { date: string; kind: string; stars: number }[]),
  };
}

export async function bookUnitStars(
  childId: string, sessionId: string, today: string, settings: FamilySettings, isExam: boolean, weekCount: number,
): Promise<{ unit?: number; exam_bonus?: number; week_goal?: number }> {
  const s = starsForUnit(settings, isExam, weekCount);
  const { data, error } = await db().rpc("book_stars", {
    p_child: childId, p_session: sessionId, p_date: today, p_week_start: weekStart(today),
    p_unit: s.unit, p_exam: s.exam, p_week: s.week,
  });
  if (error) throw new HttpError(500, `Die ${AURA} konnte nicht gebucht werden.`, error.message);
  return (data ?? {}) as { unit?: number; exam_bonus?: number; week_goal?: number };
}
