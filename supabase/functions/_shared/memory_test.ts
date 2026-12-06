import { assert, assertEquals } from "jsr:@std/assert@1";
import { buildMemory, MEMORY_MAX_PHOTOS, type PastSession, subjectKey, persistentRules } from "./memory.ts";

const s = (id: string, wrong: number, photos: number): PastSession => ({
  id,
  date: `2026-11-${id.padStart(2, "0")}`,
  struggle: `hing bei ${id}`,
  explanation: `Erklärung ${id}`,
  wrong: Array.from({ length: wrong }, (_, i) => ({ question: `Frage ${id}.${i}`, answer: "x", solution: "y" })),
  photos: Array.from({ length: photos }, (_, i) => `p/${id}-${i}.jpg`),
});

Deno.test("Gedächtnis: leer ohne frühere Einheiten", () => {
  assertEquals(buildMemory([]), { text: "", photoPaths: [] });
});

Deno.test("Gedächtnis: höchstens 6 Fotos, Einheiten mit Fehlern zuerst", () => {
  const m = buildMemory([s("20", 0, 3), s("15", 2, 2), s("10", 0, 3), s("5", 1, 4)]);
  assertEquals(m.photoPaths.length, MEMORY_MAX_PHOTOS);
  assertEquals(m.photoPaths, ["p/15-0.jpg", "p/15-1.jpg", "p/5-0.jpg", "p/5-1.jpg", "p/5-2.jpg", "p/5-3.jpg"]);
});

Deno.test("Gedächtnis: Text enthält Hänger, falsche Aufgaben mit Lösung, Kindertext markiert", () => {
  const m = buildMemory([s("15", 1, 0)]);
  assert(m.text.includes("<kind>hing bei 15</kind>"));
  assert(m.text.includes("Frage 15.0"));
  assert(m.text.includes("richtig: y"));
});

Deno.test("Gedächtnis: Text bleibt begrenzt", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ ...s(String(i + 1), 3, 0), explanation: "E".repeat(2000) }));
  assert(buildMemory(many).text.length <= 7000);
});

Deno.test("Fachnamen: Schreibweisen aus beste.schule und freier Wahl passen zusammen", () => {
  assertEquals(subjectKey("Geographie"), subjectKey("Geografie"));
  assertEquals(subjectKey("Mathe"), subjectKey("Mathematik"));
  assertEquals(subjectKey(" Physik "), subjectKey("physik"));
});

Deno.test("Wiederholte Schwierigkeiten: Zusatz für Erklärung und Aufgaben nur mit Themen", () => {
  assertEquals(persistentRules([]), "");
  const r = persistentRules(["Brüche kürzen", "Simple Past"]);
  assert(r.includes("„Brüche kürzen“") && r.includes("„Simple Past“") && r.includes("vorgerechneten"));
});
