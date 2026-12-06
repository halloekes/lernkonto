// Wochenende, Feiertage, Ferien (docs/DECISIONS.md 102): Ohne Lernen an einem schulfreien Tag sinkt nichts –
// keine Aura weg, Serie hält, Aura-Form bleibt stehen. Lernen an einem freien Tag zählt als Extra-Tag.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { auraForm } from "./aura_form.ts";
import { currentStreak, isSchoolDay, type LedgerEntry } from "./streak.ts";
import { addDays } from "./dates.ts";
import { learnedThisWeek, starsForUnit } from "./stars.ts";
import type { FamilySettings } from "./db.ts";

const START = "2026-11-02"; // Montag
const HOLIDAYS = new Set([
  "2026-11-18", // Feiertag (Mittwoch)
  ...Array.from({ length: 12 }, (_, i) => addDays("2026-12-21", i)), // Ferien 21.12.–1.1.
]);
const entries = (days: Iterable<string>): LedgerEntry[] => [...days].map((date) => ({ date, kind: "day" as const, cents: 0 }));

/** Kleiner deterministischer Zufall, damit die Tests reproduzierbar sind. */
function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
}

/** Zufällige Lernverläufe über 10 Wochen; an freien Tagen wird selten gelernt. */
function histories(n: number): Set<string>[] {
  const out: Set<string>[] = [];
  for (let k = 0; k < n; k++) {
    const r = rng(k + 1);
    const p = 0.2 + 0.7 * r();
    const s = new Set<string>();
    for (let i = 0; i < 70; i++) {
      const d = addDays(START, i);
      if (r() < (isSchoolDay(d, HOLIDAYS) ? p : 0.15)) s.add(d);
    }
    out.push(s);
  }
  return out;
}

Deno.test("freier Tag ohne Lernen: Serie und Aura-Form bleiben am nächsten Tag gleich", () => {
  let checked = 0;
  for (const learned of histories(60)) {
    for (let i = 1; i < 69; i++) {
      const d = addDays(START, i);
      const next = addDays(d, 1);
      if (isSchoolDay(d, HOLIDAYS) || learned.has(d) || learned.has(next)) continue;
      // „heute“ = d bzw. der Tag danach, jeweils ohne Lernen an diesem Tag
      const before = [...learned].filter((x) => x < d);
      assertEquals(currentStreak(next, entries(before), HOLIDAYS), currentStreak(d, entries(before), HOLIDAYS), `Serie ${d}`);
      assertEquals(auraForm(next, before, HOLIDAYS), auraForm(d, before, HOLIDAYS), `Aura-Form ${d}`);
      checked++;
    }
  }
  assert(checked > 300, `zu wenige Fälle: ${checked}`);
});

Deno.test("Wochenende, Feiertag und Ferien ohne Lernen: Serie reißt nicht, Form sinkt nicht", () => {
  // Fr 13.11. gelernt, Sa/So nichts, Mo 16.11. noch offen
  const learned = ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"];
  for (const today of ["2026-11-14", "2026-11-15", "2026-11-16"]) {
    assertEquals(currentStreak(today, entries(learned), HOLIDAYS), 5, today);
    assertEquals(auraForm(today, learned, HOLIDAYS), 100, today);
  }
  // Feiertag Mi 18.11. ohne Lernen: Di gelernt, Do noch offen → Serie und Form wie am Dienstag
  const withTue = [...learned, "2026-11-16", "2026-11-17"];
  assertEquals(currentStreak("2026-11-19", entries(withTue), HOLIDAYS), 7);
  assertEquals(auraForm("2026-11-19", withTue, HOLIDAYS), auraForm("2026-11-18", withTue, HOLIDAYS));
  // zwei Wochen Ferien ohne Lernen: nach den Ferien (Sa 2.1.) alles wie am letzten Schultag
  const school = Array.from({ length: 28 }, (_, i) => addDays("2026-11-23", i)).filter((d) => isSchoolDay(d, HOLIDAYS));
  const streakBefore = currentStreak("2026-12-19", entries(school), HOLIDAYS);
  const formBefore = auraForm("2026-12-19", school, HOLIDAYS);
  for (const today of ["2026-12-24", "2026-12-31", "2027-01-02", "2027-01-04"]) {
    assertEquals(currentStreak(today, entries(school), HOLIDAYS), streakBefore, today);
    assertEquals(auraForm(today, school, HOLIDAYS), formBefore, today);
  }
});

Deno.test("Lernen an einem freien Tag zählt als Extra-Tag", () => {
  for (const learned of histories(60)) {
    for (let i = 1; i < 69; i++) {
      const d = addDays(START, i);
      if (isSchoolDay(d, HOLIDAYS) || learned.has(d)) continue;
      const before = [...learned].filter((x) => x < d);
      const next = addDays(d, 1);
      // Serie: +1 gegenüber „nicht gelernt“
      assertEquals(currentStreak(d, entries([...before, d]), HOLIDAYS), currentStreak(d, entries(before), HOLIDAYS) + 1, `Serie ${d}`);
      // Aura-Form: nie niedriger als ohne den Extra-Tag (heute und am Tag danach)
      assert(auraForm(d, [...before, d], HOLIDAYS) >= auraForm(d, before, HOLIDAYS), `Form heute ${d}`);
      assert(auraForm(next, [...before, d], HOLIDAYS) >= auraForm(next, before, HOLIDAYS), `Form danach ${d}`);
    }
  }
  // Wochenziel: Samstag zählt als Lerntag der Woche
  assertEquals(learnedThisWeek("2026-11-15", ["2026-11-13", "2026-11-14"]), 2);
});

Deno.test("Aura wird nie abgezogen: Gutschriften sind nie negativ, kein Job bucht Aura", async () => {
  const settings = { stars_per_unit: 10, stars_exam_bonus: 5, stars_week_goal: 20, week_goal_days: 5 } as FamilySettings;
  for (const w of [0, 1, 5, 7]) for (const exam of [true, false]) {
    const s = starsForUnit(settings, exam, w);
    assert(s.unit >= 0 && s.exam >= 0 && s.week >= 0);
  }
  // Zeitgesteuerte Jobs (pg_cron) fassen star_ledger nicht an; abgezogen wird nur beim Einlösen eines Wunsches.
  const dir = new URL("../../migrations/", import.meta.url);
  for await (const f of Deno.readDir(dir)) {
    const sql = await Deno.readTextFile(new URL(f.name, dir));
    for (const m of sql.matchAll(/cron\.schedule\([^)]*\)/g)) assert(!/star|aura/i.test(m[0]), `${f.name}: ${m[0]}`);
  }
});
