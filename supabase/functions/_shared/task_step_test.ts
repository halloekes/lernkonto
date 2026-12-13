import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  allDone, attemptLines, attemptOf, canTip, CHECK_RULES, extraOffer, extraTaskCount, finishedBatches, hasRealAttempt, lastBatch, mistakeTasks, REVEAL_RULES, currentIdx, isDone, leaksResult, nextAfter, outcomeOf, publicTask, resultOf, tasksFor,
  TIP_RULES, tipsUsed, type StepTask,
} from "./task_step.ts";
import type { HelpStatus } from "./help.ts";

const SOL = "1. Starte bei 2.\n2. Zähl 3 weiter: 3, 4, 5.\nErgebnis: 5";
const t = (o: Partial<StepTask>): StepTask => ({
  idx: 1, question: "Was ist 2 + 3?", hint: "Zähl weiter.", solution: SOL,
  answer_1: null, correct_1: null, comment_1: null, answer_2: null, correct_2: null, comment_2: null,
  answer_3: null, correct_3: null, comment_3: null, hint_shown: false, tips: [], revealed_at: null, reveal_reason: null, ...o,
});
const TIP = { text: "Fang bei der größeren Zahl an.", at: "2026-12-10T10:00:00Z" };
const NOW = "2026-12-10T10:05:00Z";

Deno.test("höchstens 3 Versuche pro Aufgabe", () => {
  assertEquals(attemptOf(t({})), 1);
  assertEquals(attemptOf(t({ correct_1: false })), 2);
  assertEquals(attemptOf(t({ correct_1: false, correct_2: false })), 3);
  assertEquals(attemptOf(t({ correct_1: false, correct_2: false, correct_3: false, revealed_at: NOW, reveal_reason: "auto" })), null);
  assertEquals(attemptOf(t({ correct_1: true })), null);
  assertEquals(attemptOf(t({ correct_1: false, revealed_at: NOW, reveal_reason: "button" })), null);
});

Deno.test("falsch → Knöpfe (gleiche Aufgabe nochmal), 3. falsch → Lösungsweg, keine automatische Hilfe oder Folgeaufgabe", () => {
  assertEquals(nextAfter(1, true), "next");
  assertEquals(nextAfter(1, false), "retry");
  assertEquals(nextAfter(2, false), "retry");
  assertEquals(nextAfter(3, false), "revealed");
  assertEquals(nextAfter(3, true), "next");
  // die aktuelle Aufgabe bleibt dieselbe, solange sie offen ist
  const list = [t({ idx: 1, correct_1: true }), t({ idx: 2, correct_1: false, correct_2: false }), t({ idx: 3 })];
  assertEquals(currentIdx(list), 2);
  assertEquals(currentIdx([t({ idx: 2 }), t({ idx: 1, correct_1: true })]), 2);
});

Deno.test("Tipps: nur nach einem falschen Versuch, einer pro Fehlversuch, höchstens 2 (mit „Tipp zeigen“)", () => {
  assert(!canTip(t({})));
  assert(canTip(t({ correct_1: false })));
  assert(!canTip(t({ correct_1: false, tips: [TIP] })), "ein Tipp pro falschem Versuch");
  assert(canTip(t({ correct_1: false, correct_2: false, tips: [TIP] })));
  assert(!canTip(t({ correct_1: false, correct_2: false, tips: [TIP, TIP] })), "höchstens 2");
  assert(!canTip(t({ correct_1: false, correct_2: false, hint_shown: true, tips: [TIP] })), "„Tipp zeigen“ zählt mit");
  assert(!canTip(t({ correct_1: false, revealed_at: NOW, reveal_reason: "button" })));
  assertEquals(tipsUsed(t({ hint_shown: true, tips: [TIP] })), 2);
});

Deno.test("Musterlösung erst nach Knopf bzw. letztem Versuch", () => {
  assertEquals(publicTask(t({}), null).solution, undefined);
  assertEquals(publicTask(t({ correct_1: false, correct_2: false }), null).solution, undefined);
  assertEquals(publicTask(t({ correct_1: true }), null).solution, undefined);
  assertEquals(publicTask(t({ correct_1: false, revealed_at: NOW, reveal_reason: "button" }), null).solution, SOL);
  assertEquals(publicTask(t({ correct_1: false, correct_2: false, correct_3: false, revealed_at: NOW, reveal_reason: "auto" }), null).solution, SOL);
  // Kommentar zu falschen Antworten gibt es nicht; Tipps nur als Text
  const p = publicTask(t({ correct_1: false, comment_1: "", tips: [TIP] }), null);
  assertEquals(p.comment, null);
  assertEquals(p.tips, [TIP.text]);
});

