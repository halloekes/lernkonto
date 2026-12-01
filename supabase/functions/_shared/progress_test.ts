// Spielelemente: belohnen Dranbleiben, nie Richtigkeit.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { bestStreak, bonusProgress, levelFor, stickers, weekStrip } from "./progress.ts";
import type { LedgerEntry } from "./earnings.ts";

const day = (date: string): LedgerEntry => ({ date, kind: "day", cents: 100 });

Deno.test("Wochenleiste: Mo–Fr, verpasst/geschafft/offen/kommend, Feiertag frei, Wochenende nur mit Einheit", () => {
  // Di, 1.12.2026; Mo 30.11. gelernt; Fr 4.12. als frei markiert
  const w = weekStrip("2026-12-01", new Set(["2026-11-30"]), new Set(["2026-12-04"]));
  assertEquals(w.map((d) => `${d.label}:${d.state}`), ["Mo:done", "Di:open", "Mi:future", "Do:future", "Fr:free"]);
  const w2 = weekStrip("2026-12-06", new Set(["2026-12-01", "2026-12-06"]), new Set());
  assertEquals(w2.map((d) => `${d.label}:${d.state}`), ["Mo:missed", "Di:done", "Mi:missed", "Do:missed", "Fr:missed", "So:done"]);
});

Deno.test("Weg zum Bonus (alle 5 Tage)", () => {
  assertEquals(bonusProgress(0, 5, false), { filled: 0, of: 5, days_left: 5 });
  assertEquals(bonusProgress(4, 5, false), { filled: 4, of: 5, days_left: 1 }); // heute lernen = Bonus
  assertEquals(bonusProgress(5, 5, true), { filled: 5, of: 5, days_left: 5 }); // Bonus heute geholt
  assertEquals(bonusProgress(7, 5, true), { filled: 2, of: 5, days_left: 3 });
  assertEquals(bonusProgress(3, 0, false), null);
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
