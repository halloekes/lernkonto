// Kontostand, Serie und Verdienst-Berechnung für ein Kind (liest mit service_role).
import { db, type FamilySettings } from "./db.ts";
import { HttpError } from "./http.ts";
import { addDays, berlinToday } from "./dates.ts";
import { computeEarning, currentStreak, type LedgerEntry } from "./earnings.ts";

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

export async function accountStatus(childId: string, settings: FamilySettings) {
  const today = berlinToday();
  const [ledger, holidays, bal] = await Promise.all([
    loadLedgerWindow(childId, today),
    loadHolidays(settings.school_state, today, childId),
    balanceOf(childId),
  ]);
  return {
    today,
    balance_cents: bal.balance,
    paid_out_cents: bal.paidOut,
    streak: currentStreak(today, ledger, holidays),
    done_today: ledger.some((e) => e.kind === "day" && e.date === today),
  };
}

export async function earningFor(childId: string, settings: FamilySettings, today = berlinToday()) {
  const [ledger, holidays] = await Promise.all([loadLedgerWindow(childId, today), loadHolidays(settings.school_state, today, childId)]);
  return computeEarning({ today, settings, ledger, holidays });
}
