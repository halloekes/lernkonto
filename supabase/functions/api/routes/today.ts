// Status für den Heute-Screen (Kind) bzw. die Elternübersicht: Kontostand, Serie, heute geschafft.
// Serie wird mit derselben getesteten Logik berechnet wie die Gutschrift.
import { db, getCaller, loadSettings } from "../../_shared/db.ts";
import { HttpError, json } from "../../_shared/http.ts";
import { accountStatus } from "../../_shared/account.ts";
import { addDays, berlinHour, berlinToday } from "../../_shared/dates.ts";
import { schoolDay } from "../../_shared/schoolday.ts";
import { childProgress } from "../../_shared/progress.ts";

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await getCaller(req);
  const settings = await loadSettings(caller.profile.family_id);

  if (caller.profile.role === "child") {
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
    return json({
      ...status,
      display_name: caller.profile.display_name,
      nickname: caller.profile.nickname,
      progress: await childProgress(caller.userId, settings, status.today, status.streak, status.done_today).catch((e) => {
        console.error("today/progress:", e instanceof Error ? e.message : String(e));
        return null;
      }),
      after_15: hour >= 15,
      open_session: open ?? null,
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
  const children = await Promise.all((kids ?? []).map(async (k) => {
    const { data: exams } = await db().from("school_events").select("id, subject, date, title").eq("child_id", k.id)
      .eq("kind", "exam").eq("active", true).gte("date", today).lte("date", addDays(today, 21)).order("date");
    return { ...k, ...(await accountStatus(k.id, settings)), exams: exams ?? [] };
  }));
  void body;
  return json({ children });
}
