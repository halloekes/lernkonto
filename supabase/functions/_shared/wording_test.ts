import { assert } from "jsr:@std/assert@1";
import * as server from "./wording.ts";

Deno.test("Sichtbare Namen und feste Texte: Server und App gleich", async () => {
  const src = await Deno.readTextFile(new URL("../../../src/lib/wording.ts", import.meta.url));
  for (const [name, value] of Object.entries(server)) {
    assert(src.includes(`export const ${name} = ${JSON.stringify(value)};`), `${name} weicht von src/lib/wording.ts ab`);
  }
});
