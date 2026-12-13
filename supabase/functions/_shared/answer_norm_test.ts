import { assert, assertEquals } from "jsr:@std/assert@1";
import { canonical, differsInForm, normalizeApostrophes, sameAnswer } from "./answer_norm.ts";
import { CHECK_RULES } from "./task_step.ts";

const SOL = "She wasn't in the kitchen.";

Deno.test("Apostrophe: alle Varianten werden gleich", () => {
  for (const a of ["’", "‘", "`", "´", "'", "ʼ"]) assertEquals(normalizeApostrophes(`wasn${a}t`), "wasn't");
  assert(sameAnswer("She wasn’t in the kitchen", SOL));
  assert(sameAnswer("She wasn`t in the kitchen.", SOL));
  assert(sameAnswer("She wasn´t in the kitchen.", SOL));
});

Deno.test("Langform statt Kurzform ist richtig, mit Hinweis", () => {
  assert(sameAnswer("She was not in the kitchen", SOL));
  assert(differsInForm("She was not in the kitchen", SOL));
  assert(sameAnswer("They did not go home.", "They didn't go home."));
  assert(sameAnswer("I am not tired", "I'm not tired."));
  assert(sameAnswer("He cannot swim", "He can't swim."));
  assert(sameAnswer("We won't come", "We will not come."));
});

Deno.test("Apostroph an falscher Stelle (was'nt) ist richtig, mit Hinweis", () => {
  assert(sameAnswer("She was’nt in the kitchen", SOL));
  assert(differsInForm("She was’nt in the kitchen", SOL));
});

Deno.test("Groß-/Kleinschreibung und Satzpunkt: richtig, kein Hinweis", () => {
  assert(sameAnswer("she wasn't in the kitchen", SOL));
  assert(!differsInForm("she wasn't in the kitchen", SOL));
  assert(sameAnswer("SHE WASN'T IN THE KITCHEN!", SOL));
  assert(!differsInForm("  She wasn’t in the kitchen.  ", SOL));
});

Deno.test("Genau das Geprüfte falsch: bleibt falsch", () => {
  assert(!sameAnswer("She were not in the kitchen", SOL));
  assert(!sameAnswer("She weren't in the kitchen", SOL));
  assert(!sameAnswer("She isn't in the kitchen", SOL));
  assert(!sameAnswer("", SOL));
  assert(!sameAnswer("irgendwas", ""));
});

Deno.test("Zahlen und kurze Wörter bleiben unverändert", () => {
  assertEquals(canonical("8"), "8");
  assert(sameAnswer("8", "8"));
  assert(!sameAnswer("9", "8"));
  assert(sameAnswer("Haus", "haus."));
});

Deno.test("Prüf-Prompt: Grundsatz, Gleichwertiges, Hinweis, die drei Beispiele", () => {
  const p = CHECK_RULES(1, false, false);
  assert(p.includes("korrigieren ja, wegen Kleinigkeiten ablehnen nein"));
  assert(p.includes("wasn't = was not"));
  assert(p.includes("„hinweis“"));
  assert(p.includes("She was not in the kitchen"));
  assert(p.includes("She was'nt in the kitchen"));
  assert(p.includes("She were not in the kitchen"));
  assert(p.includes("nicht als „mit Tipp“") || p.includes("kein Punktabzug"));
});
