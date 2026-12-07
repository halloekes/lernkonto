// „Ich hab heute anders gelernt“ (docs/DECISIONS.md 104 ff.): Nachhilfe, mit Eltern, für eine Arbeit, Sonstiges.
// Der Tag zählt als Lerntag wie eine abgeschlossene Einheit. Aura wie für eine Einheit (Betrag einstellbar),
// nur mit Aura Farming. Höchstens ein Eintrag pro Tag; nur heute oder gestern. Keine KI-Prüfung des Satzes.
import { db, loadChildSettings, loadSettings, requireChild } from "../../_shared/db.ts";
import { HttpError, json, str } from "../../_shared/http.ts";
import { accountStatus, loadLearnedDays, withoutAuraForm } from "../../_shared/account.ts";
import { berlinToday, weekStart } from "../../_shared/dates.ts";
import { learnedThisWeek, starStatus } from "../../_shared/stars.ts";
import { reachedNow, teamStatus } from "../../_shared/team.ts";
import { childProgress } from "../../_shared/progress.ts";
import { isOtherKind, noteOk, otherDate, starsForOther } from "../../_shared/other_learning.ts";
import { OTHER_DAY_TAKEN, OTHER_NOTE_SHORT, OTHER_SAVED } from "../../_shared/wording.ts";

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const today = berlinToday();
  const date = otherDate(body.day, today);
  if (!date) throw new HttpError(400, "Nur für heute oder gestern möglich.");
  if (!isOtherKind(body.kind)) throw new HttpError(400, "Bitte wähle aus, wie du gelernt hast.");
  const note = str(body, "note", { max: 300 });
  if (!noteOk(note)) return json({ ok: false, kommentar: OTHER_NOTE_SHORT });

  const [settings, opts, learned] = await Promise.all([
    loadSettings(caller.profile.family_id),
    loadChildSettings(caller.userId),
    loadLearnedDays(caller.userId, today),
  ]);
  if (learned.includes(date)) return json({ ok: false, kommentar: OTHER_DAY_TAKEN });

  const stars = opts.stars_enabled ? starsForOther(settings) : 0;
  const week = learnedThisWeek(date, [...learned, date]);
  const weekStars = opts.stars_enabled && week >= settings.week_goal_days ? settings.stars_week_goal : 0;
  const teamBefore = await teamStatus(caller.profile.family_id, settings, today).catch(() => null);

  const { data, error } = await db().rpc("book_other_learning", {
    p_child: caller.userId, p_date: date, p_kind: body.kind, p_note: note,
    p_stars: stars, p_week_start: weekStart(date), p_week: weekStars,
  });
  if (error) {
    // schon ein Eintrag an dem Tag bzw. Tag schon durch eine Einheit gezählt (gleichzeitige Anfrage)
    if (error.code === "P0002" || error.code === "P0003") return json({ ok: false, kommentar: OTHER_DAY_TAKEN });
    throw new HttpError(500, "Der Eintrag konnte nicht gespeichert werden.", error.message);
  }
  const { id, ...credited } = (data ?? {}) as { id: string; other?: number; week_goal?: number };

  const status = await accountStatus(caller.userId, settings);
  const team = await teamStatus(caller.profile.family_id, settings, today).catch(() => null);
  return json({
    ok: true,
    id,
    date,
    kommentar: OTHER_SAVED,
    progress: await childProgress(caller.userId, settings, { ...status, stars_enabled: opts.stars_enabled }).catch(() => null),
    ...(team
      ? (() => {
        const { count, ...shown } = team;
        return { team: { ...shown, reached_now: date >= weekStart(today) && reachedNow(teamBefore?.count ?? count, count, team.of) } };
      })()
      : {}),
    ...withoutAuraForm(status, opts.stars_enabled),
    ...(opts.stars_enabled ? { stars: { ...(await starStatus(caller.userId)), credited } } : {}),
  });
}
