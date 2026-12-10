import { assert, assertEquals } from "jsr:@std/assert@1";
import { limitMessage, parsePurpose, photoPrefix } from "./photo_limits.ts";

Deno.test("Zwecke getrennt: eigene Präfixe, keine Überschneidung", () => {
  assertEquals(photoPrefix({ kind: "material", round: null, taskIdx: null }), "material-");
  assertEquals(photoPrefix({ kind: "solution", round: 1, taskIdx: null }), "solution-r1-");
  assertEquals(photoPrefix({ kind: "solution", round: 1, taskIdx: 2 }), "solution-t2-a1-");
  assertEquals(photoPrefix({ kind: "scratch", round: 2, taskIdx: 3 }), "scratch-t3-a2-");
  assert(!"solution-t10-a1-1.jpg".startsWith(photoPrefix({ kind: "solution", round: 1, taskIdx: 1 })));
});

Deno.test("4 Rechenweg-Fotos gehen, auch wenn schon Stoff-Fotos da sind; Meldung nennt die echte Zahl", () => {
  const sol = { kind: "solution" as const, round: 1, taskIdx: 2 };
  // Stoff-Fotos zählen nicht mit: gezählt wird nur dieser Zweck
  for (let n = 0; n < 4; n++) assertEquals(limitMessage(sol, n), null);
  const msg = limitMessage(sol, 4)!;
  assert(msg.includes("schon 4 Fotos") && msg.includes("Aufgabe 2"), msg);
  assertEquals(limitMessage({ kind: "material", round: null, taskIdx: null }, 19), null);
  assert(limitMessage({ kind: "material", round: null, taskIdx: null }, 20)!.includes("schon 20 Fotos"));
});

Deno.test("Zweck aus der Anfrage", () => {
  assertEquals(parsePurpose({ kind: "material" }), { kind: "material", round: null, taskIdx: null });
  assertEquals(parsePurpose({ kind: "solution", round: 2 }), { kind: "solution", round: 2, taskIdx: null });
  assertEquals(parsePurpose({ kind: "scratch", round: 1, task_idx: 4 }), { kind: "scratch", round: 1, taskIdx: 4 });
  assertEquals(parsePurpose({ kind: "scratch", round: 1 }), null);
  assertEquals(parsePurpose({ kind: "solution", round: 3 }), null);
  assertEquals(parsePurpose({ kind: "scratch", round: 3, task_idx: 2 }), { kind: "scratch", round: 3, taskIdx: 2 });
  assertEquals(parsePurpose({ kind: "solution", round: 4, task_idx: 2 }), null);
  assertEquals(parsePurpose({ kind: "x" }), null);
});
