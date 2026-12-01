import { assertEquals } from "jsr:@std/assert@1";
import { pickLessonDay, topicLines } from "./schoolday.ts";

const days = ["2026-11-27", "2026-11-30", "2026-12-01", "2026-12-02"];

Deno.test("Heute-Screen: vor 15 Uhr gilt der letzte Schultag (Dienstag → Montag)", () => {
  assertEquals(pickLessonDay("2026-12-01", 9, days), "2026-11-30");
});
Deno.test("Heute-Screen: ab 15 Uhr gilt der heutige Tag", () => {
  assertEquals(pickLessonDay("2026-12-01", 15, days), "2026-12-01");
});
Deno.test("Heute-Screen: Montagmorgen → Freitag davor", () => {
  assertEquals(pickLessonDay("2026-11-30", 7, days), "2026-11-27");
});
Deno.test("Heute-Screen: Samstagnachmittag → Freitag", () => {
  assertEquals(pickLessonDay("2026-11-28", 16, days), "2026-11-27");
});
Deno.test("Heute-Screen: nach langen Ferien keine Schuldaten → freie Wahl", () => {
  assertEquals(pickLessonDay("2027-01-04", 10, days), null);
});

Deno.test("topicLines: je Tag einmal, doppelte Stunden zusammengefasst, nur die letzten n Tage", () => {
  const rows = [
    { date: "2026-11-27", note: "Brüche kürzen" },
    { date: "2026-11-25", note: "Brüche erweitern" },
    { date: "2026-11-25", note: "Brüche erweitern" },
    { date: "2026-11-26", note: null },
    { date: "2026-11-30", note: "Test-Rückgabe" },
    { date: "2026-11-30", note: "Brüche vergleichen" },
  ];
  assertEquals(topicLines(rows, 10), ["2026-11-25: Brüche erweitern", "2026-11-27: Brüche kürzen", "2026-11-30: Test-Rückgabe / Brüche vergleichen"]);
  assertEquals(topicLines(rows, 1), ["2026-11-30: Test-Rückgabe / Brüche vergleichen"]);
});
