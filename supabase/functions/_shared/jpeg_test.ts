import { assertEquals } from "jsr:@std/assert@1";
import { inspectJpeg, sha256Hex } from "./jpeg.ts";

// Minimaler JPEG-Kopf: SOI, optional APP1/Exif, SOF0 mit 1500×2000, SOS
function fakeJpeg(withExif: boolean): Uint8Array<ArrayBuffer> {
  const parts: number[] = [0xff, 0xd8];
  if (withExif) parts.push(0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00); // "Exif\0\0"
  parts.push(0xff, 0xdb, 0x00, 0x04, 0x00, 0x00); // DQT (Dummy)
  parts.push(0xff, 0xc0, 0x00, 0x0b, 0x08, 0x07, 0xd0, 0x05, 0xdc, 0x01, 0x01, 0x11, 0x00); // SOF0: h=2000, w=1500
  parts.push(0xff, 0xda, 0x00, 0x02);
  return new Uint8Array(parts);
}

Deno.test("JPEG: Maße werden gelesen, ohne EXIF", () => {
  assertEquals(inspectJpeg(fakeJpeg(false)), { width: 1500, height: 2000, hasExif: false });
});

Deno.test("JPEG: EXIF wird erkannt (Upload wird abgelehnt)", () => {
  assertEquals(inspectJpeg(fakeJpeg(true))?.hasExif, true);
});

Deno.test("JPEG: kein JPEG → null", () => {
  assertEquals(inspectJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
});

Deno.test("SHA-256 hex", async () => {
  assertEquals(await sha256Hex(new TextEncoder().encode("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});
