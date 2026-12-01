// beste.schule (SPEC 6.1): Client und Parser. Entwickelt gegen echte, anonymisierte Antworten in
// fixtures/beste-schule/ (scripts/discover-beste-schule.ts). Nur lesende Routen; Noten und Fehlzeiten
// werden nie abgerufen.
//
// Datenquellen:
//  - GET /students                       → Kinder im Konto (id, Vorname, Klasse über meta_groups)
//  - GET /journal/days?filter[student]=… → je Tag die Stunden des Kindes mit status hold|initial|canceled
//                                          und Notizen (KLA/KLA2/LK/LEI = Arbeit/Test, HAU = Hausaufgabe,
//                                          STU = Stundenbericht → Thema der Stunde)
//  - GET /time-tables/current            → no_school_dates (Ferien, Feiertage, schulfreie Tage)

export const BESTE_SCHULE_BASE = "https://beste.schule/api";

const EXAM_CODES = new Set(["KLA", "KLA2", "LK", "LEI"]);
const HOMEWORK_CODES = new Set(["HAU"]);
/** Stundenbericht: was die Lehrkraft im Klassenbuch als Inhalt der Stunde einträgt → Thema der Stunde. */
const LESSON_REPORT_CODE = "STU";
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface BsStudent {
  id: string;
  forename: string;
  class_label: string | null;
}

export interface ParsedLesson {
  date: string;
  period: number;
  subject: string;
  subject_short: string | null;
  cancelled: boolean;
  /** Inhalt der Stunde aus dem Stundenbericht (STU), höchstens 300 Zeichen. */
  topic: string | null;
}

export interface ParsedEvent {
  kind: "exam" | "homework";
  date: string;
  subject: string;
  subject_short: string | null;
  title: string | null;
  external_id: string;
}

