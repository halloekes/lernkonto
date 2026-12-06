import { assertEquals } from "jsr:@std/assert@1";
import { todayState } from "./today_state.ts";

Deno.test("Heute: geschafft geht vor allem anderen", () => {
  assertEquals(todayState({ doneToday: true, openSession: true, schoolDay: true }), "done");
  assertEquals(todayState({ doneToday: true, openSession: false, schoolDay: false }), "done");
});

Deno.test("Heute: angefangen, aber nicht fertig – auch an schulfreien Tagen", () => {
  assertEquals(todayState({ doneToday: false, openSession: true, schoolDay: true }), "started");
  assertEquals(todayState({ doneToday: false, openSession: true, schoolDay: false }), "started");
});

Deno.test("Heute: noch nichts gemacht – Schultag oder schulfrei", () => {
  assertEquals(todayState({ doneToday: false, openSession: false, schoolDay: true }), "none");
  assertEquals(todayState({ doneToday: false, openSession: false, schoolDay: false }), "free");
});
