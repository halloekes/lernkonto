// „Hier hängt’s gerade“ im Elternbereich: Hilfe-Verläufe (task_help) der letzten 14 Tage pro Kind,
// zusammengefasst nach Fach und Thema. Reine Funktion, getestet in lib.test.ts.

export const STUCK_DAYS = 14;

export interface HelpRow {
  child_id: string;
  session_id: string;
  date: string;
  subject: string;
  topic: string;
  status: "explaining" | "checking" | "understood" | "parents";
  created_at: string;
}

export interface StuckTopic {
  subject: string;
  topic: string;
  /** wie oft das Kind bei diesem Thema Hilfe gebraucht hat */
  times: number;
  last_date: string;
  /** Ergebnis des jüngsten Verlaufs: verstanden, mit den Eltern anschauen oder noch offen */
  outcome: "understood" | "parents" | "open";
  /** Einheit des jüngsten Verlaufs (für den Link) */
  session_id: string;
}

function key(subject: string, topic: string): string {
  const words = topic.toLowerCase().replace(/[^a-zäöüß0-9 ]+/g, " ").split(/\s+/)
    .filter((w) => w.length >= 3 && !["von", "der", "die", "das", "den", "dem", "des", "mit", "und", "beim", "bei"].includes(w));
  return `${subject.trim().toLowerCase()}|${[...new Set(words.map((w) => w.slice(0, 5)))].sort().join(" ")}`;
}

/** Zusammenfassen nach Fach + Thema (Schreibvarianten wie „Kürzen von Brüchen“ = „Brüche kürzen“), neueste zuerst. */
export function stuckSummary(rows: HelpRow[]): StuckTopic[] {
  const groups = new Map<string, StuckTopic & { last_created: string }>();
  for (const r of rows) {
    const k = key(r.subject, r.topic || "?");
    const g = groups.get(k);
    const outcome = r.status === "understood" ? "understood" : r.status === "parents" ? "parents" : "open";
    if (!g) {
      groups.set(k, { subject: r.subject, topic: r.topic || "ohne Thema", times: 1, last_date: r.date, outcome, session_id: r.session_id, last_created: r.created_at });
      continue;
    }
    g.times++;
    if (r.created_at > g.last_created) {
      Object.assign(g, { topic: r.topic || g.topic, last_date: r.date, outcome, session_id: r.session_id, last_created: r.created_at });
    }
  }
  return [...groups.values()].sort((a, b) => b.last_created.localeCompare(a.last_created)).map(({ last_created: _, ...s }) => s);
}
