// Sicherheitsregeln im Prompt: bei Belastung zu Mama oder Papa ermutigen, keine Telefonnummern.
import { assert, assertStringIncludes } from "jsr:@std/assert@1";
import { SORGE_MESSAGE, systemPrompt } from "./ai.ts";

Deno.test("Belastung: Prompt ermutigt, mit Mama oder Papa zu reden, ohne Nummer gegen Kummer", () => {
  const p = systemPrompt(6, "", "SN");
  assertStringIncludes(p, "mit Mama oder Papa");
  assertStringIncludes(p, "jederzeit");
  assert(!/116\s?111|Kummer/i.test(p));
});

Deno.test("Belastung: Text an das Kind ohne Telefonnummer", () => {
  assertStringIncludes(SORGE_MESSAGE, "Mama oder Papa");
  assertStringIncludes(SORGE_MESSAGE, "jederzeit");
  assert(!/\d{3}\s?\d{3}|Kummer/i.test(SORGE_MESSAGE));
});

Deno.test("Bundesland kommt aus den Einstellungen", () => {
  assertStringIncludes(systemPrompt(8, "", "BY"), "in Bayern (Deutschland)");
  assertStringIncludes(systemPrompt(null, "", "XX"), "in Deutschland");
});
