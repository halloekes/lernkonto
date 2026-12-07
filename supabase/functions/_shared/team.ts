// Teamziel (SPEC-belohnungen 6): abgeschlossene Einheiten aller aktiven Kinder Mo–So, höchstens eine pro
// Kind und Tag. Keine Aufschlüsselung, wer wie viel beigetragen hat.
import { db, type FamilySettings } from "./db.ts";
import { addDays, weekStart } from "./dates.ts";
import { HttpError } from "./http.ts";

export function teamUnits(rows: { child_id: string; date: string }[], today: string): number {
  const monday = weekStart(today);
  const sunday = addDays(monday, 6);
  return new Set(rows.filter((r) => r.date >= monday && r.date <= sunday).map((r) => `${r.child_id}|${r.date}`)).size;
}

/** Hat genau dieser Abschluss das Ziel erreicht? */
export function reachedNow(before: number, after: number, goal: number): boolean {
  return before < goal && after >= goal;
}

export interface TeamStatus { units: number; of: number; reward: string | null; reached: boolean; /** ungedeckelt, nur intern */ count: number }

export async function teamStatus(familyId: string, settings: FamilySettings, today: string): Promise<TeamStatus | null> {
  if (!settings.team_goal_enabled) return null;
  const { data: kids, error } = await db().from("profiles").select("id").eq("family_id", familyId).eq("role", "child").eq("active", true);
  if (error) throw new HttpError(500, "Das Teamziel konnte nicht geladen werden.", error.message);
  const ids = (kids ?? []).map((k) => k.id as string);
  if (!ids.length) return { units: 0, of: settings.team_goal_units, reward: settings.team_goal_reward, reached: false, count: 0 };
  const from = weekStart(today), to = addDays(weekStart(today), 6);
  // Lerntage: abgeschlossene Einheiten und gültige „anders gelernt“-Einträge (docs/DECISIONS.md 104)
  const [{ data: rows, error: e2 }, other] = await Promise.all([
    db().from("sessions").select("child_id, date").in("child_id", ids).eq("status", "completed").gte("date", from).lte("date", to),
    db().from("other_learning").select("child_id, date").in("child_id", ids).eq("status", "active").gte("date", from).lte("date", to),
  ]);
  if (e2 || other.error) throw new HttpError(500, "Das Teamziel konnte nicht geladen werden.", (e2 ?? other.error)?.message);
  const units = teamUnits([...(rows ?? []), ...(other.data ?? [])] as { child_id: string; date: string }[], today);
  return { units: Math.min(units, settings.team_goal_units), of: settings.team_goal_units, reward: settings.team_goal_reward, reached: units >= settings.team_goal_units, count: units };
}

export function withoutCount(t: TeamStatus | null) {
  if (!t) return null;
  const { count: _count, ...rest } = t;
  return rest;
}