Deno.test("Markierung: richtig, mit Tipp, mit Erklärung, Lösung angesehen", () => {
  assertEquals(outcomeOf(t({ correct_1: true }), null), "ok");
  assertEquals(outcomeOf(t({ correct_1: false, correct_2: true }), null), "ok");
  assertEquals(outcomeOf(t({ correct_1: false, correct_2: true, tips: [TIP] }), null), "tip");
  assertEquals(outcomeOf(t({ hint_shown: true, correct_1: true }), null), "tip");
  assertEquals(outcomeOf(t({ correct_1: false, correct_2: true, tips: [TIP] }), "understood"), "help");
  assertEquals(outcomeOf(t({ correct_1: false, revealed_at: NOW, reveal_reason: "button" }), null), "revealed");
  assertEquals(outcomeOf(t({ correct_1: false, correct_2: false, correct_3: false, revealed_at: NOW, reveal_reason: "auto" }), null), "revealed");
  assertEquals(outcomeOf(t({ correct_1: false }), null), null);
});

Deno.test("Einheit fertig: alle gelöst oder aufgedeckt, keine Erklärung offen", () => {
  const solved = t({ idx: 1, correct_1: true });
  const shown = t({ idx: 2, correct_1: false, revealed_at: NOW, reveal_reason: "button" });
  assert(allDone([solved, shown], new Map()));
  assert(!allDone([solved, t({ idx: 2, correct_1: false })], new Map()));
  assert(!allDone([solved, shown], new Map<number, HelpStatus>([[2, "explaining"]])), "Erklärung nach dem Lösungsweg läuft noch");
  assert(allDone([solved, shown], new Map<number, HelpStatus>([[2, "understood"]])));
  assert(isDone(shown) && !isDone(t({})));
});

Deno.test("Ergebnis aus dem Lösungsweg", () => {
  assertEquals(resultOf(SOL), "5");
  assertEquals(resultOf("2 + 3 = 5"), "5");
  assertEquals(resultOf("1. Signalwort „yesterday“ → Simple Past\nErgebnis: went"), "went");
  assertEquals(resultOf("5, weil man weiterzählt"), "5, weil man weiterzählt");
});

Deno.test("Tipp verrät kein Ergebnis (Prüfung auf dem Server)", () => {
  assert(leaksResult("Das Ergebnis ist 5.", SOL));
  assert(leaksResult("Es kommt 5 raus", "Ergebnis: 5"));
  assert(leaksResult("Die richtige Form ist went.", "1. yesterday → Simple Past\nErgebnis: went"));
  assert(leaksResult("Probier mal 0,5", "Ergebnis: 0.5"));
  assert(!leaksResult("Fang bei der größeren Zahl an und zähl weiter.", SOL));
  assert(!leaksResult("Zähl von 2 aus 3 Schritte weiter.", SOL));
  assert(!leaksResult("Denk an die Zeitform.", "1. yesterday → Simple Past\nErgebnis: went"));
  assert(!leaksResult("Das ist 15 nicht.", SOL), "15 ist nicht 5");
});

Deno.test("Prompts: Tipp ohne Ergebnis, Prüfen ohne Erklärung bei falsch", () => {
  const p1 = TIP_RULES(1);
  assert(p1.includes("Genau EIN kurzer Hinweis") && p1.includes("NIE das Ergebnis") && !p1.includes("zweite Tipp"));
  assert(TIP_RULES(2).includes("zweite Tipp") && TIP_RULES(2).includes("trotzdem nicht das Ergebnis"));
  const c = CHECK_RULES(2, false, false);
  assert(c.includes("Versuch 2 von 3") && c.includes("Bei falsch: „kommentar“ und „hinweis“ leer lassen"));
});

Deno.test("Aufgaben pro Einheit einstellbar (3–10, Standard 4, Prüfungsmodus +2 bis höchstens 10)", () => {
  assertEquals(tasksFor(4, false), 4);
  assertEquals(tasksFor(5, false), 5);
  assertEquals(tasksFor(5, true), 7);
  assertEquals(tasksFor(10, true), 10);
  assertEquals(tasksFor(null, false), 4);
  assertEquals(tasksFor(2, false), 4);
});

import { completeGate, firstOpen } from "./task_step.ts";

Deno.test("Abschluss: alte App hielt Aufgabe nach dem 2. Fehlversuch für erledigt – Server sagt, welche noch offen ist", () => {
  // genau der Fall vom 10.12.2026: Aufgabe 5 zweimal falsch, kein 3. Versuch, kein Lösungsweg
  const list = [t({ idx: 4, correct_1: false, correct_2: true }), t({ idx: 5, correct_1: false, correct_2: false }), t({ idx: 6, correct_1: true })];
  assertEquals(completeGate("started", list, new Map()), { ok: false, openIdx: 5 });
  assertEquals(firstOpen(list, new Map()), 5);
});

