// Schuldaten für den Heute-Screen (SPEC 5.1): Fächer des maßgeblichen Schultags und anstehende Arbeiten.
// Nach 15 Uhr gilt der heutige Tag, davor der letzte Schultag (der jüngste Tag vor heute mit Stunden).
import { db } from "./db.ts";
import { addDays } from "./dates.ts";

export interface SchoolDayLesson {
  period: number;
  subject: string;
  subject_short: string | null;
  cancelled: boolean;
}

/** Reine Funktion: welcher Tag zählt? `datesWithLessons` absteigend oder beliebig sortiert. */
export function pickLessonDay(today: string, hour: number, datesWithLessons: string[]): string | null {
  const target = hour >= 15 ? today : addDays(today, -1);
  const candidates = datesWithLessons.filter((d) => d <= target && d >= addDays(target, -14)).sort();
  return candidates.at(-1) ?? null;
}

export async function schoolDay(childId: string, today: string, hour: number, examLeadDays: number) {
  const { data: link } = await db().from("school_links").select("status, last_sync_at").eq("child_id", childId).eq("provider", "beste_schule").maybeSingle();
  const connected = !!link && link.status !== "disabled";
  if (!connected) return { connected: false, lesson_day: null, lessons: [] as SchoolDayLesson[], exams: [] };

  const target = hour >= 15 ? today : addDays(today, -1);
  const [{ data: recent }, { data: exams }] = await Promise.all([
    db().from("lessons").select("date").eq("child_id", childId).eq("active", true)
      .gte("date", addDays(target, -14)).lte("date", target).order("date", { ascending: false }).limit(1),
    db().from("school_events").select("id, subject, subject_short, date, title").eq("child_id", childId).eq("kind", "exam").eq("active", true)
      .gte("date", today).lte("date", addDays(today, examLeadDays)).order("date"),
  ]);
  const day = pickLessonDay(today, hour, (recent ?? []).map((r) => r.date));
  let lessons: SchoolDayLesson[] = [];
  if (day) {
    const { data } = await db().from("lessons").select("period, subject, subject_short, cancelled")
      .eq("child_id", childId).eq("active", true).eq("date", day).order("period");
    lessons = (data ?? []) as SchoolDayLesson[];
  }
  return { connected, sync_ok: link?.status === "ok", lesson_day: day, lessons, exams: exams ?? [] };
}
