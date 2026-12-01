// Lerneinheit starten oder abbrechen (Kinder schreiben nie direkt in die Datenbank).
import { db, loadOwnSession, requireChild } from "../../_shared/db.ts";
import { HttpError, json, str, uuid } from "../../_shared/http.ts";
import { berlinToday } from "../../_shared/dates.ts";

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const action = str(body, "action");

  if (action === "start") {
    const subject = str(body, "subject", { min: 1, max: 60 });
    const struggle = str(body, "struggle", { min: 3, max: 1000 });
    const notes = str(body, "notes", { max: 1000, optional: true });
    const mode = body.mode === "exam_prep" ? "exam_prep" : "daily";
    const topics = mode === "exam_prep" ? str(body, "topics", { max: 1000, optional: true }) : "";
    const today = berlinToday();
    // „Dafür üben“ von der Klassenarbeits-Karte: Termin muss zum Kind gehören
    let examEventId: string | null = null;
    if (mode === "exam_prep" && body.exam_event_id) {
      const id = uuid(body, "exam_event_id");
      const { data: ev } = await db().from("school_events").select("id, child_id").eq("id", id).maybeSingle();
      if (!ev || ev.child_id !== caller.userId) throw new HttpError(404, "Diese Klassenarbeit gibt es nicht.");
      examEventId = id;
    }

    // offene Einheiten früherer Tage beenden (Daten bleiben erhalten)
    await db()
      .from("sessions")
      .update({ status: "abandoned" })
      .eq("child_id", caller.userId)
      .in("status", ["started", "tasks_done"])
      .lt("date", today);

    const { data, error } = await db()
      .from("sessions")
      .insert({
        child_id: caller.userId,
        date: today,
        subject,
        struggle,
        notes: notes || null,
        mode,
        topics: topics || null,
        exam_event_id: examEventId,
      })
      .select("id, date, subject, mode, status")
      .single();
    if (error) throw new HttpError(500, "Die Einheit konnte nicht angelegt werden.", error.message);
    return json({ session: data });
  }

  if (action === "abandon") {
    const s = await loadOwnSession(caller, uuid(body, "session_id"));
    if (s.status === "started" || s.status === "tasks_done") {
      await db().from("sessions").update({ status: "abandoned" }).eq("id", s.id);
    }
    return json({ ok: true });
  }

  throw new HttpError(400, "Unbekannte Aktion.");
}
