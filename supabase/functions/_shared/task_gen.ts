// Übungsaufgaben erzeugen (SPEC 5.2 Schritt 3): für die Einheit (routes/generate_tasks.ts) und für einen
// Extra-Schwung („Noch ein Schwung?“, routes/task.ts, DECISIONS 125). Lösung bleibt auf dem Server.
import { db, type Caller, type FamilySettings, type SessionRow } from "./db.ts";
import { HttpError } from "./http.ts";
import { callJson, kindText, photoBlocks, systemPrompt } from "./ai.ts";
import { loadExamMemory, MEMORY_RULES, persistentRules } from "./memory.ts";
import { classbookContext } from "./schoolday.ts";

export interface GenTask {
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

export function taskRules(n: number, exam: boolean): string {
  return `Erzeuge genau ${n} Übungsaufgaben zum besprochenen Stoff.
– Gleiche Art wie der Stoff, Schwerpunkt auf der Stelle, an der das Kind hängt.
– Ansteigend von leicht nach mittel.
– Eindeutig lösbar, die Antwort ist kurz und lässt sich auf dem Handy eintippen (eine Zahl, ein Wort, ein kurzer Ausdruck oder Satz).
– Keine Zeichen- oder Konstruktionsaufgaben, nichts, wofür man ein Bild bräuchte.
– Nicht identisch mit Aufgaben von den Fotos oder dem Beispiel aus der Erklärung.
${exam ? "– Prüfungsvorbereitung: Verteile die Aufgaben breit über die genannten Themen der Klassenarbeit.\n" : ""}Felder: „frage“ = Aufgabentext. „tipp“ = ein Hinweis, der den Weg andeutet, ohne die Lösung zu verraten. „loesung“ = der Lösungsweg Schritt für Schritt in kurzen, nummerierten Zeilen („1. …“, „2. …“, höchstens 5 Schritte, jeder Schritt eine Zeile, kindgerecht), danach als letzte Zeile „Ergebnis: …“ mit der richtigen Antwort. Höchstens 6 Zeilen insgesamt, Zeilen mit \\n getrennt. Der Lösungsweg zeigt nur die Schritte zur richtigen Lösung – keine Warnungen vor typischen Fehlern (z. B. kein „nicht didn't verwenden“); auf den Fehler des Kindes geht die App selbst ein.
Setze „sorge“ auf true, wenn das Kind in seinen Texten Anzeichen von Belastung oder Gefahr zeigt (siehe Sicherheit); dann darf „aufgaben“ leer sein.`;
}

/** Extra-Schwung: ähnliche neue Aufgaben, bevorzugt zu den Aufgabentypen mit Fehlern, keine Wiederholung. */
export function extraRules(round: number, mistakes: string[], earlier: string[]): string {
  return `\nExtra-Schwung ${round}: Das Kind hat alle Aufgaben bearbeitet und möchte freiwillig weiterüben. Erzeuge neue, ähnliche Aufgaben zum selben Stoff (neue Zahlen bzw. neue Sätze, gleiche Art).` +
    (mistakes.length ? `\n– Bevorzugt die Aufgabentypen, bei denen das Kind Fehler hatte:\n${mistakes.map((q) => `  • ${q}`).join("\n")}` : "") +
    (earlier.length ? `\n– Nicht identisch mit diesen schon gestellten Aufgaben:\n${earlier.map((q) => `  • ${q}`).join("\n")}` : "");
}

export async function generateTasks(o: {
  caller: Caller;
  session: SessionRow;
  settings: FamilySettings;
  n: number;
  purpose: string;
  stuckTopics?: string[];
  extra?: string;
}): Promise<{ sorge: boolean; aufgaben: GenTask[] }> {
  const { caller, session, settings, n } = o;
  const { data: msgs } = await db()
    .from("session_messages")
    .select("role, content")
    .eq("session_id", session.id)
    .order("created_at");
  if (!msgs || msgs.length === 0) throw new HttpError(409, "Lass dir zuerst den Stoff erklären.");
  const verlauf = msgs.map((m) => (m.role === "assistant" ? `Erklärung/Antwort des Nachhilfelehrers:\n${m.content}` : `Kind:\n${m.content}`)).join("\n\n");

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

  return await callJson<{ sorge: boolean; aufgaben: GenTask[] }>({
    caller,
    sessionId: session.id,
    purpose: o.purpose,
    kind: "main",
    system: systemPrompt(caller.profile.grade, taskRules(n, session.mode === "exam_prep") + memoryRules + persistentRules(o.stuckTopics ?? []) + (o.extra ?? ""), settings.school_state),
    messages: [{
      role: "user",
      content: memoryImages.length ? [...memoryImages, { type: "text", text: userText }] : userText,
    }],
    schema: SCHEMA,
    maxTokens: 6000,
    effort: "medium",
    validate: (v) => {
      const r = v as { sorge?: unknown; aufgaben?: unknown };
      if (typeof r?.sorge !== "boolean" || !Array.isArray(r.aufgaben)) return null;
      const tasks = (r.aufgaben as GenTask[]).filter((t) => t && t.frage?.trim() && t.tipp?.trim() && t.loesung?.trim());
      if (r.sorge) return { sorge: true, aufgaben: tasks };
      if (tasks.length !== n) return null;
      return { sorge: false, aufgaben: tasks };
    },
  });
}
