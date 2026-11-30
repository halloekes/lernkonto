import { assertEquals } from "jsr:@std/assert@1";
import { computeEarning, currentStreak, type EarningSettings, type LedgerEntry } from "./earnings.ts";
import { addDays, berlinHour, berlinToday, isoWeekday, weekStart } from "./dates.ts";

const S: EarningSettings = { cents_per_day: 100, streak_days: 5, streak_bonus_cents: 200, weekly_cap_cents: 700 };

// Referenzwoche: Mo 2026-11-23 … So 2026-11-29, Mo 2026-11-30
const MON = "2026-11-23";
const day = (offset: number) => addDays(MON, offset);
const booked = (...dates: string[]): LedgerEntry[] => dates.map((date) => ({ date, kind: "day", cents: 100 }));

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

Deno.test("erste Einheit überhaupt: 1 Tag, kein Bonus", () => {
  const r = computeEarning({ today: MON, settings: S, ledger: [], holidays: [] });
  assertEquals(r, { alreadyBookedToday: false, streak: 1, dayCents: 100, bonusCents: 0 });
});

Deno.test("zweite Einheit am selben Tag bucht nichts", () => {
  const r = computeEarning({ today: MON, settings: S, ledger: booked(MON), holidays: [] });
  assertEquals(r.alreadyBookedToday, true);
  assertEquals(r.dayCents, 0);
  assertEquals(r.bonusCents, 0);
});

Deno.test("fünfter Schultag in Folge: Bonus, Wochenlimit genau ausgeschöpft", () => {
  const r = computeEarning({ today: day(4), settings: S, ledger: booked(day(0), day(1), day(2), day(3)), holidays: [] });
  assertEquals(r, { alreadyBookedToday: false, streak: 5, dayCents: 100, bonusCents: 200 });
});

Deno.test("Wochenende unterbricht die Serie nicht", () => {
  // Mi, Do, Fr der Vorwoche + Mo → Di ist Tag 5
  const ledger = booked(day(-5), day(-4), day(-3), day(0));
  const r = computeEarning({ today: day(1), settings: S, ledger, holidays: [] });
  assertEquals(r.streak, 5);
  assertEquals(r.bonusCents, 200);
});

Deno.test("Einheit am Wochenende zählt mit", () => {
  // Fr + Sa gebucht, So nicht → Mo: Serie 3
  const r = computeEarning({ today: day(7), settings: S, ledger: booked(day(4), day(5)), holidays: [] });
  assertEquals(r.streak, 3);
});

Deno.test("Einheit am Sonntag (schulfrei) bekommt Tagesbetrag", () => {
  const r = computeEarning({ today: day(6), settings: S, ledger: [], holidays: [] });
  assertEquals(r.dayCents, 100);
  assertEquals(r.streak, 1);
});

Deno.test("verpasster Schultag beendet die Serie", () => {
  // Mo gebucht, Di fehlt → Mi: Serie 1
  const r = computeEarning({ today: day(2), settings: S, ledger: booked(day(0)), holidays: [] });
  assertEquals(r.streak, 1);
});

Deno.test("Ferien unterbrechen nicht", () => {
  // Gebucht Do+Fr vor zwei Ferienwochen, danach Montag
  const ferien = Array.from({ length: 14 }, (_, i) => day(7 + i)); // 30.11.–13.12.
  const r = computeEarning({ today: day(21), settings: S, ledger: booked(day(3), day(4)), holidays: ferien });
  assertEquals(r.streak, 3);
});

Deno.test("Feiertag unterbricht nicht, fehlender Eintrag schon", () => {
  // Mo, Di gebucht; Mi Feiertag; Do
  const withHoliday = computeEarning({ today: day(3), settings: S, ledger: booked(day(0), day(1)), holidays: [day(2)] });
  assertEquals(withHoliday.streak, 3);
  const without = computeEarning({ today: day(3), settings: S, ledger: booked(day(0), day(1)), holidays: [] });
  assertEquals(without.streak, 1);
});

Deno.test("Ferientag mit Buchung zählt mit", () => {
  const r = computeEarning({ today: day(3), settings: S, ledger: booked(day(1), day(2)), holidays: [day(2)] });
  assertEquals(r.streak, 3);
});

