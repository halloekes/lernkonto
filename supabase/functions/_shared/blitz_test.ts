// Blitzrunde: eigene Fehler wiederholen; der Server zählt selbst.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { buildQuestion, countCorrect, pickTasks, shuffle, type BlitzTask } from "./blitz.ts";

const t = (id: string, correct_1: boolean | null): BlitzTask => ({ id, question: `Frage ${id}`, solution: `Lösung ${id}`, correct_1 });
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

Deno.test("Auswahl: Aufgaben mit Fehler im ersten Versuch zuerst, dann der Rest, höchstens 5", () => {
  const tasks = [t("a", true), t("b", false), t("c", null), t("d", false), t("e", true), t("f", true), t("g", false)];
  const picked = pickTasks(tasks, 5, rnd);
  assertEquals(picked.length, 5);
  assertEquals(new Set(picked.slice(0, 3).map((x) => x.id)), new Set(["b", "d", "g"]));
  assertEquals(new Set(picked.map((x) => x.id)).size, 5);
  assertEquals(pickTasks([t("a", true)], 5, rnd).length, 1);
});

Deno.test("Frage: richtige plus drei falsche, gemischt; Dubletten und Leeres raus; zu wenig → null", () => {
  const q = buildQuestion(t("a", false), " 5 ", ["4", "5", "", "6", "7", "8"], rnd)!;
  assertEquals(q.options.length, 4);
  assertEquals(q.options[q.correct], "5");
  assertEquals(new Set(q.options), new Set(["5", "4", "6", "7"]));
  assertEquals(buildQuestion(t("a", false), "5", ["5", "4", "4"], rnd), null);
  assertEquals(buildQuestion(t("a", false), "", ["1", "2", "3"], rnd), null);
});

Deno.test("Zählen: nur exakte Treffer, fehlende oder unsinnige Antworten zählen nicht", () => {
  const qs = [{ correct: 0 }, { correct: 2 }, { correct: 3 }, { correct: 1 }, { correct: 0 }];
  assertEquals(countCorrect(qs, [0, 2, 1, null, "0"]), 2);
  assertEquals(countCorrect(qs, "alles"), 0);
  assertEquals(countCorrect(qs, [0, 2, 3, 1, 0, 0, 0]), 5);
});

Deno.test("Mischen behält alle Elemente", () => {
  const s = shuffle([1, 2, 3, 4, 5], rnd);
  assertEquals([...s].sort(), [1, 2, 3, 4, 5]);
  assert(s.length === 5);
});
