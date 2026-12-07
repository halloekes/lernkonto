import { assert, assertEquals } from "jsr:@std/assert@1";
import { isOtherKind, noteOk, otherDate, otherOptions, starsForOther } from "./other_learning.ts";
import { currentStreak } from "./streak.ts";
import { auraForm } from "./aura_form.ts";
import { learnedThisWeek, auraThisWeek } from "./stars.ts";
import { teamUnits } from "./team.ts";

const MON = "2026-12-07", TUE = "2026-12-08", WED = "2026-12-09", FRI = "2026-12-04";
const day = (date: string) => ({ date, kind: "day" as const, cents: 0 });

Deno.test("nur heute oder gestern, nicht vorgestern", () => {
  assertEquals(otherDate("today", WED), WED);
  assertEquals(otherDate("yesterday", WED), TUE);
  assertEquals(otherDate("2026-12-07", WED), null);
  assertEquals(otherDate("day_before", WED), null);
  assertEquals(otherDate(undefined, WED), null);
});

Deno.test("Arten und Pflichtsatz (3 Wörter, keine KI)", () => {
  for (const k of ["tutoring", "parents", "exam", "other"]) assert(isOtherKind(k));
  assert(!isOtherKind("unit"));
  assert(noteOk("Brüche multiplizieren geübt"));
  assert(!noteOk("Nachhilfe gehabt"));
  assert(!noteOk("   "));
});

Deno.test("Aura: eigener Betrag, sonst wie eine Einheit", () => {
  assertEquals(starsForOther({ stars_other: null, stars_per_unit: 10 }), 10);
  assertEquals(starsForOther({ stars_other: 4, stars_per_unit: 10 }), 4);
  assertEquals(starsForOther({ stars_other: 0, stars_per_unit: 10 }), 0);
});

Deno.test("höchstens ein Eintrag pro Tag; Tag mit Einheit ist schon gezählt", () => {
  assertEquals(otherOptions(WED, [], []), { today: true, yesterday: true });
  assertEquals(otherOptions(WED, [WED], []), { today: false, yesterday: true });
  assertEquals(otherOptions(WED, [], [TUE]), { today: true, yesterday: false });
  // auch ein zurückgenommener Eintrag belegt den Tag
  assertEquals(otherOptions(WED, [], [WED, TUE]), { today: false, yesterday: false });
});

Deno.test("Serie: Nachhilfetag (auch gestern nachgetragen) hält die Serie", () => {
  // Fr gelernt, Mo nur Nachhilfe, Di Einheit → Serie 3 (Wochenende unterbricht nicht)
  assertEquals(currentStreak(TUE, [day(FRI), day(MON), day(TUE)], []), 3);
  // ohne den Nachhilfetag am Mo wäre sie gerissen
  assertEquals(currentStreak(TUE, [day(FRI), day(TUE)], []), 1);
  // Mo vergessen und Di nachgetragen (heute = Di, noch nichts gelernt) → Serie bis gestern = 2
  assertEquals(currentStreak(TUE, [day(FRI), day(MON)], []), 2);
});

Deno.test("Aura-Form und Wochenziel zählen den Eintrag wie eine Einheit", () => {
  assert(auraForm(TUE, [MON, TUE], [], MON) > auraForm(TUE, [TUE], [], MON));
  assertEquals(learnedThisWeek(WED, [MON, TUE, WED]), 3);
  assertEquals(teamUnits([{ child_id: "a", date: MON }, { child_id: "a", date: MON }, { child_id: "b", date: MON }], WED), 2);
});

Deno.test("Wochen-Aura: Rücknahme gleicht den Eintrag aus", () => {
  const rows = [
    { date: MON, kind: "other", stars: 10 },
    { date: TUE, kind: "unit", stars: 10 },
    { date: MON, kind: "other_revoke", stars: -10 },
  ];
  assertEquals(auraThisWeek(WED, rows), 10);
});
