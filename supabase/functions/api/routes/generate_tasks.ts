// Übungsaufgaben erzeugen (SPEC 5.2 Schritt 3). Lösung bleibt auf dem Server; Client bekommt Frage + Tipp.
import { db, loadOwnSession, loadSettings, requireChild, requireStatus, setFlagged } from "../../_shared/db.ts";
import { HttpError, json, uuid } from "../../_shared/http.ts";
import { callJson, checkDailyLimit, kindText, photoBlocks, SORGE_MESSAGE, systemPrompt } from "../../_shared/ai.ts";
import { loadExamMemory, loadPersistentTopics, MEMORY_RULES, persistentRules } from "../../_shared/memory.ts";
import { classbookContext } from "../../_shared/schoolday.ts";
import { tasksFor } from "../../_shared/task_step.ts";

interface Task {
  frage: string;
  tipp: string;
  loesung: string;
}

const SCHEMA = {
  type: "object",
  properties: {
    sorge: { type: "boolean", description: "true, wenn das Kind Anzeichen von Belastung oder Gefahr zeigt" },
    aufgaben: {
      type: "array",
      items: {
        type: "object",
        properties: {
          frage: { type: "string" },
          tipp: { type: "string" },
          loesung: { type: "string" },
        },
        required: ["frage", "tipp", "loesung"],
        additionalProperties: false,
      },
    },
  },
  required: ["sorge", "aufgaben"],
  additionalProperties: false,
};

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const session = await loadOwnSession(caller, uuid(body, "session_id"));
  requireStatus(session, "started");

  // idempotent: vorhandene Aufgaben zurückgeben
  const existing = await publicTasks(session.id);
  if (existing.length) return json({ tasks: existing });

  const { data: msgs } = await db()
    .from("session_messages")
    .select("role, content")
    .eq("session_id", session.id)
    .order("created_at");
  if (!msgs || msgs.length === 0) throw new HttpError(409, "Lass dir zuerst den Stoff erklären.");

  const settings = await loadSettings(caller.profile.family_id);
  await checkDailyLimit(caller.userId, settings);

  // Wiederholt festgesteckt (task_help über mehrere Einheiten): mehr Übung, gezielt zu diesen Themen
  const stuckTopics = await loadPersistentTopics(caller.userId, session.subject, session.date, session.id).catch(() => [] as string[]);
  // Aufgaben pro Einheit (Familie, Standard 4); Prüfungsmodus bzw. wiederholte Schwachstellen: 2 mehr, höchstens 10
  const n = tasksFor(settings.tasks_per_unit, session.mode === "exam_prep" || stuckTopics.length > 0);
  const verlauf = msgs.map((m) => (m.role === "assistant" ? `Erklärung/Antwort des Nachhilfelehrers:\n${m.content}` : `Kind:\n${m.content}`)).join("\n\n");

  const rules = `Erzeuge genau ${n} Übungsaufgaben zum besprochenen Stoff.
– Gleiche Art wie der Stoff, Schwerpunkt auf der Stelle, an der das Kind hängt.
– Ansteigend von leicht nach mittel.
– Eindeutig lösbar, die Antwort ist kurz und lässt sich auf dem Handy eintippen (eine Zahl, ein Wort, ein kurzer Ausdruck oder Satz).
– Keine Zeichen- oder Konstruktionsaufgaben, nichts, wofür man ein Bild bräuchte.
– Nicht identisch mit Aufgaben von den Fotos oder dem Beispiel aus der Erklärung.
${session.mode === "exam_prep" ? "– Prüfungsvorbereitung: Verteile die Aufgaben breit über die genannten Themen der Klassenarbeit." : ""}
Felder: „frage“ = Aufgabentext. „tipp“ = ein Hinweis, der den Weg andeutet, ohne die Lösung zu verraten. „loesung“ = der Lösungsweg Schritt für Schritt in kurzen, nummerierten Zeilen („1. …“, „2. …“, höchstens 5 Schritte, jeder Schritt eine Zeile, kindgerecht), danach als letzte Zeile „Ergebnis: …“ mit der richtigen Antwort. Höchstens 6 Zeilen insgesamt, Zeilen mit \\n getrennt.
Setze „sorge“ auf true, wenn das Kind in seinen Texten Anzeichen von Belastung oder Gefahr zeigt (siehe Sicherheit); dann darf „aufgaben“ leer sein.`;

  // Prüfungsmodus: Gedächtnis aus früheren Einheiten (SPEC 5.2b) – Text und bis zu 6 alte Stoff-Fotos
  const memory = session.mode === "exam_prep"
    ? await loadExamMemory(caller.userId, session.subject, session.date, session.id)
    : { text: "", photoPaths: [] };
  const classbook = await classbookContext(caller.userId, session.subject, session.date, session.mode === "exam_prep");
  const userText = `Fach: ${session.subject}\nWo das Kind hängt: ${kindText(session.struggle)}\n${session.topics ? `Themen der Klassenarbeit: ${kindText(session.topics)}\n` : ""}${classbook ? `${classbook}\n` : ""}\nBisheriger Verlauf:\n${verlauf}` +
    (memory.text ? `\n\nFrühere Einheiten in diesem Fach:\n${memory.text}` : "");
  const memoryImages = memory.photoPaths.length ? await photoBlocks(memory.photoPaths) : [];
  const memoryRules = memory.text
    ? `\n${MEMORY_RULES} Mindestens die Hälfte der Aufgaben sind Wiederholungsaufgaben genau zu diesen Schwachstellen (neue Zahlen, gleiche Art).`
    : "";

  const result = await callJson<{ sorge: boolean; aufgaben: Task[] }>({
    caller,
    sessionId: session.id,
    purpose: "generate_tasks",
    kind: "main",
    system: systemPrompt(caller.profile.grade, rules + memoryRules + persistentRules(stuckTopics), settings.school_state),
    messages: [{
      role: "user",
      content: memoryImages.length ? [...memoryImages, { type: "text", text: userText }] : userText,
    }],
    schema: SCHEMA,
    maxTokens: 6000,
    effort: "medium",
    validate: (v) => {
      const o = v as { sorge?: unknown; aufgaben?: unknown };
      if (typeof o?.sorge !== "boolean" || !Array.isArray(o.aufgaben)) return null;
      const tasks = (o.aufgaben as Task[]).filter((t) => t && t.frage?.trim() && t.tipp?.trim() && t.loesung?.trim());
      if (o.sorge) return { sorge: true, aufgaben: tasks };
      if (tasks.length !== n) return null;
      return { sorge: false, aufgaben: tasks };
    },
  });

  if (result.sorge) {
    await setFlagged(session.id);
    return json({
      tasks: [],
      flagged: true,
      message: SORGE_MESSAGE,
    });
  }

  const rows = result.aufgaben.map((t, i) => ({
    session_id: session.id,
    idx: i + 1,
    question: t.frage.trim(),
    hint: t.tipp.trim(),
    solution: t.loesung.trim(),
  }));
  const { error } = await db().from("session_tasks").upsert(rows, { onConflict: "session_id,idx", ignoreDuplicates: true });
  if (error) throw new HttpError(500, "Die Aufgaben konnten nicht gespeichert werden.", error.message);
  await db().from("sessions").update({ task_count: rows.length }).eq("id", session.id);

  return json({ tasks: await publicTasks(session.id) });
}

async function publicTasks(sessionId: string) {
  const { data, error } = await db()
    .from("session_tasks")
    .select("idx, question, hint, answer_1, correct_1, comment_1, answer_2, correct_2, comment_2")
    .eq("session_id", sessionId)
    .order("idx");
  if (error) throw new HttpError(500, "Die Aufgaben konnten nicht geladen werden.", error.message);
  return data ?? [];
}
