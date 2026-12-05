// Sterne: fürs Dranbleiben, nie für Richtigkeit (SPEC-belohnungen 3).
import { assertEquals } from "jsr:@std/assert@1";
import { learnedThisWeek, starsForUnit } from "./stars.ts";
import { goalsFor } from "./progress.ts";
import type { FamilySettings } from "./db.ts";

const settings: FamilySettings = {
  family_id: "f", cents_per_day: 100, streak_days: 5, streak_bonus_cents: 200, weekly_cap_cents: 700, exam_lead_days: 10,
  photo_required_subjects: [], daily_ai_call_limit: 40, school_state: "SN",
  stars_per_unit: 10, stars_exam_bonus: 5, stars_week_goal: 20, stars_blitz_per_correct: 2, week_goal_days: 5,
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

Deno.test("Ziele: Geld → Bonusweg; Sterne → Wochenziel mit Sternen; beides → beide; nichts → Wochenziel ohne Betrag", () => {
  const st = { money_streak: 2, done_today: false };
  const week = { filled: 2, of: 5, days_left: 3 };
  assertEquals(goalsFor(settings, { money_enabled: false, stars_enabled: false }, st, week), [{ kind: "week", ...week }]);
  assertEquals(goalsFor(settings, { money_enabled: false, stars_enabled: true }, st, week), [{ kind: "week", ...week, stars: 20 }]);
  const money = goalsFor(settings, { money_enabled: true, stars_enabled: false }, st, week);
  assertEquals(money.map((g) => g.kind), ["bonus"]);
  const both = goalsFor(settings, { money_enabled: true, stars_enabled: true }, st, week);
  assertEquals(both.map((g) => g.kind), ["bonus", "week"]);
  // ohne Geld nirgends ein Betrag in Cent
  for (const g of goalsFor(settings, { money_enabled: false, stars_enabled: true }, st, week)) assertEquals("bonus_cents" in g, false);
});
