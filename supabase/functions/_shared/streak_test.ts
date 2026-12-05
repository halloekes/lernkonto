import { assertEquals } from "jsr:@std/assert@1";
import { currentStreak, type LedgerEntry } from "./streak.ts";
import { addDays, berlinHour, berlinToday, isoWeekday, weekStart } from "./dates.ts";

// Referenzwoche: Mo 2026-11-23 … So 2026-11-29, Mo 2026-11-30
const MON = "2026-11-23";
const day = (offset: number) => addDays(MON, offset);
const learned = (...dates: string[]): LedgerEntry[] => dates.map((date) => ({ date, kind: "day", cents: 0 }));

Deno.test("Datumshilfen", () => {
  assertEquals(isoWeekday(MON), 1);
  assertEquals(isoWeekday(day(6)), 7);
  assertEquals(weekStart(day(6)), MON); // Sonntag gehört zur Woche ab Montag
  assertEquals(weekStart(day(7)), day(7));
  assertEquals(addDays("2026-12-31", 1), "2027-01-01");
  assertEquals(addDays("2028-03-01", -1), "2028-02-29");
  // 23:30 UTC ist in Berlin schon der nächste Tag (Winterzeit +1)
  assertEquals(berlinToday(new Date("2026-11-30T23:30:00Z")), "2026-12-01");
  assertEquals(berlinToday(new Date("2026-11-30T22:59:00Z")), "2026-11-30");
  // Sommerzeit +2
  assertEquals(berlinToday(new Date("2026-07-01T22:30:00Z")), "2026-07-02");
  assertEquals(berlinHour(new Date("2026-07-01T13:00:00Z")), 15);
});

Deno.test("Serie: heute gelernt, heute offen, gestern verpasst, Montag nach Wochenende", () => {
  assertEquals(currentStreak(day(2), learned(day(0), day(1), day(2)), []), 3);
  assertEquals(currentStreak(day(2), learned(day(0), day(1)), []), 2);
  assertEquals(currentStreak(day(3), learned(day(0), day(1)), []), 0);
  assertEquals(currentStreak(day(7), learned(day(3), day(4)), []), 2);
  assertEquals(currentStreak(MON, [], []), 0);
});

Deno.test("Wochenende unterbricht die Serie nicht", () => {
  // Mi, Do, Fr der Vorwoche + Mo + Di
  assertEquals(currentStreak(day(1), learned(day(-5), day(-4), day(-3), day(0), day(1)), []), 5);
});

Deno.test("Lernen am Wochenende zählt mit", () => {
  // Fr + Sa gelernt, So nicht, Mo gelernt
  assertEquals(currentStreak(day(7), learned(day(4), day(5), day(7)), []), 3);
});

Deno.test("verpasster Schultag beendet die Serie", () => {
  assertEquals(currentStreak(day(2), learned(day(0), day(2)), []), 1);
});

Deno.test("Ferien und Feiertage unterbrechen nicht, Ferientag mit Lernen zählt mit", () => {
  const ferien = Array.from({ length: 14 }, (_, i) => day(7 + i)); // 30.11.–13.12.
  assertEquals(currentStreak(day(21), learned(day(3), day(4), day(21)), ferien), 3);
  assertEquals(currentStreak(day(3), learned(day(0), day(1), day(3)), [day(2)]), 3);
  assertEquals(currentStreak(day(3), learned(day(0), day(1), day(3)), []), 1);
  assertEquals(currentStreak(day(3), learned(day(1), day(2), day(3)), [day(2)]), 3);
});

Deno.test("nur Tagesbuchungen zählen (historische Auszahlungen o. Ä. nicht)", () => {
  const entries: LedgerEntry[] = [...learned(day(0)), { date: day(1), kind: "payout", cents: -500 }];
  assertEquals(currentStreak(day(1), entries, []), 1);
});

Deno.test("sehr lange Serie terminiert (Lookback-Grenze)", () => {
  const dates: string[] = [];
  for (let i = 0; i <= 500; i++) dates.push(addDays(MON, -i));
  assertEquals(currentStreak(MON, learned(...dates), []), 400);
});
