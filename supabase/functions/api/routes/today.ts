// Status für den Heute-Screen (Kind) bzw. die Elternübersicht: Aura, Aura-Form, Serie, heute geschafft.
// Serie wird mit derselben getesteten Logik berechnet wie die Gutschrift.
import { db, getCaller, loadChildSettings, loadSettings } from "../../_shared/db.ts";
import { HttpError, json } from "../../_shared/http.ts";
import { accountStatus, loadLearnedDays, withoutAuraForm } from "../../_shared/account.ts";
import { addDays, berlinHour, berlinToday } from "../../_shared/dates.ts";
import { schoolDay } from "../../_shared/schoolday.ts";
import { childProgress } from "../../_shared/progress.ts";
import { starStatus } from "../../_shared/stars.ts";
import { blitzInfo } from "../../_shared/blitz.ts";
import { teamStatus, withoutCount } from "../../_shared/team.ts";
import { otherOptions } from "../../_shared/other_learning.ts";

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await getCaller(req);
  const settings = await loadSettings(caller.profile.family_id);

  if (caller.profile.role === "child") {
    const opts = await loadChildSettings(caller.userId);
    const status = await accountStatus(caller.userId, settings);
    const { data: open } = await db()
      .from("sessions")
      .select("id, subject, status, mode, created_at")
      .eq("child_id", caller.userId)
      .eq("date", status.today)
      .in("status", ["started", "tasks_done"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const hour = berlinHour();
    // Schuldaten sind optional: bei jedem Fehler bleibt die freie Fachwahl (SPEC 6)
    const school = await schoolDay(caller.userId, status.today, hour, settings.exam_lead_days)
      .catch((e) => {
        console.error("today/schoolDay:", e instanceof Error ? e.message : String(e));
        return { connected: false, lesson_day: null, lessons: [], exams: [] };
      });
    // Reaktionen der Eltern, die das Kind noch nicht gesehen hat (SPEC-belohnungen 4)
    const { data: fresh } = await db().from("reactions")
      .select("id, emoji, message, updated_at, sessions(subject), parent:profiles!reactions_parent_id_fkey(display_name)")
      .eq("child_id", caller.userId).is("seen_at", null).order("updated_at", { ascending: false }).limit(5);
    const reactions_new = (fresh ?? []).map((r) => ({
      id: r.id as string,
      emoji: r.emoji as string,
      message: r.message as string | null,
      subject: (r.sessions as unknown as { subject: string } | null)?.subject ?? "",
      parent_name: (r.parent as unknown as { display_name: string } | null)?.display_name ?? "",
    }));
    return json({
      ...withoutAuraForm(status, opts.stars_enabled),
      reactions_new,
      blitz: await blitzInfo(caller.userId, status.today).catch(() => null),
      team: await teamStatus(caller.profile.family_id, settings, status.today).then(withoutCount).catch(() => null),
      look: { theme: caller.profile.theme ?? "karo", avatar: caller.profile.avatar ?? null },
      ...(opts.stars_enabled ? { stars: await starStatus(caller.userId) } : {}),
      display_name: caller.profile.display_name,
      nickname: caller.profile.nickname,
      progress: await childProgress(caller.userId, settings, { ...status, stars_enabled: opts.stars_enabled }).catch((e) => {
        console.error("today/progress:", e instanceof Error ? e.message : String(e));
        return null;
      }),
      after_15: hour >= 15,
      open_session: open ?? null,
      // „Anders gelernt“: für welche Tage noch möglich, und was heute/gestern eingetragen ist
      ...(await otherInfo(caller.userId, status.today)),
      // von Eltern nachgetragene Aura, die das Kind noch nicht gesehen hat (kleiner Hinweis)
      ...(opts.stars_enabled ? { aura_notes: await auraNotes(caller.userId).catch(() => []) } : {}),
      // freigegebene Wunschvorschläge, deren Hinweis das Kind noch nicht gesehen hat
      ...(opts.stars_enabled ? { wish_news: await wishNews(caller.userId).catch(() => []) } : {}),
      photo_required_subjects: settings.photo_required_subjects,
      school,
    });
  }

  // Eltern: Status für alle Kinder der Familie
  const { data: kids, error } = await db()
    .from("profiles")
    .select("id, display_name, nickname, grade, login_email, active")
    .eq("family_id", caller.profile.family_id)
    .eq("role", "child")
    .order("created_at");
  if (error) throw new HttpError(500, "Die Kinder konnten nicht geladen werden.", error.message);
  const today = berlinToday();
  const { data: managed } = await db().from("child_managers").select("child_id").eq("parent_id", caller.userId).eq("active", true);
  const mine = new Set((managed ?? []).map((m) => m.child_id as string));
  const children = await Promise.all((kids ?? []).map(async (k) => {
    const opts = await loadChildSettings(k.id);
    const { data: exams } = await db().from("school_events").select("id, subject, date, title").eq("child_id", k.id)
      .eq("kind", "exam").eq("active", true).gte("date", today).lte("date", addDays(today, 21)).order("date");
    return {
      ...k,
      // Eltern sehen Aura-Stand, Wochen-Aura und Aura-Form immer, auch wenn Aura Farming fürs Kind aus ist
      // (dann wird nichts Neues gebucht; angezeigt wird ehrlich, was im star_ledger steht).
      ...(await accountStatus(k.id, settings)),
      stars: await starStatus(k.id, today),
      options: opts,
      manages: mine.has(k.id),
      exams: exams ?? [],
    };
  }));
  void body;
  return json({ is_owner: caller.profile.is_owner, team: await teamStatus(caller.profile.family_id, settings, today).then(withoutCount).catch(() => null), children });
}

/** „Anders gelernt“ für den Heute-Screen: welche Tage noch frei sind und die Einträge von heute und gestern. */
async function otherInfo(childId: string, today: string) {
  const [learned, { data }] = await Promise.all([
    loadLearnedDays(childId, today),
    db().from("other_learning").select("id, date, kind, note, status").eq("child_id", childId)
      .gte("date", addDays(today, -1)).lte("date", today).order("date", { ascending: false }),
  ]);
  const rows = data ?? [];
  return {
    other_options: otherOptions(today, learned, rows.map((r) => r.date as string)),
    other_entries: rows.filter((r) => r.status === "active"),
  };
}

/** Nachträge der Eltern (star_ledger 'manual'), die das Kind noch nicht gesehen hat; ohne zurückgenommene. */
async function auraNotes(childId: string) {
  const { data, error } = await db().from("star_ledger")
    .select("id, date, stars, reason, by:profiles!star_ledger_created_by_fkey(display_name)")
    .eq("child_id", childId).eq("kind", "manual").is("seen_at", null).order("created_at", { ascending: false }).limit(5);
  if (error) throw error;
  const rows = data ?? [];
  if (!rows.length) return [];
  const { data: rev } = await db().from("star_ledger").select("revokes").eq("child_id", childId).eq("kind", "manual_revoke")
    .in("revokes", rows.map((r) => r.id as string));
  const gone = new Set((rev ?? []).map((r) => r.revokes as string));
  return rows.filter((r) => !gone.has(r.id as string)).map((r) => ({
    id: r.id as string,
    date: r.date as string,
    stars: r.stars as number,
    reason: r.reason as string,
    by: (r.by as unknown as { display_name: string } | null)?.display_name ?? "",
  }));
}

/** Freigegebene Wunschvorschläge, deren Hinweis das Kind noch nicht gesehen hat (mit dem festgelegten Preis). */
async function wishNews(childId: string) {
  const { data, error } = await db().from("wish_proposals")
    .select("id, wish:wishes!wish_proposals_wish_id_fkey(title, emoji, stars)")
    .eq("child_id", childId).eq("status", "approved").is("seen_at", null).order("decided_at", { ascending: false }).limit(5);
  if (error) throw error;
  return (data ?? []).map((r) => {
    const w = r.wish as unknown as { title: string; emoji: string | null; stars: number } | null;
    return { id: r.id as string, title: w?.title ?? "", emoji: w?.emoji ?? null, stars: w?.stars ?? 0 };
  }).filter((x) => x.title);
}
