import { assert, assertEquals } from "jsr:@std/assert@1";
import { AVATARS, THEME_UNLOCK, themeAllowed } from "./look.ts";
import { reachedNow, teamUnits } from "./team.ts";

Deno.test("Farbschemata: Freischaltung passt zur Frontend-Liste, zwei von Anfang an", async () => {
  const src = await Deno.readTextFile(new URL("../../../src/lib/themes.ts", import.meta.url));
  const front = Object.fromEntries([...src.matchAll(/id: "(\w+)", name: "[^"]+", unlock: (\d+)/g)].map((m) => [m[1], Number(m[2])]));
  assertEquals(front, THEME_UNLOCK);
  assertEquals(Object.values(THEME_UNLOCK).filter((x) => x <= 1).length, 2);
  for (const a of AVATARS) assert(src.includes(`"${a}"`), a);
});

Deno.test("Farbschema nur ab der nötigen Stufe, unbekannte nie", () => {
  assert(themeAllowed("karo", 1) && themeAllowed("ozean", 1));
  assert(!themeAllowed("neon", 4) && themeAllowed("neon", 5));
  assert(!themeAllowed("gibt-es-nicht", 99));
});

Deno.test("Teamziel: höchstens eine Einheit pro Kind und Tag, nur diese Woche (Mo–So)", () => {
  // Do, 3.12.2026: Woche 30.11.–6.12.
  const rows = [
    { child_id: "a", date: "2026-12-03" }, { child_id: "a", date: "2026-12-03" }, { child_id: "b", date: "2026-12-03" },
    { child_id: "a", date: "2026-11-30" }, { child_id: "b", date: "2026-11-29" }, { child_id: "a", date: "2026-12-07" },
  ];
  assertEquals(teamUnits(rows, "2026-12-03"), 3);
  assert(reachedNow(7, 8, 8) && !reachedNow(8, 9, 8) && !reachedNow(6, 7, 8));
});