export interface ParsedDays {
  lessons: ParsedLesson[];
  events: ParsedEvent[];
  no_school: string[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Fehler mit Text, der ohne Token/Personendaten in `school_links.last_error` und in Logs darf. */
export class BesteSchuleError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function parseStudents(body: unknown): BsStudent[] {
  return arr(obj(body)?.data).flatMap((s) => {
    const o = obj(s);
    if (!o || o.id === undefined || o.id === null) return [];
    const cls = arr(o.meta_groups).map(obj).find((g) => g && g.meta === 1) ?? arr(o.groups).map(obj).find((g) => g && g.meta === 1);
    return [{
      id: String(o.id),
      forename: str(o.nickname) ?? str(o.forename) ?? "Kind",
      class_label: str(cls?.local_id) ?? str(cls?.name),
    }];
  });
}

function subjectOf(lesson: Obj): { subject: string; subject_short: string | null } | null {
  const s = obj(lesson.subject);
  const name = str(s?.name) ?? str(s?.local_id);
  if (!name) return null;
  return { subject: name, subject_short: str(s?.local_id) };
}

export function parseJournalDays(body: unknown): ParsedDays {
  const lessons = new Map<string, ParsedLesson>();
  const events = new Map<string, ParsedEvent>();
  const noSchool = new Set<string>();

  for (const d of arr(obj(body)?.data)) {
    const day = obj(d);
    const date = str(day?.date);
    if (!day || !date || !ISO_DATE.test(date)) continue;
    if (day.no_school === true) noSchool.add(date);

    for (const l of arr(day.lessons)) {
      const lesson = obj(l);
      const period = Number(lesson?.nr);
      if (!lesson || !Number.isInteger(period)) continue;
      const subj = subjectOf(lesson);
      if (!subj) continue;
      const cancelled = lesson.status === "canceled" || lesson.status === "cancelled";
      const report = arr(lesson.notes).map(obj).find((n) => str(obj(n?.type)?.local_id) === LESSON_REPORT_CODE);
      const reportText = report ? str(report.description) : null;
      const topic = reportText ? reportText.replace(/\s+/g, " ").slice(0, 300) : null;
      const key = `${date}#${period}`;
      const prev = lessons.get(key);
      // Zwei Einträge in derselben Stunde: der stattfindende gewinnt vor dem ausgefallenen
      if (!prev || (prev.cancelled && !cancelled)) lessons.set(key, { date, period, ...subj, cancelled, topic });

      for (const n of arr(lesson.notes)) {
        const note = obj(n);
        const code = str(obj(note?.type)?.local_id);
        if (!note || !code) continue;
        const kind = EXAM_CODES.has(code) ? "exam" : HOMEWORK_CODES.has(code) ? "homework" : null;
        if (!kind) continue;
        // Doppelstunden tragen denselben Eintrag zweimal → einmal pro Tag, Fach und Art
        const external_id = `${date}:${subj.subject_short ?? subj.subject}:${code}`;
        if (events.has(external_id)) continue;
        const title = str(note.description) ?? str(obj(note.type)?.name);
        events.set(external_id, {
          kind,
          date,
          subject: subj.subject,
          subject_short: subj.subject_short,
          title: title ? title.slice(0, 300) : null,
          external_id,
        });
      }
    }
  }
  const byDate = <T extends { date: string }>(a: T, b: T) => a.date.localeCompare(b.date);
  return {
    lessons: [...lessons.values()].sort((a, b) => byDate(a, b) || a.period - b.period),
    events: [...events.values()].sort(byDate),
    no_school: [...noSchool].sort(),
  };
}

export function parseNoSchoolDates(body: unknown): string[] {
  return arr(obj(obj(body)?.data)?.no_school_dates).filter((d): d is string => typeof d === "string" && ISO_DATE.test(d)).sort();
}

// ---------------------------------------------------------------- HTTP

type Fetcher = (path: string) => Promise<unknown>;

/** Client mit fester Route-Liste. `fetcher` ist für Tests austauschbar. */
export function besteSchuleClient(token: string, base = BESTE_SCHULE_BASE, fetchImpl: typeof fetch = fetch) {
  const get: Fetcher = async (path) => {
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, {
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) {
      throw new BesteSchuleError(0, `beste.schule nicht erreichbar (${e instanceof Error ? e.name : "Fehler"})`);
    }
    if (res.status === 401 || res.status === 403) {
      await res.body?.cancel();
      throw new BesteSchuleError(res.status, "Der beste.schule-Zugang wurde abgelehnt (Token abgelaufen oder ungültig).");
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new BesteSchuleError(res.status, `beste.schule antwortet mit Fehler ${res.status}.`);
    }
    try {
      return await res.json();
    } catch {
      throw new BesteSchuleError(res.status, "beste.schule hat keine lesbare Antwort geliefert.");
    }
  };

  /** Alle Seiten einer paginierten Route (höchstens 10 Seiten). */
  async function getAll(path: string): Promise<{ data: unknown[] }> {
    const data: unknown[] = [];
    for (let page = 1; page <= 10; page++) {
      const body = obj(await get(`${path}${path.includes("?") ? "&" : "?"}page=${page}`));
      data.push(...arr(body?.data));
      const last = Number(obj(body?.meta)?.last_page ?? 1);
      if (!Number.isFinite(last) || page >= last) break;
    }
    return { data };
  }

  return {
    students: async () => parseStudents(await get("/students?include=metaGroups")),
    days: async (studentId: string, from: string, to: string) =>
      parseJournalDays(
        await getAll(
          `/journal/days?filter[student]=${encodeURIComponent(studentId)}&filter[range]=${from},${to}&include=lessons,notes.type&append=no_school&sort=date&per_page=100`,
        ),
      ),
    noSchoolDates: async (studentId: string) =>
      // genau so abgerufen wie im Fixture (mit lessons.times), damit nichts geraten ist
      parseNoSchoolDates(await get(`/time-tables/current?filter[student]=${encodeURIComponent(studentId)}&include=lessons.times`)),
  };
}
