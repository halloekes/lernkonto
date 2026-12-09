import { assert, assertEquals } from "jsr:@std/assert@1";
import { parseManual } from "./manual_aura.ts";
import { MANUAL_DATE_FUTURE, MANUAL_REASON_SHORT, MANUAL_STARS_BAD } from "./wording.ts";

const TODAY = "2026-12-09";
const ok = { date: "2026-12-07", stars: 30, reason: "Nachhilfe Mathe", learn: true };

Deno.test("gültiger Nachtrag", () => {
  assertEquals(parseManual(ok, TODAY), ok);
  assertEquals(parseManual({ ...ok, date: TODAY, learn: "ja" }, TODAY), { ...ok, date: TODAY, learn: false });
  // weit in der Vergangenheit ist erlaubt
  assert(!("error" in parseManual({ ...ok, date: "2025-01-15" }, TODAY)));
});

Deno.test("Datum in der Zukunft abgelehnt, kaputtes Datum auch", () => {
  assertEquals(parseManual({ ...ok, date: "2026-12-10" }, TODAY), { error: MANUAL_DATE_FUTURE });
  assert("error" in parseManual({ ...ok, date: "2026-02-30" }, TODAY));
  assert("error" in parseManual({ ...ok, date: "7.12.2026" }, TODAY));
  assert("error" in parseManual({ ...ok, date: undefined }, TODAY));
});

Deno.test("Betrag: positiv, ganz, höchstens 500", () => {
  for (const s of [0, -5, 501, 2.5, "abc", null]) assertEquals(parseManual({ ...ok, stars: s }, TODAY), { error: MANUAL_STARS_BAD });
  assertEquals((parseManual({ ...ok, stars: "500" }, TODAY) as { stars: number }).stars, 500);
  assertEquals((parseManual({ ...ok, stars: 1 }, TODAY) as { stars: number }).stars, 1);
});

Deno.test("Grund ist Pflicht (3–200 Zeichen)", () => {
  for (const r of ["", "  ", "ab", "x".repeat(201), undefined]) assertEquals(parseManual({ ...ok, reason: r }, TODAY), { error: MANUAL_REASON_SHORT });
  assertEquals((parseManual({ ...ok, reason: "  Referat  " }, TODAY) as { reason: string }).reason, "Referat");
});
