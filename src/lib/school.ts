// Schuldaten in der Kinder-Ansicht aufbereiten.

export interface DayLesson {
  subject: string;
  cancelled: boolean;
  topic?: string | null;
}

/** Fächer eines Tages, je Fach einmal (Reihenfolge wie im Stundenplan). Ein Fach gilt als ausgefallen,
 *  wenn alle seine Stunden ausfallen. Themen aus dem Klassenbuch (Doppelstunden) zusammengefasst. */
export function subjectsOfDay(lessons: DayLesson[]): { subject: string; cancelled: boolean; topic: string | null }[] {
  const map = new Map<string, { cancelled: boolean; topics: string[] }>();
  for (const l of lessons) {
    const e = map.get(l.subject) ?? { cancelled: true, topics: [] };
    e.cancelled = e.cancelled && l.cancelled;
    const t = l.topic?.trim();
    if (t && !l.cancelled && !e.topics.includes(t)) e.topics.push(t);
    map.set(l.subject, e);
  }
  return [...map].map(([subject, e]) => ({ subject, cancelled: e.cancelled, topic: e.topics.join(" / ") || null }));
}
