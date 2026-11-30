// Status für den Heute-Screen (Kind) bzw. die Elternübersicht: Kontostand, Serie, heute geschafft.
// Serie wird mit derselben getesteten Logik berechnet wie die Gutschrift.
import { db, getCaller, loadSettings } from "../../_shared/db.ts";
import { HttpError, json } from "../../_shared/http.ts";
import { accountStatus } from "../../_shared/account.ts";
import { berlinHour } from "../../_shared/dates.ts";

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
    return json({
      ...status,
      display_name: caller.profile.display_name,
      after_15: berlinHour() >= 15,
      open_session: open ?? null,
      photo_required_subjects: settings.photo_required_subjects,
    });
  }

  // Eltern: Status für alle Kinder der Familie
  const { data: kids, error } = await db()
    .from("profiles")
    .select("id, display_name, grade, login_email, active")
    .eq("family_id", caller.profile.family_id)
    .eq("role", "child")
    .order("created_at");
  if (error) throw new HttpError(500, "Die Kinder konnten nicht geladen werden.", error.message);
  const children = await Promise.all((kids ?? []).map(async (k) => ({ ...k, ...(await accountStatus(k.id, settings)) })));
  void body;
  return json({ children });
}
