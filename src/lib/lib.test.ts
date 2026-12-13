import { describe, expect, it } from "vitest";
import { addStroke, clampHeight, clear, EMPTY, hasInk, inkBottom, loadScratch, saveScratch, toLogical, undo } from "./scratch";
import { PRAISE, praiseFor } from "./wording";
import { dayWord, shortDate } from "./format";
import { createSseParser } from "./sse";
import { targetSize } from "./imageSize";
import { monthName, percent, usd } from "./aiUsage";
import { parsePriceRows, priceRows } from "./aiPrices";
import { stripJpegMetadata } from "./jpegStrip";
import { AURA_FORM_LEVELS, auraFormText } from "./wording";
import { stuckSummary, type HelpRow } from "./help";
import { MAX_RECIPIENTS, parseEmails } from "./notify";
import { combine, isAndroid, problemFor, recognitionCtor, remembersDenial, transcriptOf, joinPieces } from "./dictation";

describe("Datum", () => {
  it("kurzes Datum mit Wochentag", () => {
    expect(shortDate("2026-12-03")).toBe("Do, 3.12.");
    expect(dayWord(1)).toBe("Tag");
    expect(dayWord(3)).toBe("Tage");
  });
});

describe("SSE-Parser", () => {
  it("setzt Ereignisse über Chunk-Grenzen zusammen", () => {
    const events: unknown[] = [];
    const parse = createSseParser((e) => events.push(e));
    parse('data: {"t":"Hal');
    parse('lo"}\n\ndata: {"t":" Welt"}\n');
    parse('\ndata: {"done":true}\n\n');
    expect(events).toEqual([{ t: "Hallo" }, { t: " Welt" }, { done: true }]);
  });
});

