import { assertEquals } from "jsr:@std/assert@1";
import { callCostMicro, summarize, type CallRow, type PriceTable } from "./ai_cost.ts";

const TABLE: PriceTable = {
  checked_on: "2026-12-05",
  models: {
    "claude-sonnet-5-5": { input: 2, output: 10 },
    "claude-haiku-5-5": { input: 0.1, output: 0.5, long_above: 100000, long_input: 0.5, long_output: 2.5 },
  },
};

Deno.test("Kosten: Sonnet 5.5 mit 10.000 Input- und 2.000 Output-Tokens = 0,04 $", () => {
  // 10.000 × 2 $/M = 0,02 $; 2.000 × 10 $/M = 0,02 $
  assertEquals(callCostMicro(TABLE, "claude-sonnet-5-5", 10_000, 2_000), 40_000);
});

Deno.test("Kosten: Haiku 5.5 kurze und lange Prompts", () => {
  assertEquals(callCostMicro(TABLE, "claude-haiku-5-5", 100_000, 1_000), 10_000 + 500); // genau an der Grenze: günstige Stufe
  assertEquals(callCostMicro(TABLE, "claude-haiku-5-5", 100_001, 1_000), Math.round(100_001 * 0.5) + 2_500);
});

Deno.test("Kosten: unbekanntes Modell → null statt Schätzung", () => {
  assertEquals(callCostMicro(TABLE, "mock-main", 1000, 1000), null);
});

const row = (o: Partial<CallRow>): CallRow => ({ child_id: "k1", session_id: null, model: "claude-sonnet-5-5", input_tokens: 10_000, output_tokens: 2_000, day: "2026-12-05", ...o });

Deno.test("Zusammenfassung: Monat, pro Kind, Ø pro Einheit, heute, Budget", () => {
  const s = summarize({
    month: "2026-12",
    today: "2026-12-05",
    calls: [
      row({ session_id: "s1" }),
      row({ session_id: "s1", model: "claude-haiku-5-5", input_tokens: 2_000, output_tokens: 1_000 }), // 0,0002 + 0,0005 = 0,0007 $
      row({ child_id: "k2", session_id: "s2", day: "2026-12-01" }),
      row({ child_id: "k2", session_id: "s3", day: "2026-12-02" }), // Einheit nicht abgeschlossen
      row({ day: "2026-11-30" }), // Vormonat
      row({ model: "mock-main" }),
      row({ model: "mock-main", day: "2026-12-04" }),
    ],
    children: [{ id: "k1", name: "Kind A" }, { id: "k2", name: "Kind B" }, { id: "k3", name: "Kind C" }],
    completedSessions: ["s1", "s2"],
    table: TABLE,
    budgetUsd: 0.2,
    configuredModels: ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"],
  });
  assertEquals(s.total_micro, 40_000 + 700 + 40_000 + 40_000);
  assertEquals(s.budget_micro, 200_000);
  assertEquals(s.warn, false);
  assertEquals(s.per_child, [
    { id: "k1", name: "Kind A", micro: 40_700, calls: 4 },
    { id: "k2", name: "Kind B", micro: 80_000, calls: 2 },
    { id: "k3", name: "Kind C", micro: 0, calls: 0 },
  ]);
  assertEquals(s.units_completed, 2);
  assertEquals(s.avg_per_unit_micro, Math.round((40_700 + 40_000) / 2));
  assertEquals(s.calls_today, 3);
  assertEquals(s.unknown_models, [{ model: "mock-main", calls: 2 }]);
  assertEquals(s.missing_prices, ["claude-opus-5-5"]);
});

Deno.test("Zusammenfassung: ab 80 % Budget warnen, ohne Einheiten kein Durchschnitt", () => {
  const base = { month: "2026-12", today: "2026-12-05", children: [], completedSessions: [], table: TABLE, configuredModels: [] };
  const s = summarize({ ...base, calls: [row({}), row({})], budgetUsd: 0.1 }); // 0,08 $ von 0,10 $
  assertEquals(s.ratio, 0.8);
  assertEquals(s.warn, true);
  assertEquals(s.avg_per_unit_micro, null);
  assertEquals(summarize({ ...base, calls: [row({})], budgetUsd: 0.1 }).warn, false);
});
