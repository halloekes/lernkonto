// Serie, Lerntage und Aura-Form für ein Kind (liest mit service_role).
// Seit dem 5.12.2026 wird hier kein Geld mehr berechnet oder gebucht. Die Tabelle `ledger` bleibt
// unverändert erhalten („Nichts geht verloren“); ihre alten Tagesbuchungen zählen weiter als Lerntage.
import { db, type FamilySettings } from "./db.ts";
import { HttpError } from "./http.ts";
import { addDays, berlinToday } from "./dates.ts";
import { currentStreak, isSchoolDay, type LedgerEntry } from "./streak.ts";
import { todayState } from "./today_state.ts";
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

/** Lerntage: Tage mit mindestens einer abgeschlossenen Einheit oder einem gültigen „anders gelernt“-Eintrag
 *  (docs/DECISIONS.md 104). Zurückgenommene Einträge zählen nicht. */
export async function loadLearnedDays(childId: string, today: string): Promise<string[]> {
  const [{ data, error }, other] = await Promise.all([
    db().from("sessions").select("date").eq("child_id", childId).eq("status", "completed")
      .gte("date", addDays(today, -410)).lte("date", today),
    db().from("other_learning").select("date").eq("child_id", childId).eq("status", "active")
      .gte("date", addDays(today, -410)).lte("date", today),
  ]);
  if (error || other.error) throw new HttpError(500, "Die Einheiten konnten nicht geladen werden.", (error ?? other.error)?.message);
  return [...new Set([...(data ?? []), ...(other.data ?? [])].map((r) => r.date as string))];
}

/** Lerntage für die Serien-Logik: abgeschlossene Einheiten plus historische Tagesbuchungen. */
export function learnedEntries(learnedDays: string[], ledger: LedgerEntry[]): LedgerEntry[] {
  const days = new Set([...learnedDays, ...ledger.filter((e) => e.kind === "day").map((e) => e.date)]);
  return [...days].map((date) => ({ date, kind: "day" as const, cents: 0 }));
}

export async function accountStatus(childId: string, settings: FamilySettings) {
  const today = berlinToday();
  const [ledger, holidays, learnedDays, open, first] = await Promise.all([
    loadLedgerWindow(childId, today),
    loadHolidays(settings.school_state, today, childId),
    loadLearnedDays(childId, today),
    // heute angefangene, noch nicht abgeschlossene Einheit (für „Heute: Einheit angefangen“)
    db().from("sessions").select("id").eq("child_id", childId).eq("date", today).in("status", ["started", "tasks_done"])
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
    // erster Tag mit der App: Datum der ersten Einheit (für die Aura-Form)
    db().from("sessions").select("date").eq("child_id", childId).order("date").limit(1).maybeSingle(),
  ]);
  const learned = learnedEntries(learnedDays, ledger);
  const doneToday = learned.some((e) => e.date === today);
  return {
    today,
    // Serie = Lerntage am Stück
    streak: currentStreak(today, learned, holidays),
    done_today: doneToday,
    // Was heute noch fehlt: done / started / none / free (Texte in src/lib/wording.ts)
    today_state: todayState({ doneToday, openSession: !!open.data, schoolDay: isSchoolDay(today, new Set(holidays)) }),
    // War gestern ein Schultag? (für den Hinweis „Gestern Nachhilfe? Heute kannst du’s noch nachtragen.“)
    yesterday_school: isSchoolDay(addDays(today, -1), new Set(holidays)),
    open_session_id: (open.data?.id as string | undefined) ?? null,
    // Aura-Form 0–100 % (reine Anzeige; dem Kind nur mit Aura Farming, siehe withoutAuraForm)
    aura_form: auraForm(today, learned.map((e) => e.date), holidays, (first.data?.date as string | undefined) ?? null),
  };
}

/** Für Antworten an das Kind: ohne Aura Farming keine Aura-Form. */
export function withoutAuraForm<T extends Record<string, unknown>>(status: T, starsEnabled: boolean): T {
  if (starsEnabled) return status;
  const copy: Record<string, unknown> = { ...status };
  delete copy.aura_form;
  return copy as T;
}