describe("Bildgröße", () => {
  it("verkleinert auf 2000 px lange Kante, vergrößert nie", () => {
    expect(targetSize(4032, 3024)).toEqual({ width: 2000, height: 1500 });
    expect(targetSize(3024, 4032)).toEqual({ width: 1500, height: 2000 });
    expect(targetSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

import { chunks, speakable } from "./speech";

describe("Vorlesen", () => {
  it("schreibt Rechenausdrücke vorlesbar um", () => {
    expect(speakable("3/4 · 2 = 6/4")).toBe("3 durch 4 mal 2 gleich 6 durch 4");
    expect(speakable("12 : 3 und x² und √9")).toBe("12 geteilt durch 3 und x hoch 2 und Wurzel aus 9");
    expect(speakable("– erster Punkt\n– zweiter")).toBe("erster Punkt\nzweiter");
    expect(speakable("Text [[SORGE]]")).toBe("Text");
  });
  it("teilt lange Texte in Sätze", () => {
    expect(chunks("Eins. Zwei! Drei?\nVier")).toEqual(["Eins.", "Zwei!", "Drei?", "Vier"]);
    expect(chunks("a".repeat(500)).every((c) => c.length <= 220)).toBe(true);
  });
});

import { callName, greeting } from "./progress";
import { subjectsOfDay } from "./school";

describe("Begrüßung", () => {
  const base = { name: "Kim", hour: 7, today: "2026-12-01", streak: 0, doneToday: false, goal: { kind: "week" as const, days_left: 5 }, examToday: false };
  it("spricht mit Spitznamen und Tageszeit an", () => {
    expect(greeting(base).title).toBe("Guten Morgen, Kim! ☀️");
    expect(greeting({ ...base, hour: 20 }).title).toBe("Guten Abend, Kim! 🌙");
  });
  it("motiviert passend zur Lage", () => {
    expect(greeting({ ...base, doneToday: true }).line).toMatch(/geschafft|Erledigt|Haken/);
    // Wochenziel, nie Geld oder Bonus
    const week = greeting({ ...base, streak: 4, goal: { kind: "week", days_left: 1 } }).line;
    expect(week).toMatch(/Wochenziel/);
    expect(week).not.toMatch(/€|Bonus/);
    expect(greeting({ ...base, streak: 3 }).line).toMatch(/3/);
    expect(greeting({ ...base, examToday: true }).line).toMatch(/Arbeit/);
  });
  it("ist pro Tag stabil", () => {
    expect(greeting(base)).toEqual(greeting(base));
  });
  it("Spitzname vor Vorname", () => {
    expect(callName("Kiki", "Kim Beispiel")).toBe("Kiki");
    expect(callName(null, "Kim Beispiel")).toBe("Kim");
    expect(callName("  ", "Kim")).toBe("Kim");
  });
});

describe("Fächer des Tages", () => {
  it("fasst Doppelstunden und Themen zusammen, Ausfall nur wenn alle Stunden ausfallen", () => {
    const r = subjectsOfDay([
      { subject: "Mathematik", cancelled: false, topic: "Brüche" },
      { subject: "Mathematik", cancelled: false, topic: "Brüche" },
      { subject: "Englisch", cancelled: true, topic: "Unit 3" },
      { subject: "Deutsch", cancelled: true, topic: null },
      { subject: "Deutsch", cancelled: false, topic: "Gedicht" },
    ]);
    expect(r).toEqual([
      { subject: "Mathematik", cancelled: false, topic: "Brüche" },
      { subject: "Englisch", cancelled: true, topic: null },
      { subject: "Deutsch", cancelled: false, topic: "Gedicht" },
    ]);
  });
});

import { BACKUP_WARN_BYTES, formatBytes } from "./format";

describe("Backup-Größe", () => {
  it("formatiert deutsch", () => {
    expect(formatBytes(980)).toBe("980 B");
    expect(formatBytes(96 * 1024)).toBe("96 KB");
    expect(formatBytes(12.34 * 1024 ** 2)).toBe("12,3 MB");
    expect(formatBytes(1_234_567_890)).toBe("1,15 GB");
  });
  it("warnt ab genau 1 GB", () => {
    expect(BACKUP_WARN_BYTES).toBe(1073741824);
  });
});

import { SORGE_TEXT } from "./care";

describe("Text bei Anzeichen von Belastung", () => {
  it("ermutigt, jederzeit mit Mama oder Papa zu reden, ohne Telefonnummer", () => {
    expect(SORGE_TEXT).toContain("Mama oder Papa");
    expect(SORGE_TEXT).toContain("jederzeit");
    expect(SORGE_TEXT).not.toMatch(/\d{3}\s?\d{3}|Kummer/i);
  });
});

import { reactionLine } from "./reactions";
describe("Reaktionen", () => {
  it("formuliert den Satz fürs Kind mit Name, Fach und Symbol", () => {
    expect(reactionLine({ parent_name: "Elternteil A", subject: "Mathematik", emoji: "💪" })).toBe("Elternteil A findet deine Mathematik-Einheit 💪");
  });
});

import { contrast, KARO_REFERENCE, TEXT_PAIRS, THEMES, themeById } from "./themes";
describe("Farbschemata (Mein Look)", () => {
  it("mindestens sechs, zwei von Anfang an, Karopapier dabei", () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(6);
    expect(THEMES.filter((t) => t.unlock <= 1).length).toBe(2);
    expect(themeById("karo").name).toBe("Karopapier");
    expect(themeById("gibt-es-nicht").id).toBe("karo");
  });
  it("alle Text-Hintergrund-Paare erfüllen WCAG AA (4,5:1), auch Rotstift und Feedback-Farben", () => {
    const sets: [string, Record<string, string>][] = [
      ["karo-hell", KARO_REFERENCE.light], ["karo-dunkel", KARO_REFERENCE.dark],
      ...THEMES.filter((t) => t.vars).map((t) => [t.id, t.vars!] as [string, Record<string, string>]),
    ];
    const bad: string[] = [];
    for (const [id, v] of sets) {
      for (const [a, b] of TEXT_PAIRS) {
        const c = contrast(v[a], v[b]);
        if (c < 4.5) bad.push(`${id} ${a} auf ${b}: ${c.toFixed(2)}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("Diktieren", () => {
  const res = (parts: [string, boolean][]) => parts.map(([t, f]) => Object.assign([{ transcript: t }], { isFinal: f }));
  it("hängt Gesprochenes an und beachtet maxLength", () => {
    expect(combine("", "ich verstehe das nicht")).toBe("Ich verstehe das nicht");
    expect(combine("Bei Brüchen:  ", " ich  verstehe")).toBe("Bei Brüchen: ich verstehe");
    expect(combine("abc", "   ")).toBe("abc");
    expect(combine("abc", "defgh", 6)).toBe("abc de");
  });
  it("trennt feste und vorläufige Ergebnisse", () => {
    expect(transcriptOf(res([["Ich weiß ", true], ["nicht wie", false]]))).toEqual({ final: "Ich weiß", interim: "nicht wie" });
  });
  it("verbindet Stücke ohne Leerzeichen (Safari) mit genau einem Leerzeichen", () => {
    const t = transcriptOf(res([["Ich habe verstanden", true], ["Das ist leicht", true], ["bei Addition und", true], ["Multiplikation", false]]));
    expect(t).toEqual({ final: "Ich habe verstanden Das ist leicht bei Addition und", interim: "Multiplikation" });
    expect(joinPieces(t.final, t.interim)).toBe("Ich habe verstanden Das ist leicht bei Addition und Multiplikation");
    expect(combine("", joinPieces(t.final, t.interim))).not.toMatch(/verstandenDas|undMultiplikation/);
    // mit Leerzeichen (Chrome): keine doppelten
    expect(joinPieces("eins ", " zwei")).toBe("eins zwei");
    expect(joinPieces("", " zwei")).toBe("zwei");
    expect(joinPieces("eins", "")).toBe("eins");
  });
  it("bildet Fehler auf Hinweise ab", () => {
    expect(problemFor("aborted")).toBeNull();
    expect(problemFor("no-speech")).toBe("silence");
    expect(problemFor("not-allowed")).toBe("keyboard");
    expect(problemFor("service-not-allowed")).toBe("keyboard");
    expect(problemFor("network")).toBe("keyboard");
    expect(remembersDenial("not-allowed") && remembersDenial("service-not-allowed") && !remembersDenial("network")).toBe(true);
  });
  it("findet die Spracherkennung mit und ohne Präfix", () => {
    class R {}
    expect(recognitionCtor({ webkitSpeechRecognition: R })).toBe(R);
    expect(recognitionCtor({ SpeechRecognition: R })).toBe(R);
    expect(recognitionCtor({})).toBeNull();
    expect(isAndroid("Mozilla/5.0 (Linux; Android 14) Chrome/130")).toBe(true);
    expect(isAndroid("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe(false);
  });
});

describe("JPEG-Metadaten entfernen (vor dem Upload)", () => {
  const seg = (m: number, p: number[]) => [0xff, m, (p.length + 2) >> 8, (p.length + 2) & 0xff, ...p];
  const asc = (t: string) => Array.from(new TextEncoder().encode(t));
  const head = [0xff, 0xd8, ...seg(0xe0, [...asc("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0])];
  const body = [...seg(0xc0, [8, 0, 16, 0, 16, 1, 1, 0x11, 0]), 0xff, 0xda, 0, 2, 9, 0xff, 0, 8, 0xff, 0xd9];
  const exif = seg(0xe1, [...asc("Exif"), 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 26]);
  const icc = seg(0xe2, [...asc("ICC_PROFILE"), 0, 1, 1]);
  const iptc = seg(0xed, [...asc("Photoshop 3.0"), 0]);
  it("entfernt Exif (APP1) und IPTC (APP13), behält JFIF und ICC", () => {
    const out = stripJpegMetadata(new Uint8Array([...head, ...exif, ...icc, ...iptc, ...body]));
    expect(out && Array.from(out)).toEqual([...head, ...icc, ...body]);
  });
  it("lässt saubere Dateien unverändert und erkennt kaputte", () => {
    const ok = new Uint8Array([...head, ...body]);
    expect(Array.from(stripJpegMetadata(ok)!)).toEqual(Array.from(ok));
    expect(stripJpegMetadata(new Uint8Array([...head, ...exif.slice(0, 10)]))).toBeNull();
  });
});

describe("KI-Verbrauch", () => {
  const nb = (t: string) => t.replace(/\u00a0/g, " ");
  it("formatiert Mikro-USD deutsch", () => {
    expect(nb(usd(3_420_000))).toBe("3,42 $");
    expect(nb(usd(0))).toBe("0,00 $");
    expect(nb(usd(4_200))).toBe("0,0042 $");
    expect(nb(usd(20_000_000))).toBe("20,00 $");
    expect(percent(0.836)).toBe("84 %");
    expect(monthName("2026-12")).toBe("Dezember");
  });
  it("liest und schreibt die Preistabelle", () => {
    const t = { checked_on: "2026-12-05", models: { "claude-haiku-5-5": { input: 0.1, output: 0.5, long_above: 100000, long_input: 0.5, long_output: 2.5 } } };
    const rows = priceRows(t);
    expect(rows[0]).toEqual({ model: "claude-haiku-5-5", input: "0,1", output: "0,5", long_above: "100000", long_input: "0,5", long_output: "2,5" });
    expect(parsePriceRows(rows)).toEqual({ models: t.models });
    expect(parsePriceRows([{ model: "claude-sonnet-5-5", input: "2", output: "10", long_above: "", long_input: "", long_output: "" }]))
      .toEqual({ models: { "claude-sonnet-5-5": { input: 2, output: 10 } } });
  });
  it("lehnt ungültige Zeilen ab", () => {
    const row = { model: "claude-sonnet-5-5", input: "2", output: "10", long_above: "", long_input: "", long_output: "" };
    expect("error" in parsePriceRows([{ ...row, model: "Claude Sonnet" }])).toBe(true);
    expect("error" in parsePriceRows([{ ...row, input: "abc" }])).toBe(true);
    expect("error" in parsePriceRows([{ ...row, long_above: "100000" }])).toBe(true);
    expect("error" in parsePriceRows([row, row])).toBe(true);
    expect(parsePriceRows([{ ...row, model: "", input: "", output: "" }])).toEqual({ models: {} });
  });
});

describe("auraFormText", () => {
  it("liefert je Stufe den Spruch, Grenzen eingeschlossen", () => {
    expect(auraFormText(0)).toBe("Aura im Keller");
    expect(auraFormText(24)).toBe("Aura im Keller");
    expect(auraFormText(25)).toBe("Aura lädt …");
    expect(auraFormText(49)).toBe("Aura lädt …");
    expect(auraFormText(50)).toBe("Solide Aura");
    expect(auraFormText(79)).toBe("Solide Aura");
    expect(auraFormText(80)).toBe("Max Aura ✨");
    expect(auraFormText(100)).toBe("Max Aura ✨");
  });
  it("Stufen sind aufsteigend und beginnen bei 0", () => {
    expect(AURA_FORM_LEVELS[0].from).toBe(0);
    for (let i = 1; i < AURA_FORM_LEVELS.length; i++) expect(AURA_FORM_LEVELS[i].from).toBeGreaterThan(AURA_FORM_LEVELS[i - 1].from);
  });
  it("keine Verlust- oder Schimpfwörter", () => {
    for (const l of AURA_FORM_LEVELS) expect(l.text).not.toMatch(/verlor|verpasst|weg|abgezogen|schlecht|faul/i);
  });
});

describe("Hier hängt’s gerade (Elternübersicht)", () => {
  const row = (session_id: string, topic: string, status: HelpRow["status"], created_at: string, subject = "Mathe"): HelpRow =>
    ({ child_id: "k", session_id, date: created_at.slice(0, 10), subject, topic, status, created_at });
  it("fasst gleiche Themen zusammen, zählt, zeigt das jüngste Ergebnis und verlinkt die jüngste Einheit", () => {
    const s = stuckSummary([
      row("a", "Brüche kürzen", "parents", "2026-11-30T10:00:00Z"),
      row("b", "Kürzen von Brüchen", "understood", "2026-12-03T10:00:00Z"),
      row("c", "Simple Past", "explaining", "2026-12-01T10:00:00Z", "Englisch"),
    ]);
    expect(s).toEqual([
      { subject: "Mathe", topic: "Kürzen von Brüchen", times: 2, last_date: "2026-12-03", outcome: "understood", session_id: "b" },
      { subject: "Englisch", topic: "Simple Past", times: 1, last_date: "2026-12-01", outcome: "open", session_id: "c" },
    ]);
  });
  it("trennt gleiche Themen in verschiedenen Fächern und kommt ohne Daten aus", () => {
    expect(stuckSummary([])).toEqual([]);
    expect(stuckSummary([row("a", "Wortarten", "parents", "2026-12-01T10:00:00Z", "Deutsch"), row("b", "Wortarten", "parents", "2026-12-02T10:00:00Z", "Englisch")]).length).toBe(2);
  });
});

describe("E-Mail-Empfänger", () => {
  it("liest Listen mit Komma, Semikolon oder Leerzeichen, meldet Ungültiges", () => {
    expect(parseEmails("Eltern-A@Example.com; eltern-b@example.com eltern-a@example.com")).toEqual({ emails: ["eltern-a@example.com", "eltern-b@example.com"], invalid: [] });
    expect(parseEmails("x@y.de, kaputt")).toEqual({ emails: ["x@y.de"], invalid: ["kaputt"] });
    expect(parseEmails("")).toEqual({ emails: [], invalid: [] });
    expect(MAX_RECIPIENTS).toBe(5);
  });
});

describe("Notizblock (scratch.ts)", () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  it("bleibt pro Einheit und Aufgabe gespeichert (auch nach Neuladen)", () => {
    const store = mem();
    let s = addStroke(EMPTY, { tool: "pen", points: [[10, 10], [20, 30]] });
    saveScratch("s1", 2, s, store);
    expect(loadScratch("s1", 2, store).strokes).toHaveLength(1);
    expect(loadScratch("s1", 3, store).strokes).toHaveLength(0);
    expect(loadScratch("s2", 2, store).strokes).toHaveLength(0);
    s = undo(s);
    expect(s.strokes).toHaveLength(0);
    expect(s.version).toBe(2);
  });
  it("Tinte erkennen: nur Radierer zählt nicht", () => {
    expect(hasInk(EMPTY)).toBe(false);
    expect(hasInk(addStroke(EMPTY, { tool: "eraser", points: [[1, 1]] }))).toBe(false);
    expect(hasInk(addStroke(EMPTY, { tool: "pen", points: [[1, 1]] }))).toBe(true);
    expect(hasInk(clear(addStroke(EMPTY, { tool: "pen", points: [[1, 1]] })))).toBe(false);
  });
  it("logische Koordinaten: gleiche Zeichnung bei jeder Breite", () => {
    expect(toLogical(195, 100, 390)).toEqual([500, 256.4]);
    expect(toLogical(500, 100, 1000)).toEqual([500, 100]);
    expect(clampHeight(10)).toBe(400);
    expect(clampHeight(99999)).toBe(4000);
    expect(inkBottom(addStroke(EMPTY, { tool: "pen", points: [[1, 5], [2, 250]] }))).toBe(250);
  });
  it("kaputter Speicher → leerer Block", () => {
    expect(loadScratch("x", 1, { getItem: () => "{kaputt" }).strokes).toEqual([]);
  });
});

describe("Lob nach richtiger Antwort", () => {
  it("wechselt ab, nie zweimal dasselbe hintereinander", () => {
    for (let i = 0; i < 20; i++) expect(praiseFor(i)).not.toBe(praiseFor(i + 1));
    expect(PRAISE.length).toBeGreaterThanOrEqual(6);
  });
});

import { auraRulesPreview, manualLine, manualSaved, weeklyAura } from "./wording";
describe("Aura-Regeln und Nachträge", () => {
  const r = { stars_per_unit: 10, stars_other: null, stars_exam_bonus: 5, stars_week_goal: 20, stars_blitz_per_correct: 2, week_goal_days: 5, stars_extra_round: 10 };
  it("Wochenvorschau bei 5 Lerntagen: 5 × Lerntag + Wochenziel, Blitzrunde getrennt", () => {
    expect(weeklyAura(r)).toEqual({ base: 70, blitzMax: 50 });
    expect(auraRulesPreview(r)).toBe("So viel Aura gibt es ungefähr pro Woche bei 5 Lerntagen: 70 Aura, mit Blitzrunden bis zu 120.");
    // Wochenziel mit 6 Tagen ist bei 5 Lerntagen nicht erreicht; ohne Blitz-Aura kein Zusatz
    expect(auraRulesPreview({ ...r, week_goal_days: 6, stars_blitz_per_correct: 0 })).toBe("So viel Aura gibt es ungefähr pro Woche bei 5 Lerntagen: 50 Aura.");
  });
  it("Zeile im Aura-Verlauf des Kindes", () => {
    expect(manualLine(30, "Papa", "Nachhilfe")).toBe("+30 Aura – von Papa nachgetragen: Nachhilfe");
    expect(manualLine(5, "", "Referat")).toBe("+5 Aura – von deinen Eltern nachgetragen: Referat");
  });
  it("Bestätigung für die Eltern", () => {
    expect(manualSaved(30, "added")).toBe("Nachgetragen: +30 Aura ✨. Der Tag zählt jetzt als Lerntag.");
    expect(manualSaved(30, "already")).toContain("zählte schon");
    expect(manualSaved(30, "no")).toBe("Nachgetragen: +30 Aura ✨.");
  });
});

import { taskOutcome } from "./taskOutcome";
import { attemptsLeft, OUTCOME_LABEL, WRONG, wrongFor } from "./wording";
describe("Falsche Antworten und Markierung", () => {
  it("kurze Meldungen ohne Erklärung, abwechselnd", () => {
    expect(WRONG.length).toBeGreaterThanOrEqual(3);
    expect(wrongFor(0)).toBe("Das stimmt leider noch nicht.");
    expect(wrongFor(1)).not.toBe(wrongFor(0));
    expect(WRONG.every((w) => w.split(" ").length <= 6)).toBe(true);
    expect(attemptsLeft(1)).toBe("Noch 1 Versuch.");
    expect(attemptsLeft(2)).toBe("Noch 2 Versuche.");
  });
  it("Markierung: richtig, mit Tipp, mit Erklärung, Lösung angesehen", () => {
    const base = { correct_1: null, correct_2: null, correct_3: null, hint_shown: false, tips: [] as unknown[], revealed_at: null };
    expect(taskOutcome({ ...base, correct_1: true }, false)).toBe("ok");
    expect(taskOutcome({ ...base, correct_1: false, correct_2: true, tips: ["x"] }, false)).toBe("tip");
    expect(taskOutcome({ ...base, correct_1: false, correct_2: true }, true)).toBe("help");
    expect(taskOutcome({ ...base, correct_1: false, revealed_at: "2026-12-10T10:00:00Z" }, false)).toBe("revealed");
    expect(taskOutcome({ ...base, correct_1: false, correct_2: false }, false)).toBe(null);
    expect(OUTCOME_LABEL.revealed).toBe("Lösung angesehen");
  });
});

import { API_LEVEL, reloadAllowed } from "./version";
describe("Versionsabgleich", () => {
  it("lädt höchstens einmal pro Minute neu (keine Schleife)", () => {
    expect(reloadAllowed(null, 1000)).toBe(true);
    expect(reloadAllowed(1000, 30_000)).toBe(false);
    expect(reloadAllowed(1000, 62_000)).toBe(true);
    expect(API_LEVEL).toBeGreaterThanOrEqual(2);
  });
});

import { clearDraft, loadDraft, saveDraft } from "./drafts";
import { checkOnReturn, shouldApply } from "./version";
describe("Entwürfe (angefangene Eingaben)", () => {
  it("speichert, lädt und löscht; leerer Text wird nicht gespeichert", () => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    saveDraft("answer:s1:3", "She was", store);
    expect(loadDraft("answer:s1:3", store)).toBe("She was");
    saveDraft("answer:s1:3", "  ", store);
    expect(loadDraft("answer:s1:3", store)).toBe("");
    saveDraft("summary:s1", "Ich habe gelernt", store);
    clearDraft("summary:s1", store);
    expect(loadDraft("summary:s1", store)).toBe("");
  });
});
describe("Updates ohne Unterbrechung", () => {
  it("nie während einer Einheit, sonst sofort", () => {
    expect(shouldApply({ waiting: true, unitActive: false, applying: false })).toBe(true);
    expect(shouldApply({ waiting: true, unitActive: true, applying: false })).toBe(false);
    expect(shouldApply({ waiting: false, unitActive: false, applying: false })).toBe(false);
    expect(shouldApply({ waiting: true, unitActive: false, applying: true })).toBe(false);
  });
  it("beim Zurückkehren nach mehr als 30 Minuten prüfen", () => {
    expect(checkOnReturn(null, 1000)).toBe(false);
    expect(checkOnReturn(0, 29 * 60_000)).toBe(false);
    expect(checkOnReturn(0, 31 * 60_000)).toBe(true);
  });
});