Deno.test("Wochenlimit erreicht: 0 Cent, Serie läuft trotzdem", () => {
  const ledger: LedgerEntry[] = [{ date: day(0), kind: "day", cents: 700 }];
  const r = computeEarning({ today: day(1), settings: S, ledger, holidays: [] });
  assertEquals(r.alreadyBookedToday, false);
  assertEquals(r.dayCents, 0);
  assertEquals(r.streak, 2);
});

Deno.test("Wochenlimit teilweise: Restbetrag", () => {
  const ledger: LedgerEntry[] = [{ date: day(0), kind: "day", cents: 650 }];
  const r = computeEarning({ today: day(1), settings: S, ledger, holidays: [] });
  assertEquals(r.dayCents, 50);
});

Deno.test("Bonus wird durch Wochenlimit gekappt", () => {
  // Vorwoche Do, Fr + Mo, Di dieser Woche; diese Woche schon 2×100 + 300 Bonus = 500 → Rest 200
  const ledger: LedgerEntry[] = [
    ...booked(day(-4), day(-3), day(0), day(1)),
    { date: day(1), kind: "streak_bonus", cents: 300 },
  ];
  const r = computeEarning({ today: day(2), settings: S, ledger, holidays: [] });
  assertEquals(r.streak, 5);
  assertEquals(r.dayCents, 100);
  assertEquals(r.bonusCents, 100);
});

Deno.test("Bonus bei Serie 10, nicht bei 6 oder 9", () => {
  // Montag day(0); Vorwoche Mo–Fr = day(-7)..day(-3), Woche davor Mi–Fr = day(-12)..day(-10)
  const r9 = computeEarning({
    today: day(0),
    settings: S,
    ledger: booked(day(-12), day(-11), day(-10), day(-7), day(-6), day(-5), day(-4), day(-3)),
    holidays: [],
  });
  assertEquals(r9.streak, 9);
  assertEquals(r9.bonusCents, 0);
  const ledger10 = booked(day(-13), day(-12), day(-11), day(-10), day(-7), day(-6), day(-5), day(-4), day(-3));
  const r = computeEarning({ today: day(0), settings: S, ledger: ledger10, holidays: [] });
  assertEquals(r.streak, 10);
  assertEquals(r.bonusCents, 200);
  const r6 = computeEarning({ today: day(0), settings: S, ledger: booked(day(-7), day(-6), day(-5), day(-4), day(-3)), holidays: [] });
  assertEquals(r6.streak, 6);
  assertEquals(r6.bonusCents, 0);
});

Deno.test("Verdienst der Vorwoche zählt nicht zum Wochenlimit", () => {
  const ledger: LedgerEntry[] = [{ date: day(-1), kind: "day", cents: 700 }]; // Sonntag der Vorwoche
  const r = computeEarning({ today: day(0), settings: S, ledger, holidays: [] });
  assertEquals(r.dayCents, 100);
});

Deno.test("Auszahlungen und Korrekturen beeinflussen das Wochenlimit nicht", () => {
  const ledger: LedgerEntry[] = [
    { date: day(0), kind: "payout", cents: -5000 },
    { date: day(0), kind: "correction", cents: 900 },
  ];
  const r = computeEarning({ today: day(1), settings: S, ledger, holidays: [] });
  assertEquals(r.dayCents, 100);
});

Deno.test("streak_days = 1: jeder Tag Bonus (Randfall Einstellungen)", () => {
  const r = computeEarning({
    today: MON,
    settings: { ...S, streak_days: 1, weekly_cap_cents: 10000 },
    ledger: [],
    holidays: [],
  });
  assertEquals(r.bonusCents, 200);
});

Deno.test("Anzeige-Serie", () => {
  assertEquals(currentStreak(day(2), booked(day(0), day(1), day(2)), []), 3); // heute gebucht
  assertEquals(currentStreak(day(2), booked(day(0), day(1)), []), 2); // heute noch offen
  assertEquals(currentStreak(day(3), booked(day(0), day(1)), []), 0); // gestern verpasst
  assertEquals(currentStreak(day(7), booked(day(3), day(4)), []), 2); // Montag nach Wochenende
});

Deno.test("sehr lange Serie terminiert (Lookback-Grenze)", () => {
  const dates: string[] = [];
  for (let i = 1; i <= 500; i++) dates.push(addDays(MON, -i));
  const r = computeEarning({ today: MON, settings: S, ledger: booked(...dates), holidays: [] });
  assertEquals(r.streak, 401);
});