Deno.test("Abschluss: alles erledigt, Status aber noch „started“ → selbst nachziehen", () => {
  const list = [t({ idx: 1, correct_1: true }), t({ idx: 2, correct_1: false, revealed_at: NOW, reveal_reason: "button" })];
  assertEquals(completeGate("started", list, new Map()), { ok: true, heal: true });
  assertEquals(completeGate("tasks_done", list, new Map()), { ok: true, heal: false });
  // Erklärung läuft noch → offen
  assertEquals(completeGate("started", list, new Map<number, HelpStatus>([[2, "explaining"]])), { ok: false, openIdx: 2 });
  // ohne Aufgaben nicht abschließbar
  assertEquals(completeGate("started", [], new Map()), { ok: false, openIdx: null });
});

Deno.test("Tipp und Lösungsweg: die tatsächlichen Versuche des Kindes gehen in den Prompt", () => {
  const task = t({ answer_1: "She were not in the kitchen", correct_1: false, answer_2: "She are not", correct_2: false });
  const lines = attemptLines(task, (s) => `<kind>${s}</kind>`);
  assertEquals(lines, [
    "1. Versuch des Kindes (falsch): <kind>She were not in the kitchen</kind>",
    "2. Versuch des Kindes (falsch): <kind>She are not</kind>",
  ]);
  assert(hasRealAttempt(task));
  assert(!hasRealAttempt(t({ answer_1: "keine Ahnung", correct_1: false })));
  assert(!hasRealAttempt(t({})));
  // Regeln verlangen den Bezug auf die eigenen Antworten, mit dem Beispiel aus dem Auftrag
  assert(REVEAL_RULES.includes("tatsächlichen Fehler") && REVEAL_RULES.includes("Bei ‚she‘ heißt es was, nicht were.") && REVEAL_RULES.includes("nie didn't"));
  assert(TIP_RULES(1).includes("tatsächlichen Antworten des Kindes") && TIP_RULES(1).includes("nicht auf allgemeine Fehler"));
});

Deno.test("Extra-Schwünge: höchstens 3, Angebot erst wenn alles erledigt, nicht nach „Nein“", () => {
  assert(extraOffer({ status: "tasks_done", extra_rounds: 0, extra_declined: false }, true));
  assert(!extraOffer({ status: "tasks_done", extra_rounds: 0, extra_declined: false }, false));
  assert(extraOffer({ status: "tasks_done", extra_rounds: 2 }, true));
  assert(!extraOffer({ status: "tasks_done", extra_rounds: 3 }, true));
  assert(!extraOffer({ status: "tasks_done", extra_rounds: 1, extra_declined: true }, true));
  assert(!extraOffer({ status: "completed", extra_rounds: 0 }, true));
  assertEquals(extraTaskCount(4), 3);
  assertEquals(extraTaskCount(null), 3);
  assertEquals(extraTaskCount(6), 4);
});

Deno.test("Extra-Schwünge: Aura erst, wenn ALLE Aufgaben des Schwungs bearbeitet sind", () => {
  const help = new Map<number, HelpStatus>();
  const base = [t({ idx: 1, correct_1: true }), t({ idx: 2, correct_1: false, revealed_at: NOW, reveal_reason: "button" })];
  const r1 = [t({ idx: 3, batch: 1, correct_1: true }), t({ idx: 4, batch: 1 }), t({ idx: 5, batch: 1 })];
  assertEquals(finishedBatches([...base, ...r1], help), []);
  const r1done = [t({ idx: 3, batch: 1, correct_1: true }), t({ idx: 4, batch: 1, correct_1: false, correct_2: true }), t({ idx: 5, batch: 1, revealed_at: NOW, reveal_reason: "button" })];
  assertEquals(finishedBatches([...base, ...r1done], help), [1]);
  // offene Erklärung: Schwung zählt noch nicht als abgeschlossen
  assertEquals(finishedBatches([...base, ...r1done], new Map([[4, "explaining" as HelpStatus]])), []);
  assertEquals(lastBatch([...base, ...r1done]), 1);
  assertEquals(lastBatch(base), 0);
  // für den nächsten Schwung: Aufgaben mit Fehlern (auch „Keine Ahnung“ ohne Versuch)
  assertEquals(mistakeTasks([...base, ...r1done]).map((x) => x.idx), [2, 4, 5]);
});
