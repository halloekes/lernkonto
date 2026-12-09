// Aura von Hand nachtragen (Elternbereich, docs/DECISIONS.md 113). Nur Eltern, die das Kind verwalten.
// Optional zählt der Tag als Lerntag („anders gelernt“, Art 'parent_added'); dann ggf. Wochenziel-Aura wie bei
// einem Eintrag des Kindes. Zurücknehmen: SQL revoke_manual_aura (Gegenbuchung, direkt vom Client mit Rechteprüfung).
import { db, loadChildSettings, loadSettings, managesChild, requireParent } from "../../_shared/db.ts";
import { HttpError, json, uuid } from "../../_shared/http.ts";
import { loadLearnedDays } from "../../_shared/account.ts";
import { berlinToday, weekStart } from "../../_shared/dates.ts";
import { learnedThisWeek } from "../../_shared/stars.ts";
import { parseManual } from "../../_shared/manual_aura.ts";
import { MANUAL_DATE_FUTURE, MANUAL_NOT_MANAGED, MANUAL_STARS_OFF } from "../../_shared/wording.ts";

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireParent(req);
  const childId = uuid(body, "child_id");
  const { data: child } = await db().from("profiles").select("id, family_id, role").eq("id", childId).maybeSingle();
  if (!child || child.role !== "child" || child.family_id !== caller.profile.family_id || !(await managesChild(caller.userId, childId))) {
    throw new HttpError(403, MANUAL_NOT_MANAGED);
  }
  const today = berlinToday();
  const input = parseManual(body, today);
  if ("error" in input) throw new HttpError(400, input.error);

  const [settings, opts, learned] = await Promise.all([
    loadSettings(caller.profile.family_id),
    loadChildSettings(childId),
    loadLearnedDays(childId, today),
  ]);
  if (!opts.stars_enabled) throw new HttpError(409, MANUAL_STARS_OFF);

  // Wochenziel nur, wenn der Tag durch diesen Nachtrag neu als Lerntag zählt
  const newDay = input.learn && !learned.includes(input.date);
  const week = newDay ? learnedThisWeek(input.date, [...learned, input.date]) : 0;
  const weekStars = newDay && week >= settings.week_goal_days ? settings.stars_week_goal : 0;

  const { data, error } = await db().rpc("book_manual_aura", {
    p_child: childId, p_by: caller.userId, p_date: input.date, p_stars: input.stars, p_reason: input.reason,
    p_learn: input.learn, p_week_start: weekStart(input.date), p_week: weekStars,
  });
  if (error) {
    if (error.code === "P0004") throw new HttpError(400, MANUAL_DATE_FUTURE);
    throw new HttpError(500, "Der Nachtrag konnte nicht gespeichert werden.", error.message);
  }
  return json({ ok: true, ...(data as { id: string; learn: "no" | "added" | "already"; week_goal?: number }) });
}
