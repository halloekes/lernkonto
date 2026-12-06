import { assert, assertEquals } from "jsr:@std/assert@1";
import { afterAgain, afterCheck, isStuckAnswer, MAX_EXPLANATIONS, persistentTopics, topicKey } from "./help.ts";

Deno.test("Feststecken erkennen: leer, Fragezeichen, keine Ahnung, versteh ich nicht", () => {
  for (const a of ["", "   ", "?", "???", "?!", "…", "keine Ahnung", "Keine ahnung.", "k.A.", "ka", "kp", "idk", "weiß nicht", "weiss nicht",
    "Versteh ich nicht", "ich versteh das nicht", "hab ich gar nicht verstanden", "check ich nicht", "hä?", "Hilfe", "keinen Plan", "egal"]) {
    assert(isStuckAnswer(a), `sollte feststecken: „${a}“`);
  }
});

Deno.test("Feststecken erkennen: Frust und Großbuchstaben", () => {
  for (const a of ["GRRR", "grrrr", "Argh", "boah nervt", "MANNO", "das ist so blöd", "keine Ahnung … GAR NICHT VERSTANDEN",
    "ICH CHECK DAS NICHT", "ICH WEISS ES NICHT!!!", "menno"]) {
    assert(isStuckAnswer(a), `sollte feststecken: „${a}“`);
  }
});

Deno.test("Echte Versuche sind kein Feststecken, auch kurze oder großgeschriebene", () => {
  for (const a of ["5", "3/4", "0,75", "NaCl", "H2O", "BERLIN", "went", "Paris", "x = 4", "Die Katze schläft.", "Fotosynthese",
    "ich glaube 12", "PARIS IST DIE HAUPTSTADT", "Erste Hilfe", "ka-bumm", "keiner", "Kanada", "nicht teilbar", "Es ist egal, ob man zuerst multipliziert oder addiert, das Ergebnis bleibt gleich"]) {
    assert(!isStuckAnswer(a), `kein Feststecken: „${a}“`);
  }
});

Deno.test("Ablauf: Nochmal-Knopf erklärt bis zu dreimal, dann an die Eltern", () => {
  assertEquals(MAX_EXPLANATIONS, 3);
  assertEquals(afterAgain(1), "explain");
  assertEquals(afterAgain(2), "explain");
  assertEquals(afterAgain(3), "parents");
});

Deno.test("Ablauf: Prüfaufgabe richtig → verstanden (auch nach der dritten Erklärung), falsch → neue Erklärung, nach der dritten an die Eltern", () => {
  assertEquals(afterCheck(1, true), "understood");
  assertEquals(afterCheck(3, true), "understood");
  assertEquals(afterCheck(1, false), "explain");
  assertEquals(afterCheck(2, false), "explain");
  assertEquals(afterCheck(3, false), "parents");
});

Deno.test("Themen vergleichen und wiederholtes Feststecken über mehrere Einheiten", () => {
  assertEquals(topicKey("Brüche kürzen"), topicKey("Kürzen von Brüchen"));
  assert(topicKey("Brüche kürzen") !== topicKey("Brüche erweitern"));
  assertEquals(topicKey(""), "");
  const rows = [
    { session_id: "a", topic: "Brüche kürzen", created_at: "2026-11-20T10:00:00Z" },
    { session_id: "a", topic: "Brüche kürzen", created_at: "2026-11-20T10:05:00Z" }, // gleiche Einheit zählt einmal
    { session_id: "b", topic: "Kürzen von Brüchen", created_at: "2026-11-27T10:00:00Z" },
    { session_id: "c", topic: "Simple Past", created_at: "2026-11-28T10:00:00Z" },
    { session_id: "d", topic: "", created_at: "2026-11-29T10:00:00Z" },
  ];
  assertEquals(persistentTopics(rows), ["Kürzen von Brüchen"]);
  assertEquals(persistentTopics(rows.slice(0, 2)), []);
  assertEquals(persistentTopics(rows, 1).length, 2);
});
