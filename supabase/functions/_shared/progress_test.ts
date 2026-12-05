// Spielelemente: belohnen Dranbleiben, nie Richtigkeit.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { bestStreak, goalsFor, levelFor, stickers, weekStrip, weeklyGoal } from "./progress.ts";
import { learnedEntries, withoutAuraForm } from "./account.ts";
import type { FamilySettings } from "./db.ts";
import type { LedgerEntry } from "./streak.ts";

const day = (date: string): LedgerEntry => ({ date, kind: "day", cents: 100 });

Deno.test("Wochenleiste: Mo–Fr, verpasst/geschafft/offen/kommend, Feiertag frei, Wochenende nur mit Einheit", () => {
  // Di, 1.12.2026; Mo 30.11. gelernt; Fr 4.12. als frei markiert
  const w = weekStrip("2026-12-01", new Set(["2026-11-30"]), new Set(["2026-12-04"]));
  assertEquals(w.map((d) => `${d.label}:${d.state}`), ["Mo:done", "Di:open", "Mi:future", "Do:future", "Fr:free"]);
  const w2 = weekStrip("2026-12-06", new Set(["2026-12-01", "2026-12-06"]), new Set());
  assertEquals(w2.map((d) => `${d.label}:${d.state}`), ["Mo:missed", "Di:done", "Mi:missed", "Do:missed", "Fr:missed", "So:done"]);
});

Deno.test("Ziel: immer das Wochenziel, mit Aura nur bei Aura Farming, kein Euro-Bonus mehr", () => {
  const settings = { stars_week_goal: 20 } as FamilySettings;
  const week = { filled: 2, of: 4, days_left: 2 };
  assertEquals(goalsFor(settings, { stars_enabled: true }, week), [{ kind: "week", ...week, stars: 20 }]);
  assertEquals(goalsFor(settings, { stars_enabled: false }, week), [{ kind: "week", ...week }]);
});

Deno.test("Stufen nach Anzahl Einheiten", () => {
  assertEquals(levelFor(0).name, "Samenkorn");
  assertEquals(levelFor(1).name, "Keimling");
  const l = levelFor(6);
  assertEquals([l.level, l.name, l.next_at], [3, "Pflänzchen", 8]);
  assertEquals(l.progress, 0.5);
  assertEquals(levelFor(1000).next_at, null);
});

Deno.test("Sticker: nur Fleiß, Serie, Vielfalt, Neugier – nichts für richtige Antworten", () => {
  const s = stickers({ units: 5, subjects: 2, exam_units: 0, best_streak: 3, follow_ups: 0, weekend_units: 0 });
  const earned = s.filter((x) => x.earned).map((x) => x.id);
  assertEquals(earned, ["start", "units5", "streak3"]);
  assertEquals(s.find((x) => x.id === "subjects3")!.have, 2);
  assert(!s.some((x) => /richtig|fehlerfrei|perfekt|note/i.test(x.text + x.title)));
});

Deno.test("Beste Serie: Wochenende unterbricht nicht, verpasster Schultag schon", () => {
  // Do 26.11., Fr 27.11., Mo 30.11., Di 1.12. = 4; Lücke Mi 2.12.; Do 3.12. = 1
  const ledger = ["2026-11-26", "2026-11-27", "2026-11-30", "2026-12-01", "2026-12-03"].map(day);
  assertEquals(bestStreak(ledger, new Set()), 4);
  assertEquals(bestStreak([], new Set()), 0);
});

Deno.test("Wochenziel ohne Taschengeld: Lerntage Mo–So dieser Woche, höchstens 7, Vorwoche zählt nicht", () => {
  // Do, 3.12.2026: Mo + Mi gelernt, Vorwoche So 29.11. zählt nicht
  assertEquals(weeklyGoal("2026-12-03", new Set(["2026-11-29", "2026-11-30", "2026-12-02"]), 5), { filled: 2, of: 5, days_left: 3 });
  assertEquals(weeklyGoal("2026-11-30", new Set(), 5), { filled: 0, of: 5, days_left: 5 });
  // Ziel geschafft, Wochenende obendrauf → bleibt voll
  const all = new Set(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
  assertEquals(weeklyGoal("2026-12-06", all, 5), { filled: 5, of: 5, days_left: 0 });
  assertEquals(weeklyGoal("2026-12-06", all, 10).of, 7);
});

Deno.test("Lerntage: abgeschlossene Einheiten zählen auch ohne Buchung, keine Doppelten", () => {
  const e = learnedEntries(["2026-12-01", "2026-12-02"], [day("2026-12-02"), day("2026-11-30"), { date: "2026-12-01", kind: "payout", cents: -300 }]);
  assertEquals(e.map((x) => x.date).sort(), ["2026-11-30", "2026-12-01", "2026-12-02"]);
  assert(e.every((x) => x.kind === "day"));
});

Deno.test("Sticker und Stufen benutzen kein ⭐ (Sterne sind eine eigene, schaltbare Belohnung)", () => {
  const all = stickers({ units: 0, subjects: 0, exam_units: 0, best_streak: 0, follow_ups: 0, weekend_units: 0 });
  assert(!JSON.stringify(all).includes("⭐"));
  assert(!JSON.stringify(levelFor(200)).includes("⭐"));
});

Deno.test("Ohne Aura Farming keine Aura-Form in der Antwort ans Kind", () => {
  const st = { today: "2026-12-03", streak: 2, done_today: true, aura_form: 35 };
  const off = withoutAuraForm(st, false) as Record<string, unknown>;
  assert(!("aura_form" in off));
  assertEquals(off.streak, 2);
  assertEquals(withoutAuraForm(st, true), st);
});
