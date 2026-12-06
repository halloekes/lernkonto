// Gedächtnis für den Prüfungsmodus (SPEC 5.2b): frühere Einheiten desselben Fachs aus den letzten 8 Wochen –
// wo das Kind hing, die Erklärungen, falsch gelöste Aufgaben – und bis zu 6 Stoff-Fotos, bevorzugt aus
// Einheiten mit Fehlern. Läuft nur serverseitig; Lösungen gehen an die KI, nie an den Client.
import { db } from "./db.ts";
import { addDays } from "./dates.ts";
import { kindText } from "./ai.ts";
import { persistentTopics } from "./help.ts";

export const MEMORY_WEEKS = 8;
export const MEMORY_MAX_PHOTOS = 6;
const MAX_CHARS = 7000;

/** Fachnamen vergleichbar machen (Groß/klein, „Geographie“/„Geografie“, „Mathe“/„Mathematik“). */
export function subjectKey(s: string): string {
  const k = s.trim().toLowerCase().replace(/ph/g, "f").replace(/\s+/g, " ");
  const alias: Record<string, string> = { mathe: "mathematik", ma: "mathematik", deu: "deutsch", de: "deutsch", eng: "englisch", en: "englisch" };
  return alias[k] ?? k;
}

export interface PastSession {
  id: string;
  date: string;
  struggle: string;
  explanation: string | null;
  wrong: { question: string; answer: string | null; solution: string }[];
  photos: string[]; // storage paths, älteste zuerst
}

/** Reine Funktion: baut Text und Fotoauswahl aus früheren Einheiten (neueste zuerst übergeben). */
export function buildMemory(past: PastSession[]): { text: string; photoPaths: string[] } {
  if (!past.length) return { text: "", photoPaths: [] };
  const parts: string[] = [];
  for (const p of past) {
    const lines = [`Einheit vom ${p.date}`, `Wo das Kind hing: ${kindText(p.struggle)}`];
    if (p.wrong.length) {
      lines.push("Falsch gelöste Aufgaben:");
      for (const w of p.wrong) lines.push(`– ${w.question} | Antwort des Kindes: ${kindText(w.answer ?? "")} | richtig: ${w.solution}`);
    }
    if (p.explanation) lines.push(`Damalige Erklärung (gekürzt): ${p.explanation.slice(0, 700)}`);
    parts.push(lines.join("\n"));
  }
  let text = "";
  for (const part of parts) {
    if (text.length + part.length > MAX_CHARS) break;
    text += (text ? "\n\n" : "") + part;
  }
  // Fotos: erst Einheiten mit Fehlern (neueste zuerst), dann die übrigen
  const ordered = [...past.filter((p) => p.wrong.length), ...past.filter((p) => !p.wrong.length)];
  const photoPaths: string[] = [];
  for (const p of ordered) {
    for (const path of p.photos) {
      if (photoPaths.length >= MEMORY_MAX_PHOTOS) break;
      photoPaths.push(path);
    }
  }
  return { text, photoPaths };
}

export const MEMORY_RULES = `Gedächtnis: Unter „Frühere Einheiten“ steht, woran das Kind in den letzten Wochen in diesem Fach gearbeitet hat, wo es hing und welche Aufgaben es falsch gelöst hat. Die Fotos nach den aktuellen Fotos stammen aus diesen früheren Einheiten. Greif gezielt genau diese Schwachstellen auf.`;

/** Lädt frühere Einheiten desselben Fachs (ohne die aktuelle). */
export async function loadExamMemory(childId: string, subject: string, today: string, excludeSessionId: string): Promise<{ text: string; photoPaths: string[] }> {
  const { data: sessions } = await db()
    .from("sessions")
    .select("id, date, subject, struggle")
    .eq("child_id", childId)
    .gte("date", addDays(today, -7 * MEMORY_WEEKS))
    .neq("id", excludeSessionId)
    .order("created_at", { ascending: false })
    .limit(40);
  const key = subjectKey(subject);
  const same = (sessions ?? []).filter((s) => subjectKey(s.subject) === key).slice(0, 12);
  if (!same.length) return { text: "", photoPaths: [] };
  const ids = same.map((s) => s.id);

  const [{ data: msgs }, { data: tasks }, { data: photos }] = await Promise.all([
    db().from("session_messages").select("session_id, role, content, created_at").in("session_id", ids).eq("role", "assistant").order("created_at"),
    db().from("session_tasks").select("session_id, question, answer_1, correct_1, solution").in("session_id", ids).eq("correct_1", false),
    db().from("session_photos").select("session_id, storage_path, created_at").in("session_id", ids).eq("kind", "material").order("created_at"),
  ]);

  const past: PastSession[] = same.map((s) => ({
    id: s.id,
    date: s.date,
    struggle: s.struggle,
    explanation: (msgs ?? []).find((m) => m.session_id === s.id)?.content ?? null,
    wrong: (tasks ?? []).filter((t) => t.session_id === s.id).map((t) => ({ question: t.question, answer: t.answer_1, solution: t.solution })),
    photos: (photos ?? []).filter((p) => p.session_id === s.id).map((p) => p.storage_path),
  }));
  return buildMemory(past);
}

/**
 * Themen, bei denen das Kind in diesem Fach in mehreren Einheiten der letzten 8 Wochen festgesteckt hat
 * (task_help, docs/DECISIONS.md 91). Die aktuelle Einheit zählt nicht mit.
 */
export async function loadPersistentTopics(childId: string, subject: string, today: string, excludeSessionId: string, minSessions = 2): Promise<string[]> {
  const { data, error } = await db().from("task_help").select("session_id, subject, topic, created_at")
    .eq("child_id", childId).gte("date", addDays(today, -7 * MEMORY_WEEKS)).neq("session_id", excludeSessionId);
  if (error) return [];
  const key = subjectKey(subject);
  const rows = (data ?? []).filter((r) => subjectKey(r.subject as string) === key) as { session_id: string; topic: string; created_at: string }[];
  return persistentTopics(rows, minSessions);
}

/** Zusatz für Erklärung und Aufgaben, wenn das Kind bei Themen dieses Fachs wiederholt festgesteckt hat. */
export function persistentRules(topics: string[]): string {
  if (!topics.length) return "";
  return `\nWiederholte Schwierigkeiten: Das Kind hat in früheren Einheiten in diesem Fach mehrmals festgesteckt bei: ${topics.map((t) => `„${t}“`).join(", ")}. Wenn der heutige Stoff dazu gehört, erkläre gleich ausführlich, Schritt für Schritt, mit einem komplett vorgerechneten bzw. durchgearbeiteten Beispiel, und übe genau diese Punkte besonders.`;
}
