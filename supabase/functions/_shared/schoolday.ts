// Schuldaten für den Heute-Screen (SPEC 5.1): Fächer des maßgeblichen Schultags und anstehende Arbeiten.
// Nach 15 Uhr gilt der heutige Tag, davor der letzte Schultag (der jüngste Tag vor heute mit Stunden).
import { db } from "./db.ts";
import { addDays } from "./dates.ts";
import { subjectKey } from "./memory.ts";

export interface SchoolDayLesson {
  period: number;
  subject: string;
  subject_short: string | null;
  cancelled: boolean;
  topic: string | null;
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
    const { data } = await db().from("lessons").select("period, subject, subject_short, cancelled, topic:note")
      .eq("child_id", childId).eq("active", true).eq("date", day).order("period");
    lessons = (data ?? []) as SchoolDayLesson[];
  }
  return { connected, sync_ok: link?.status === "ok", lesson_day: day, lessons, exams: exams ?? [] };
}

/** Reine Funktion: Stundenberichte eines Fachs zu Zeilen „Do, 26.11.: …“, je Tag einmal, neueste zuletzt. */
export function topicLines(rows: { date: string; note: string | null }[], max: number): string[] {
  const byDay = new Map<string, string[]>();
  for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    const t = r.note?.trim();
    if (!t) continue;
    const list = byDay.get(r.date) ?? [];
    if (!list.includes(t)) list.push(t);
    byDay.set(r.date, list);
  }
  return [...byDay].slice(-max).map(([date, list]) => `${date}: ${list.join(" / ")}`);
}

/**
 * Was laut Klassenbuch (Stundenberichte) in einem Fach zuletzt im Unterricht dran war.
 * Optional: ohne Schulanbindung oder bei Fehlern leer.
 */
export async function loadLessonTopics(childId: string, subject: string, today: string, days: number, max: number): Promise<string[]> {
  // Fach unscharf vergleichen („Mathe“ = „Mathematik“ = „MA“), wie beim Gedächtnis
  const key = subjectKey(subject);
  const { data, error } = await db().from("lessons").select("date, note, subject, subject_short").eq("child_id", childId).eq("active", true)
    .eq("cancelled", false).not("note", "is", null)
    .gte("date", addDays(today, -days)).lte("date", today).order("date");
  if (error) return [];
  return topicLines((data ?? []).filter((r) => subjectKey(r.subject) === key || (r.subject_short && subjectKey(r.subject_short) === key)), max);
}

/** Kontext für die KI: Klassenbuch-Themen des Fachs. Alltag: letzte 10 Tage (max. 3 Tage),
 *  Prüfungsmodus: letzte 6 Wochen (max. 15 Tage). Leerer String, wenn nichts da ist. */
export async function classbookContext(childId: string, subject: string, today: string, examPrep: boolean): Promise<string> {
  const lines = await loadLessonTopics(childId, subject, today, examPrep ? 42 : 10, examPrep ? 15 : 3).catch(() => []);
  if (!lines.length) return "";
  const head = examPrep
    ? "Was laut Klassenbuch in den letzten Wochen in diesem Fach im Unterricht dran war (von der Lehrkraft eingetragen, Datum: Inhalt):"
    : "Was laut Klassenbuch zuletzt in diesem Fach im Unterricht dran war (von der Lehrkraft eingetragen, Datum: Inhalt):";
  return `${head}\n${lines.map((l) => `– ${l}`).join("\n")}`;
}
