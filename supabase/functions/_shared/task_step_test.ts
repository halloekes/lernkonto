import { assert, assertEquals } from "jsr:@std/assert@1";
import { attemptOf, currentIdx, needsHelp, nextAfter, publicTask, solutionVisible, type StepTask } from "./task_step.ts";

const t = (o: Partial<StepTask>): StepTask => ({
  idx: 1, question: "1 + 1?", hint: "zähl", solution: "2, weil eins plus eins", answer_1: null, correct_1: null, comment_1: null,
  answer_2: null, correct_2: null, comment_2: null, hint_shown: false, ...o,
});

Deno.test("Versuche pro Aufgabe", () => {
  assertEquals(attemptOf(t({})), 1);
  assertEquals(attemptOf(t({ correct_1: false })), 2);
  assertEquals(attemptOf(t({ correct_1: true })), null);
  assertEquals(attemptOf(t({ correct_1: false, correct_2: false })), null);
});

Deno.test("aktuelle Aufgabe = erste offene; Fortsetzen nach Neuladen", () => {
  const list = [t({ idx: 1, correct_1: true }), t({ idx: 2, correct_1: false }), t({ idx: 3 })];
  assertEquals(currentIdx(list), 2);
  assertEquals(currentIdx([t({ idx: 2 }), t({ idx: 1, correct_1: true })]), 2);
  assertEquals(currentIdx([t({ idx: 1, correct_1: true })]), null);
});

Deno.test("Ablauf: richtig → weiter, 1. falsch → nochmal, 2. falsch oder festgesteckt → Hilfe", () => {
  assertEquals(nextAfter(1, true, false), "next");
  assertEquals(nextAfter(1, false, false), "retry");
  assertEquals(nextAfter(2, false, false), "help");
  assertEquals(nextAfter(2, true, false), "next");
  assertEquals(nextAfter(1, false, true), "help");
});

Deno.test("Musterlösung erst nach dem letzten Versuch der Aufgabe", () => {
  assert(!solutionVisible(t({}), null));
  assert(!solutionVisible(t({ correct_1: false }), null)); // erster Versuch falsch: noch nicht
  assert(!solutionVisible(t({ correct_1: true }), null)); // gleich richtig: nicht nötig
  assert(solutionVisible(t({ correct_1: false, correct_2: true }), null)); // zweiter Versuch richtig
  // zweiter Versuch falsch: erst nach der Hilfe
  assert(!solutionVisible(t({ correct_1: false, correct_2: false }), null));
  assert(!solutionVisible(t({ correct_1: false, correct_2: false }), "explaining"));
  assert(!solutionVisible(t({ correct_1: false, correct_2: false }), "checking"));
  assert(solutionVisible(t({ correct_1: false, correct_2: true }), "understood"));
  assert(solutionVisible(t({ correct_1: false, correct_2: false }), "parents"));
  assertEquals(publicTask(t({ correct_1: false }), null).solution, undefined);
  assertEquals(publicTask(t({ correct_1: false, correct_2: false }), "parents").solution, "2, weil eins plus eins");
});

Deno.test("Hilfe steht an: zweiter Versuch falsch oder festgesteckt, bis die Hilfe fertig ist", () => {
  assert(needsHelp(t({ correct_1: false, correct_2: false }), null));
  assert(needsHelp(t({ correct_1: false, answer_1: "keine Ahnung" }), null));
  assert(!needsHelp(t({ correct_1: false, answer_1: "3" }), null)); // normaler zweiter Versuch
  assert(needsHelp(t({}), "explaining")); // „Versteh ich nicht“ vor dem ersten Versuch
  assert(!needsHelp(t({ correct_1: false, correct_2: false }), "parents"));
  assert(!needsHelp(t({ correct_1: true }), null));
});
