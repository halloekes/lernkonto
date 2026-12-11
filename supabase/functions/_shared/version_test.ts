import { assert } from "jsr:@std/assert@1";
import { clientTooOld, MIN_CLIENT_LEVEL } from "./version.ts";

Deno.test("Alte App (ohne oder mit zu alter Stufe) muss neu laden; Maschinen-Aufrufe ausgenommen", () => {
  assert(clientTooOld("today", null), "App-Stände vor dem Versionsabgleich schicken keinen Header");
  assert(clientTooOld("complete", String(MIN_CLIENT_LEVEL - 1)));
  assert(clientTooOld("task", "abc"));
  assert(!clientTooOld("task", String(MIN_CLIENT_LEVEL)));
  assert(!clientTooOld("task", String(MIN_CLIENT_LEVEL + 1)), "neuere App gegen älteren Server ist erlaubt");
  assert(!clientTooOld("backup_export", null));
  assert(!clientTooOld("sync_school", null));
});

Deno.test("App und Server haben dieselbe Schnittstellen-Stufe", async () => {
  const src = await Deno.readTextFile(new URL("../../../src/lib/version.ts", import.meta.url));
  const { API_LEVEL } = await import("./version.ts");
  assert(src.includes(`export const API_LEVEL = ${API_LEVEL};`), "src/lib/version.ts weicht ab");
});
