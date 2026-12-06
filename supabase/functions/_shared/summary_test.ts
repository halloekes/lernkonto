import { assert, assertEquals } from "jsr:@std/assert@1";
import { decide, isExcuse, MIN_WORDS, precheck, SUMMARY_RULES, wordCount } from "./summary.ts";
import { SUMMARY_ACCEPTED } from "./wording.ts";

const EXAMPLE = "Ich habe verstanden, dass man bei Addition und Multiplikation die Summanden und Faktoren verschieben kann";

Deno.test("Beispiel aus der Praxis kommt durch die Vorprüfung", () => {
  assertEquals(precheck(EXAMPLE), null);
  assertEquals(decide(1, { ok: true, unsinn: false, kommentar: "Genau, das ist das Vertauschungsgesetz!" }).ok, true);
});

Deno.test("Mindestlänge: 3 Wörter genügen", () => {
  assertEquals(MIN_WORDS, 3);
  assertEquals(precheck("Brüche kürzen geht"), null);
  assertEquals(precheck("Brüche kürzen"), "short");
  assertEquals(wordCount("  Plus  ist  leicht – ja "), 4);
});

Deno.test("Ausreden und Gekritzel werden ohne KI abgefangen", () => {
  for (const s of ["weiß nicht", "Ich weiß es nicht.", "keine Ahnung", "weiß nicht, keine Ahnung, ehrlich", "nix", "egal", "", "   ", "aaaaaa", "qwrtz xcvbn", "?????"]) {
    assert(isExcuse(s), s);
  }
  for (const s of [EXAMPLE, "Ich weiß jetzt, wie man kürzt", "Man teilt oben und unten durch die gleiche Zahl", "Ich weiß nicht genau warum, aber man darf die Zahlen tauschen"]) {
    assert(!isExcuse(s), s);
  }
});

Deno.test("Prompt: im Zweifel ok, keine Forderungen nach Fachbegriffen oder Vollständigkeit", () => {
  assert(SUMMARY_RULES.includes("Im Zweifel ok = true"));
  assert(SUMMARY_RULES.includes("Verlange keine Fachbegriffe, keine Vollständigkeit"));
  assert(SUMMARY_RULES.includes("nie als Aufforderung, nochmal zu schreiben"));
});

Deno.test("Zweiter Versuch wird akzeptiert, wenn er kein Unsinn ist – kein drittes Nachbessern", () => {
  assertEquals(decide(1, { ok: false, unsinn: false, kommentar: "Ein, zwei Sätze zum Thema reichen." }).ok, false);
  assertEquals(decide(2, { ok: false, unsinn: false, kommentar: "Noch was?" }), { ok: true, kommentar: SUMMARY_ACCEPTED });
  assertEquals(decide(3, { ok: false, unsinn: false, kommentar: "x" }).ok, true);
  assertEquals(decide(2, { ok: false, unsinn: true, kommentar: "Schreib was zum Thema." }).ok, false);
});
