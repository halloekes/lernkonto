// Erklärung (SSE-Stream). Erster Aufruf mit Fotos, danach bis zu 5 Nachfragen ohne Bilder (SPEC 5.2, 7).
import type Anthropic from "npm:@anthropic-ai/sdk@1.14.0";
import { db, loadOwnSession, loadSettings, requireChild, requireStatus, setFlagged } from "../../_shared/db.ts";
import { corsHeaders, HttpError, str, uuid } from "../../_shared/http.ts";
import { checkDailyLimit, kindText, photoBlocks, SORGE_MARKER, streamText, systemPrompt } from "../../_shared/ai.ts";
import { loadExamMemory, loadPersistentTopics, MEMORY_RULES, persistentRules } from "../../_shared/memory.ts";
import { classbookContext } from "../../_shared/schoolday.ts";

const MAX_FOLLOW_UPS = 5;

const EXPLAIN_RULES = `Aufgabe: Erkläre genau den Punkt, an dem das Kind hängt – nicht das ganze Thema.
Aufbau:
1. Ein Satz Überblick, worum es geht.
2. Schritt für Schritt erklären, mit einem eigenen, vollständig durchgerechneten Beispiel (nicht aus den Fotos).
3. Ein typischer Fehler, auf den man achten sollte.
4. Zum Schluss eine kurze Kontrollfrage – ohne die Antwort zu verraten.
Höchstens etwa 250 Wörter.
Wenn die Fotos unscharf, abgeschnitten oder nicht lesbar sind, sag das freundlich und bitte um ein besseres Foto; erkläre dann nur, was du sicher erkennen kannst.
Wenn du Anzeichen von Belastung oder Gefahr bemerkst (siehe Sicherheit), schreibe statt der Erklärung nur die ermutigenden Sätze und hänge ganz am Ende die Markierung ${SORGE_MARKER} an.`;

