// Sterne: fürs Dranbleiben, nie für Richtigkeit (SPEC-belohnungen 3).
import { assertEquals } from "jsr:@std/assert@1";
import { auraThisWeek, learnedThisWeek, starsForUnit } from "./stars.ts";
import type { FamilySettings } from "./db.ts";

const settings: FamilySettings = {
  stars_extra_round: 10,
  family_id: "f", exam_lead_days: 10,
  photo_required_subjects: [], daily_ai_call_limit: 40, school_state: "SN",
  stars_per_unit: 10, stars_other: null, stars_exam_bonus: 5, stars_week_goal: 20, stars_blitz_per_correct: 2, tasks_per_unit: 4, week_goal_days: 5,
  team_goal_enabled: false, team_goal_units: 8, team_goal_reward: null,
  ai_price_table: { checked_on: "2026-12-05", models: {} }, monthly_ai_budget_usd: 20,
};

Deno.test("Lerntage dieser Woche: Mo–So, Vorwoche und Folgewoche zählen nicht, doppelte Tage einmal", () => {
  // Do, 3.12.2026: Woche 30.11.–6.12.
  assertEquals(learnedThisWeek("2026-12-03", ["2026-11-29", "2026-11-30", "2026-12-02", "2026-12-02", "2026-12-03", "2026-12-07"]), 3);
  assertEquals(learnedThisWeek("2026-12-06", ["2026-11-30", "2026-12-06"]), 2);
  assertEquals(learnedThisWeek("2026-11-30", []), 0);
});

Deno.test("Sterne je Einheit: Grundwert, Prüfungsbonus nur bei Prüfungsvorbereitung, Wochenziel erst ab Ziel", () => {
  assertEquals(starsForUnit(settings, false, 1), { unit: 10, exam: 0, week: 0 });
  assertEquals(starsForUnit(settings, true, 4), { unit: 10, exam: 5, week: 0 });
  assertEquals(starsForUnit(settings, false, 5), { unit: 10, exam: 0, week: 20 });
  assertEquals(starsForUnit({ ...settings, week_goal_days: 3 }, false, 3).week, 20);
});

Deno.test("Aura diese Woche: nur Gutschriften Mo–So, Einlösungen und Korrekturen zählen nicht", () => {
  // Do, 3.12.2026: Woche 30.11.–6.12.
  const rows = [
    { date: "2026-11-27", kind: "unit", stars: 10 }, // Vorwoche
    { date: "2026-11-30", kind: "unit", stars: 10 },
    { date: "2026-11-30", kind: "week_goal", stars: 20 }, // Wochenziel steht auf dem Montag
    { date: "2026-12-02", kind: "exam_bonus", stars: 5 },
    { date: "2026-12-03", kind: "blitz", stars: 4 },
    { date: "2026-12-03", kind: "redeem", stars: -30 },
    { date: "2026-12-03", kind: "redeem_cancel", stars: 30 },
    { date: "2026-12-03", kind: "correction", stars: 7 },
  ];
  assertEquals(auraThisWeek("2026-12-03", rows), 39);
  assertEquals(auraThisWeek("2026-12-03", []), 0);
});
