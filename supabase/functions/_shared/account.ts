// Serie, Lerntage und Aura-Form für ein Kind (liest mit service_role).
// Seit dem 5.12.2026 wird hier kein Geld mehr berechnet oder gebucht. Die Tabelle `ledger` bleibt
// unverändert erhalten („Nichts geht verloren“); ihre alten Tagesbuchungen zählen weiter als Lerntage.
import { db, type FamilySettings } from "./db.ts";
import { HttpError } from "./http.ts";
import { addDays, berlinToday } from "./dates.ts";
import { currentStreak, type LedgerEntry } from "./streak.ts";
import { auraForm } from "./aura_form.ts";

/** Historische Tagesbuchungen (nur lesen, nur für die Serie). */
export async function loadLedgerWindow(childId: string, today: string): Promise<LedgerEntry[]> {
  const { data, error } = await db()
    .from("ledger")
    .select("date, kind, cents")
    .eq("child_id", childId)
    .eq("kind", "day")
    .gte("date", addDays(today, -410))
    .lte("date", today);
  if (error) throw new HttpError(500, "Die Lerntage konnten nicht geladen werden.", error.message);
  return (data ?? []) as LedgerEntry[];
}

/** Schulfreie Tage: Ferien/Feiertage des Bundeslands plus – falls verbunden – die schulfreien Tage
 *  des Kindes aus beste.schule (SPEC 5.3). Vereinigung: ein Tag, der laut einer Quelle frei ist,
 *  unterbricht die Serie nicht. */
export async function loadHolidays(state: string, today: string, childId?: string): Promise<string[]> {
  const [{ data, error }, child] = await Promise.all([
    db().from("school_holidays").select("date").eq("state", state).gte("date", addDays(today, -410)).lte("date", today),
    childId
      ? db().from("school_free_days").select("date").eq("child_id", childId).gte("date", addDays(today, -410)).lte("date", today)
      : Promise.resolve({ data: [] as { date: string }[], error: null }),
  ]);
  if (error || child.error) throw new HttpError(500, "Die Ferien konnten nicht geladen werden.", (error ?? child.error)?.message);
  return [...new Set([...(data ?? []), ...(child.data ?? [])].map((r) => r.date as string))];
}

/** Tage mit mindestens einer abgeschlossenen Einheit. */
export async function loadLearnedDays(childId: string, today: string): Promise<string[]> {
  const { data, error } = await db()
    .from("sessions")
    .select("date")
    .eq("child_id", childId)
    .eq("status", "completed")
    .gte("date", addDays(today, -410))
    .lte("date", today);
  if (error) throw new HttpError(500, "Die Einheiten konnten nicht geladen werden.", error.message);
  return [...new Set((data ?? []).map((r) => r.date as string))];
}

/** Lerntage für die Serien-Logik: abgeschlossene Einheiten plus historische Tagesbuchungen. */
export function learnedEntries(learnedDays: string[], ledger: LedgerEntry[]): LedgerEntry[] {
  const days = new Set([...learnedDays, ...ledger.filter((e) => e.kind === "day").map((e) => e.date)]);
  return [...days].map((date) => ({ date, kind: "day" as const, cents: 0 }));
}

export async function accountStatus(childId: string, settings: FamilySettings) {
  const today = berlinToday();
  const [ledger, holidays, learnedDays] = await Promise.all([
    loadLedgerWindow(childId, today),
    loadHolidays(settings.school_state, today, childId),
    loadLearnedDays(childId, today),
  ]);
  const learned = learnedEntries(learnedDays, ledger);
  return {
    today,
    // Serie = Lerntage am Stück
    streak: currentStreak(today, learned, holidays),
    done_today: learned.some((e) => e.date === today),
    // Aura-Form 0–100 % (reine Anzeige; dem Kind nur mit Aura Farming, siehe withoutAuraForm)
    aura_form: auraForm(today, learned.map((e) => e.date), holidays),
  };
}

/** Für Antworten an das Kind: ohne Aura Farming keine Aura-Form. */
export function withoutAuraForm<T extends Record<string, unknown>>(status: T, starsEnabled: boolean): T {
  if (starsEnabled) return status;
  const copy: Record<string, unknown> = { ...status };
  delete copy.aura_form;
  return copy as T;
}
