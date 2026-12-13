// Supabase-Zugriff mit service_role (nur serverseitig) und Ermittlung des Aufrufers.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { HttpError } from "./http.ts";

let admin: SupabaseClient | null = null;

export function db(): SupabaseClient {
  if (!admin) {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) throw new HttpError(500, "Der Server ist nicht richtig eingerichtet.", "missing supabase env");
    admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return admin;
}

export interface Profile {
  id: string;
  family_id: string;
  role: "parent" | "child";
  display_name: string;
  nickname: string | null;
  grade: number | null;
  active: boolean;
  is_owner: boolean;
  theme?: string;
  avatar?: string | null;
}

export interface FamilySettings {
  family_id: string;
  exam_lead_days: number;
  photo_required_subjects: string[];
  daily_ai_call_limit: number;
  school_state: string;
  stars_per_unit: number;
  /** Aura für „anders gelernt“; null = wie stars_per_unit */
  stars_other: number | null;
  stars_exam_bonus: number;
  stars_week_goal: number;
  stars_blitz_per_correct: number;
  /** Aura für einen abgeschlossenen Extra-Schwung (Standard 10) */
  stars_extra_round: number;
  /** Aufgaben pro Einheit (3–10) */
  tasks_per_unit: number;
  /** Wochenziel: so viele Lerntage Mo–So */
  week_goal_days: number;
  team_goal_enabled: boolean;
  team_goal_units: number;
  team_goal_reward: string | null;
  /** Preise für die KI-Verbrauchsschätzung (siehe _shared/ai_cost.ts) */
  ai_price_table: unknown;
  /** numeric aus Postgres, kommt als Zahl oder Zeichenkette */
  monthly_ai_budget_usd: number | string;
}

/** Optionen pro Kind (SPEC-belohnungen 2). Fehlt die Zeile, ist alles aus.
 *  Die Spalte money_enabled (und die Geld-Spalten in family_settings) bleiben in der Datenbank, werden seit
 *  dem 5.12.2026 aber nicht mehr gelesen: Taschengeld läuft als Wunsch über die Wunschliste. */
export interface ChildSettings {
  stars_enabled: boolean;
}

export async function loadChildSettings(childId: string): Promise<ChildSettings> {
  const { data, error } = await db().from("child_settings").select("stars_enabled").eq("child_id", childId).maybeSingle();
  if (error) throw new HttpError(500, "Die Optionen des Kindes fehlen.", error.message);
  return { stars_enabled: data?.stars_enabled === true };
}

/** Darf dieses Elternteil das Kind verwalten (Optionen, Passwort, Auszahlen …)? SPEC-belohnungen 1. */
export async function managesChild(parentId: string, childId: string): Promise<boolean> {
  const { data, error } = await db().from("child_managers").select("active").eq("child_id", childId).eq("parent_id", parentId).maybeSingle();
  if (error) throw new HttpError(500, "Die Rechte konnten nicht geprüft werden.", error.message);
  return data?.active === true;
}

export interface Caller {
  userId: string;
  profile: Profile;
}

/** Prüft das Bearer-Token und lädt das Profil. */
export async function getCaller(req: Request): Promise<Caller> {
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) throw new HttpError(401, "Bitte melde dich an.");
  const { data, error } = await db().auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "Bitte melde dich neu an.");
  const { data: profile, error: pErr } = await db()
    .from("profiles")
    .select("id, family_id, role, display_name, nickname, grade, active, is_owner, theme, avatar")
    .eq("id", data.user.id)
    .maybeSingle();
  if (pErr) throw new HttpError(500, "Dein Profil konnte nicht geladen werden.", pErr.message);
  if (!profile || !profile.active) throw new HttpError(403, "Für dieses Konto gibt es kein aktives Profil.");
  return { userId: data.user.id, profile: profile as Profile };
}

export async function requireChild(req: Request): Promise<Caller> {
  const c = await getCaller(req);
  if (c.profile.role !== "child") throw new HttpError(403, "Das geht nur mit einem Kinderkonto.");
  return c;
}

export async function requireParent(req: Request): Promise<Caller> {
  const c = await getCaller(req);
  if (c.profile.role !== "parent") throw new HttpError(403, "Das geht nur mit einem Elternkonto.");
  return c;
}

export async function loadSettings(familyId: string): Promise<FamilySettings> {
  const { data, error } = await db().from("family_settings").select("*").eq("family_id", familyId).single();
  if (error || !data) throw new HttpError(500, "Die Einstellungen fehlen.", error?.message);
  return data as FamilySettings;
}

export interface SessionRow {
  id: string;
  child_id: string;
  date: string;
  subject: string;
  mode: "daily" | "exam_prep";
  notes: string | null;
  struggle: string;
  topics: string | null;
  status: "started" | "tasks_done" | "completed" | "abandoned";
  flagged: boolean;
  follow_ups: number;
  hints_used: number;
  first_correct: number | null;
  task_count: number | null;
  reflection: string | null;
  reflection_attempts: number;
  extra_rounds: number;
  extra_declined: boolean;
}

/** Lädt eine Einheit und stellt sicher, dass sie dem aufrufenden Kind gehört. */
export async function loadOwnSession(caller: Caller, sessionId: string): Promise<SessionRow> {
  const { data, error } = await db().from("sessions").select("*").eq("id", sessionId).maybeSingle();
  if (error) throw new HttpError(500, "Die Einheit konnte nicht geladen werden.", error.message);
  if (!data || data.child_id !== caller.userId) throw new HttpError(404, "Diese Einheit gibt es nicht.");
  return data as SessionRow;
}

export function requireStatus(s: SessionRow, ...allowed: SessionRow["status"][]) {
  if (!allowed.includes(s.status)) {
    if (s.status === "abandoned") throw new HttpError(409, "Diese Einheit ist schon beendet. Starte einfach eine neue.");
    if (s.status === "completed") throw new HttpError(409, "Diese Einheit ist schon abgeschlossen.");
    throw new HttpError(409, "Dieser Schritt passt gerade nicht zur Einheit.", `status ${s.status}`);
  }
}

/** Anzeichen von Belastung: Einheit markieren und – beim ersten Mal – die Eltern per E-Mail benachrichtigen. */
export async function setFlagged(sessionId: string) {
  const { data } = await db().from("sessions").update({ flagged: true }).eq("id", sessionId).eq("flagged", false).select("id");
  if (data?.length) {
    const { notifyParents } = await import("./notify.ts");
    await notifyParents({ kind: "sorge", sessionId, dedupeKey: `sorge:${sessionId}` });
  }
}

export function subjectNeedsPhoto(settings: FamilySettings, subject: string): boolean {
  const s = subject.trim().toLowerCase();
  return settings.photo_required_subjects.some((x) => x.trim().toLowerCase() === s);
}
