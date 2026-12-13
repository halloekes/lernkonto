// Ersatz für die Anthropic-API im CI (Integrationstest und Klicktest). Nur lokal, nur für Tests:
// kein Schlüssel, keine Kosten, keine echten Kinderdaten. Die Edge Function spricht ihn über
// ANTHROPIC_BASE_URL an. Antworten sind fest und passen zu den JSON-Schemas der Routen.
// Aufruf: deno run --allow-net scripts/mock-anthropic.ts  (Port 8788)

interface Req {
  model?: string;
  stream?: boolean;
  system?: string | { text: string }[];
  messages?: { role: string; content: unknown }[];
  output_config?: { format?: { schema?: { properties?: Record<string, unknown> } } };
}

const usage = { input_tokens: 12, output_tokens: 34 };
const text = (v: unknown) => JSON.stringify(v ?? "");

function systemText(r: Req): string {
  return typeof r.system === "string" ? r.system : (r.system ?? []).map((b) => b.text).join("\n");
}

function answerJson(r: Req): unknown {
  const props = r.output_config?.format?.schema?.properties ?? {};
  const all = systemText(r) + "\n" + text(r.messages);
  // Ausführliche Hilfe: Erklärung Nr. n, Prüfaufgabe (Lösung 8), Auswertung (richtig nur bei „8“)
  if ("erklaerung" in props) {
    const n = Number(/Erklärung Nr\. (\d)/.exec(systemText(r))?.[1] ?? 1);
    return { thema: "Plusrechnen", sorge: false, erklaerung: `Erklärung ${n}: Verstehe, das nervt. Ich erklär’s dir in Ruhe. Beim Plusrechnen zählst du weiter. Beispiel: 6 + 2 – du startest bei 6 und zählst zwei weiter: 7, 8. Also ist 6 + 2 = 8.` };
  }
  if ("loesung" in props && "frage" in props) return { frage: "Prüfaufgabe: Was ist 4 + 4?", loesung: "8" };
  // Eine Aufgabe prüfen (routes/task.ts): richtig, wenn die Antwort der Musterlösung entspricht. Mit Bild
  // (Notizblock/Rechenweg) erwähnt der Kommentar den Weg – so prüft der Test, dass das Bild bei der KI ankommt.
  // Tipp auf Wunsch (routes/task.ts, Aktion tip): ein kurzer Hinweis ohne Ergebnis. Steht im letzten Versuch
  // „TIPPLECK“, verrät der Mock absichtlich das Ergebnis – die Route muss das erkennen und einen Ersatz-Tipp nehmen.
  if ("tipp" in props && !("aufgaben" in props)) {
    const msg = text(r.messages);
    const res = /Ergebnis: ([^\\"]*)/.exec(msg)?.[1]?.trim() ?? "";
    const n = Number(/Tipp (\d) von/.exec(systemText(r))?.[1] ?? 1);
    if (msg.includes("TIPPLECK")) return { tipp: `Das Ergebnis ist ${res}.`, sorge: false };
    // Bezug auf den tatsächlichen letzten Versuch (der Test prüft, dass er im Prompt ankommt)
    const tries = [...msg.matchAll(/Versuch des Kindes \(falsch\): <kind>([^<]*)<\/kind>/g)].map((m) => m[1]);
    const about = tries.length ? ` Du hattest „${tries[tries.length - 1]}“.` : "";
    return { tipp: (n === 1 ? "Fang bei der ersten Zahl an und zähl Schritt für Schritt weiter." : "Zähl jetzt genau so viele Schritte weiter, wie die zweite Zahl sagt.") + about, sorge: false };
  }
  if ("richtig" in props && "kommentar" in props && !("ergebnisse" in props)) {
    const msg = r.messages?.map((m) => text(m.content)).join("\n") ?? "";
    // Lösungsweg mit „Ergebnis: …“ (neu) oder kurze Musterlösung (älter)
    const sol = (/Ergebnis: ([^\\]*?)\\n/.exec(msg) ?? /Musterlösung \(nur für dich, NICHT verraten\): ([^\\]*?)\\n/.exec(msg))?.[1]?.trim();
    const ans = /Antwort des Kindes: <kind>([^<]*)<\/kind>/.exec(msg)?.[1]?.trim();
    const img = msg.includes('"type":"image"');
    // Fairere Bewertung: der Mock ist absichtlich streng (nur wörtlich gleich), damit der Test das Sicherheitsnetz
    // des Servers prüft. Ausnahme: „!“ statt „.“ am Ende → richtig mit Lernhinweis (so kommt der KI-Hinweis an).
    const bang = !!sol && !!ans && ans !== sol && ans.replace(/!+$/, ".") === sol;
    const ok = (!!sol && ans === sol) || bang;
    return { richtig: ok, kommentar: (img ? "Ich sehe deinen Weg auf dem Notizblock. " : "") + (ok ? "" : "Schau nochmal genau hin."), hinweis: bang ? "Kleiner Tipp: Am Satzende reicht hier ein Punkt." : "", sorge: /TESTSORGE/.test(ans ?? "") };
  }
  if ("richtig" in props && !("ergebnisse" in props)) {
    const ans = /Antwort des Kindes: <kind>([^<]*)<\/kind>/.exec(r.messages?.map((m) => String(m.content)).join("\n") ?? "")?.[1]?.trim();
    return { richtig: ans === "8" };
  }
  // Lösungsweg aufgedeckt: ein Satz zum Fehler. Der Mock zitiert den letzten Versuch des Kindes – so prüft der Test,
  // dass die tatsächlichen Antworten im Prompt ankommen (und keine allgemeinen Fehler erfunden werden).
  if ("fehler" in props) {
    const tries = [...text(r.messages).matchAll(/Versuch des Kindes \(falsch\): <kind>([^<]*)<\/kind>/g)].map((m) => m[1]);
    return { fehler: tries.length ? `Du hast „${tries[tries.length - 1]}“ geschrieben – schau auf den letzten Schritt.` : "", sorge: false };
  }
  if ("aufgaben" in props) {
    const n = Number(/genau (\d+) Übungsaufgaben/.exec(systemText(r))?.[1] ?? 4);
    // Extra-Schwung: andere Aufgabentexte (gleiche Ergebnisse 5, 7, 9, …), Fehler-Aufgaben stehen im Prompt
    const extra = /Extra-Schwung (\d)/.exec(systemText(r))?.[1];
    const focus = extra && systemText(r).includes("bei denen das Kind Fehler hatte") ? " (Fehler-Typ)" : "";
    return {
      sorge: false,
      aufgaben: Array.from({ length: n }, (_, i) => ({
        frage: `${extra ? `Extra ${extra}${focus} – ` : ""}Testaufgabe ${i + 1}: Was ist ${i + 2} + ${i + 3}?`,
        tipp: "Zähl einfach weiter.",
        loesung: `1. Starte bei ${i + 2}.\n2. Zähl ${i + 3} weiter.\nErgebnis: ${2 * i + 5}`,
      })),
    };
  }
  if ("fragen" in props) {
    // Blitzrunde: Musterlösung als richtige Antwort, drei abgewandelte falsche
    const user = text(r.messages);
    // pro Aufgabe die Musterlösung; bei einem Lösungsweg nur das Ergebnis
    const sols = user.split(/Aufgabe \d+: /).slice(1).map((seg) => {
      const res = /Ergebnis: ([^\\"]*)/.exec(seg)?.[1] ?? /Musterlösung: ([^\\"]*)/.exec(seg)?.[1] ?? "";
      return res.trim();
    });
    return { fragen: sols.map((s, i) => ({ nr: i + 1, richtig: s, falsch: [`${s}1`, `${s}2`, `${s}3`] })) };
  }
  if ("ergebnisse" in props) {
    // alle bisher fälligen Aufgaben richtig (Nummern außerhalb filtert die Route weg)
    return { sorge: false, ergebnisse: Array.from({ length: 12 }, (_, i) => ({ nr: i, richtig: true, kommentar: "Richtig, gut gemacht!" })) };
  }
  if ("ok" in props) {
    // nur die Zusammenfassung des Kindes prüfen (die Regeln im System-Prompt nennen „weiß nicht“ selbst)
    const summary = /Zusammenfassung des Kindes:([\s\S]*)/.exec(all)?.[1] ?? "";
    // wie die echte Regel: nur Ausreden ablehnen („MOCKNEIN“ simuliert ein Nein der KI, „MOCKUNSINN“ Unsinn)
    const unsinn = /MOCKUNSINN/.test(summary);
    const ok = !/weiß nicht|MOCKNEIN/i.test(summary) && !unsinn;
    // „TESTSORGE“ im Text simuliert Anzeichen von Belastung (Test der E-Mail an die Eltern)
    return { ok, unsinn, kommentar: ok ? "Gut zusammengefasst!" : "Schreib bitte in eigenen Worten, was du gelernt hast.", sorge: /TESTSORGE/.test(summary) };
  }
  return {};
}

function sse(model: string, body: string): Response {
  const events: [string, unknown][] = [
    ["message_start", { type: "message_start", message: { id: "msg_mock", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 12, output_tokens: 1 } } }],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
    ...body.match(/.{1,40}/gs)!.map((chunk) => ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: chunk } }] as [string, unknown]),
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 34 } }],
    ["message_stop", { type: "message_stop" }],
  ];
  const out = events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("");
  return new Response(out, { headers: { "content-type": "text/event-stream" } });
}

Deno.serve({ port: 8788, hostname: "0.0.0.0" }, async (req) => {
  const url = new URL(req.url);
  if (req.method !== "POST" || url.pathname !== "/v1/messages") return Response.json({ type: "error", error: { type: "not_found_error", message: "" } }, { status: 404 });
  const r = (await req.json()) as Req;
  const model = r.model ?? "mock";
  if (r.stream) {
    return sse(model, "Stell dir vor, du hast zwei Äpfel und bekommst drei dazu. Dann zählst du einfach weiter: drei, vier, fünf. So funktioniert Plusrechnen.");
  }
  return Response.json({
    id: "msg_mock", type: "message", role: "assistant", model,
    content: [{ type: "text", text: JSON.stringify(answerJson(r)) }],
    stop_reason: "end_turn", stop_sequence: null, usage,
  });
});
