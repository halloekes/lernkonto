import { assert } from "jsr:@std/assert@1";
import { AURA } from "./wording.ts";

Deno.test("Sichtbare Namen: Server und App gleich", async () => {
  const src = await Deno.readTextFile(new URL("../../../src/lib/wording.ts", import.meta.url));
  assert(src.includes(`export const AURA = "${AURA}";`), "AURA weicht von src/lib/wording.ts ab");
});
