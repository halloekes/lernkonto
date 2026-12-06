import { assert, assertEquals } from "jsr:@std/assert@1";
import { auraForm, formWindow } from "./aura_form.ts";
import { addDays, isWeekend } from "./dates.ts";

// Referenz: Mo 2026-11-23 … Fr 2026-12-04 sind zehn Schultage am Stück.
const MON = "2026-11-23";
const day = (offset: number) => addDays(MON, offset);
/** n Schultage (Mo–Fr, ohne die angegebenen freien Tage) rückwärts ab `end` (inklusive). */
function schoolDaysBack(end: string, n: number, free: Set<string> = new Set()): string[] {
  const out: string[] = [];
  for (let d = end; out.length < n; d = addDays(d, -1)) if (!isWeekend(d) && !free.has(d)) out.push(d);
  return out;
}
const TWO_WEEKS = schoolDaysBack(day(11), 10); // Mo 23.11. … Fr 4.12.

Deno.test("neues Kind ohne Daten: 0 %, kein Fehler", () => {
  assertEquals(auraForm(MON, [], []), 0);
  assertEquals(auraForm(day(30), new Set(), new Set()), 0);
});

Deno.test("zehn Schultage am Stück gelernt: 100 %", () => {
  assertEquals(auraForm(day(11), TWO_WEEKS, []), 100);
});

Deno.test("heute noch nicht gelernt zählt nicht als verpasst", () => {
  // Montag 7.12. ist noch offen: die Form bleibt bei 100 %
  assertEquals(auraForm(day(14), TWO_WEEKS, []), 100);
  // Wochenende dazwischen schadet nicht
  assertEquals(auraForm(day(13), TWO_WEEKS, []), 100);
});

Deno.test("Pause: die Form sinkt Schultag für Schultag, nicht auf einen Schlag", () => {
  const values = [14, 15, 16, 17, 18].map((o) => auraForm(day(o), TWO_WEEKS, []));
  // Mo offen (100), Di: Mo verpasst (45/55 → 82), Mi: 36/55 → 65, Do: 28/55 → 51, Fr: 21/55 → 38
  assertEquals(values, [100, 82, 65, 51, 38]);
  for (let i = 1; i < values.length; i++) assert(values[i] < values[i - 1]);
  // Nach zwei Wochen ohne Lernen ist sie bei 0
  assertEquals(auraForm(day(28), TWO_WEEKS, []), 0);
});

Deno.test("Pause über Ferien: die Form bleibt stehen", () => {
  // Zwei Wochen Ferien direkt danach (7.12.–18.12.), dann Montag 21.12. noch offen
  const holidays = new Set(Array.from({ length: 12 }, (_, i) => day(14 + i)));
  assertEquals(auraForm(day(21), TWO_WEEKS, holidays), 100);
  assertEquals(auraForm(day(28), TWO_WEEKS, holidays), 100);
  // Erster Schultag nach den Ferien verpasst: erst dann geht es los nach unten
  assertEquals(auraForm(day(29), TWO_WEEKS, holidays), 82);
});

Deno.test("Wiedereinstieg: jeder Lerntag hebt die Form spürbar", () => {
  const old = schoolDaysBack(day(-30), 10);
  assertEquals(auraForm(day(11), old, []), 0);
  const one = [...old, day(11)];
  const two = [...one, day(14)];
  const three = [...two, day(15)];
  assertEquals(auraForm(day(11), one, []), 18); // 10/55
  assertEquals(auraForm(day(14), two, []), 35); // 19/55
  assertEquals(auraForm(day(15), three, []), 49); // 27/55
  assertEquals(auraForm(day(25), [...three, ...schoolDaysBack(day(25), 8)], []), 100);
});

Deno.test("am Wochenende gelernt zählt mit, freie Tage ohne Lernen nicht", () => {
  // Seit Wochen dabei, zuletzt nur Samstag gelernt, Montag offen
  const learned = [day(-30), day(5)];
  assertEquals(auraForm(day(7), learned, []), 18);
  const win = formWindow(day(7), new Set(learned), new Set());
  assertEquals(win[0], { date: day(5), learned: true }); // Samstag, jüngster Zähltag
  assertEquals(win[1], { date: day(4), learned: false }); // Freitag
  assertEquals(win.some((w) => w.date === day(6)), false); // Sonntag ohne Lernen
  // Samstag zusätzlich zu zehn Schultagen: immer noch höchstens 100 %
  assertEquals(auraForm(day(12), [...TWO_WEEKS, day(12)], []), 100);
});

Deno.test("Wert bleibt in 0–100 und ganzzahlig", () => {
  for (let o = 0; o < 40; o++) {
    const v = auraForm(day(o), [day(1), day(3), day(9), day(20)], [day(16)]);
    assert(Number.isInteger(v) && v >= 0 && v <= 100);
  }
});

Deno.test("neues Kind: nur Schultage ab der ersten Einheit zählen", () => {
  // Erste Einheit heute (Montag) und gleich fertig: 1 Lerntag nach 1 Schultag → volle Form
  assertEquals(auraForm(MON, [MON], []), 100);
  // Dienstag noch offen: die Form bleibt oben
  assertEquals(auraForm(day(1), [MON], []), 100);
  // Seit 3 Schultagen dabei (Mo–Mi), an 2 davon gelernt (Mo, Mi), Donnerstag noch offen:
  // Gewichte Mi 10, Di 9, Mo 8 → (10 + 8) / 27 = 67 %, nicht im Keller
  assertEquals(auraForm(day(3), [MON, day(2)], []), 67);
  // Mo und Di gelernt, Mi verpasst: (9 + 8) / 27 = 63 %
  assertEquals(auraForm(day(3), [MON, day(1)], []), 63);
  // Ohne `since` gilt der früheste Lerntag; eine frühere erste (abgebrochene) Einheit zählt mit
  assertEquals(auraForm(day(3), [day(1), day(2)], [], MON), 70); // (10 + 9) / 27
  assertEquals(formWindow(day(3), new Set([day(2)]), new Set(), day(2)).length, 1);
});

Deno.test("Kind ohne abgeschlossene Einheit: 0 %", () => {
  assertEquals(auraForm(day(3), [], [], MON), 0);
  // Erste Einheit heute angefangen, aber nicht fertig: kein Zähltag im Fenster → 0 %
  assertEquals(auraForm(MON, [], [], MON), 0);
});

Deno.test("nach 10 Schultagen gilt wieder das volle Fenster", () => {
  // 11 Schultage dabei, nur am ersten gelernt: fällt aus dem Fenster → 0 %
  assertEquals(auraForm(day(15), [MON], []), 0);
});