const FOLLOW_UP_RULES = `Das Kind stellt eine Nachfrage zu deiner Erklärung. Antworte direkt auf die Frage, höchstens etwa 150 Wörter. Wenn sinnvoll, mit einem kleinen eigenen Beispiel.
Wenn du Anzeichen von Belastung oder Gefahr bemerkst (siehe Sicherheit), schreibe nur die ermutigenden Sätze und hänge ganz am Ende die Markierung ${SORGE_MARKER} an.`;

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const session = await loadOwnSession(caller, uuid(body, "session_id"));
  requireStatus(session, "started");
  const settings = await loadSettings(caller.profile.family_id);
  const question = str(body, "question", { max: 800, optional: true });

  const { data: history, error: hErr } = await db()
    .from("session_messages")
    .select("role, content, created_at")
    .eq("session_id", session.id)
    .order("created_at");
  if (hErr) throw new HttpError(500, "Die Unterhaltung konnte nicht geladen werden.", hErr.message);

  const isFirst = (history ?? []).length === 0;
  if (!isFirst && !question) {
    // Erklärung existiert schon (z. B. Seite neu geladen) → gespeicherten Verlauf zurückgeben, keine neue KI-Anfrage
    return sseOnce(history ?? [], session.flagged);
  }
  if (!isFirst && session.follow_ups >= MAX_FOLLOW_UPS) {
    throw new HttpError(409, "Du hast schon fünf Nachfragen gestellt. Probier jetzt die Übungsaufgaben – die helfen am meisten.");
  }
  await checkDailyLimit(caller.userId, settings);

  const { data: photos } = await db()
    .from("session_photos")
    .select("id, storage_path")
    .eq("session_id", session.id)
    .eq("kind", "material")
    .order("created_at");
  const photoList = photos ?? [];

  // Klassenbuch-Themen aus beste.schule (optional, nur beim ersten Aufruf gebraucht)
  const classbook = isFirst ? await classbookContext(caller.userId, session.subject, session.date, session.mode === "exam_prep") : "";
  const intro = [
    `Fach: ${session.subject}`,
    session.mode === "exam_prep" ? "Modus: Vorbereitung auf eine Klassenarbeit." : "",
    session.notes ? `Worum ging es im Unterricht: ${kindText(session.notes)}` : "",
    `Wo das Kind hängt: ${kindText(session.struggle)}`,
    session.topics ? `Themen der Klassenarbeit: ${kindText(session.topics)}` : "",
    classbook,
    photoList.length ? `Dazu ${photoList.length} Foto(s) vom Unterrichtsstoff.` : "Keine Fotos.",
  ].filter(Boolean).join("\n");

  const messages: Anthropic.MessageParam[] = [];
  let systemExtra: string;
  if (isFirst) {
    // Prüfungsmodus: frühere Einheiten desselben Fachs als Gedächtnis (SPEC 5.2b)
    const memory = session.mode === "exam_prep"
      ? await loadExamMemory(caller.userId, session.subject, session.date, session.id)
      : { text: "", photoPaths: [] };
    const images = await photoBlocks([...photoList.map((p) => p.storage_path), ...memory.photoPaths]);
    const text = memory.text ? `${intro}\n\nFrühere Einheiten in diesem Fach:\n${memory.text}` : intro;
    messages.push({ role: "user", content: [...images, { type: "text", text }] });
    systemExtra = memory.text ? `${EXPLAIN_RULES}\n${MEMORY_RULES} Erkläre vor allem die Punkte, an denen das Kind früher schon gehangen hat und die für die Klassenarbeit wichtig sind.` : EXPLAIN_RULES;
    // Wiederholt festgesteckt (über mehrere Einheiten): gleich ausführlich erklären
    const stuckTopics = await loadPersistentTopics(caller.userId, session.subject, session.date, session.id).catch(() => [] as string[]);
    systemExtra += persistentRules(stuckTopics);
  } else {
    // Bilder nur im ersten Aufruf; danach trägt die gespeicherte Erklärung den Kontext.
    for (const m of history ?? []) {
      messages.push({ role: m.role as "user" | "assistant", content: m.content });
    }
    messages.push({ role: "user", content: `Nachfrage: ${kindText(question)}` });
    systemExtra = FOLLOW_UP_RULES;
  }

  const userContent = isFirst ? intro : `Nachfrage: ${kindText(question)}`;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
      try {
        const { text, flagged } = await streamText({
          caller,
          sessionId: session.id,
          purpose: isFirst ? "explain" : "explain_follow_up",
          system: systemPrompt(caller.profile.grade, systemExtra, settings.school_state),
          messages,
          maxTokens: isFirst ? 4000 : 2500,
          onText: (t) => send({ t }),
        });
        const { error } = await db().from("session_messages").insert([
          { session_id: session.id, role: "user", content: userContent, photo_ids: isFirst ? photoList.map((p) => p.id) : null },
          { session_id: session.id, role: "assistant", content: text },
        ]);
        if (error) console.error("session_messages insert failed:", error.message);
        if (!isFirst) await db().from("sessions").update({ follow_ups: session.follow_ups + 1 }).eq("id", session.id);
        if (flagged) await setFlagged(session.id);
        send({ done: true, flagged, follow_ups_left: MAX_FOLLOW_UPS - (isFirst ? 0 : session.follow_ups + 1) });
      } catch (err) {
        const msg = err instanceof HttpError ? err.userMessage : "Da ist etwas schiefgelaufen. Versuch es gleich noch einmal.";
        if (!(err instanceof HttpError)) console.error("explain:", err instanceof Error ? err.message : String(err));
        send({ error: msg });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { ...corsHeaders, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" },
  });
}

function sseOnce(history: { role: string; content: string }[], flagged: boolean): Response {
  const last = [...history].reverse().find((m) => m.role === "assistant");
  const body = `data: ${JSON.stringify({ t: last?.content ?? "" })}\n\ndata: ${JSON.stringify({ done: true, flagged, replay: true })}\n\n`;
  return new Response(body, { headers: { ...corsHeaders, "Content-Type": "text/event-stream; charset=utf-8" } });
}
