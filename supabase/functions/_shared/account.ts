// Kontostand, Serie und Verdienst-Berechnung für ein Kind (liest mit service_role).
import { db, type FamilySettings } from "./db.ts";
import { HttpError } from "./http.ts";
import { addDays, berlinToday } from "./dates.ts";
import { computeEarning, currentStreak, type LedgerEntry } from "./earnings.ts";
import { auraForm } from "./aura_form.ts";

export async function loadLedgerWindow(childId: string, today: string): Promise<LedgerEntry[]> {
  const { data, error } = await db()
    .from("ledger")
    .select("date, kind, cents")
    .eq("child_id", childId)
    .gte("date", addDays(today, -410))
    .lte("date", today);
  if (error) throw new HttpError(500, "Das Konto konnte nicht geladen werden.", error.message);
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

export async function balanceOf(childId: string): Promise<{ balance: number; paidOut: number }> {
  const { data, error } = await db().from("balances").select("balance_cents, paid_out_cents").eq("child_id", childId).maybeSingle();
  if (error) throw new HttpError(500, "Der Kontostand konnte nicht geladen werden.", error.message);
  return { balance: data?.balance_cents ?? 0, paidOut: data?.paid_out_cents ?? 0 };
}

/** Tage mit mindestens einer abgeschlossenen Einheit (unabhängig vom Taschengeld). */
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

/** Lerntage als Tagesbuchungen für die Serien-Logik: abgeschlossene Einheiten plus frühere Tagesbuchungen. */
export function learnedEntries(learnedDays: string[], ledger: LedgerEntry[]): LedgerEntry[] {
  const days = new Set([...learnedDays, ...ledger.filter((e) => e.kind === "day").map((e) => e.date)]);
  return [...days].map((date) => ({ date, kind: "day" as const, cents: 0 }));
}

export async function accountStatus(childId: string, settings: FamilySettings, moneyEnabled: boolean) {
  const today = berlinToday();
  const [ledger, holidays, bal, learnedDays] = await Promise.all([
    loadLedgerWindow(childId, today),
    loadHolidays(settings.school_state, today, childId),
    balanceOf(childId),
    loadLearnedDays(childId, today),
  ]);
  const learned = learnedEntries(learnedDays, ledger);
  return {
    today,
    money_enabled: moneyEnabled,
    balance_cents: bal.balance,
    paid_out_cents: bal.paidOut,
    // Serie = Lerntage am Stück (zählt auch ohne Taschengeld)
    streak: currentStreak(today, learned, holidays),
    // Serie laut Buchungen: Grundlage für den Serienbonus, wenn Taschengeld an ist
    money_streak: currentStreak(today, ledger, holidays),
    done_today: learned.some((e) => e.date === today),
    // Aura-Form 0–100 % (reine Anzeige, nur mit Aura Farming sichtbar, siehe withoutAuraForm)
    aura_form: auraForm(today, learned.map((e) => e.date), holidays),
  };
}

/** Für Antworten an Kind und Eltern: ohne Taschengeld keine Beträge. */
export function withoutMoney<T extends Record<string, unknown>>(status: T, moneyEnabled: boolean): T {
  if (moneyEnabled) return status;
  const copy: Record<string, unknown> = { ...status };
  for (const k of ["balance_cents", "paid_out_cents", "money_streak", "credited_cents", "bonus_cents"]) delete copy[k];
  return copy as T;
}

/** Ohne Aura Farming keine Aura-Form. */
export function withoutAuraForm<T extends Record<string, unknown>>(status: T, starsEnabled: boolean): T {
  if (starsEnabled) return status;
  const copy: Record<string, unknown> = { ...status };
  delete copy.aura_form;
  return copy as T;
}

export async function earningFor(childId: string, settings: FamilySettings, today = berlinToday()) {
  const [ledger, holidays] = await Promise.all([loadLedgerWindow(childId, today), loadHolidays(settings.school_state, today, childId)]);
  return computeEarning({ today, settings, ledger, holidays });
}
