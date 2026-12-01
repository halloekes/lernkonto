import { assertEquals } from "jsr:@std/assert@1";
import { inspectJpeg, sha256Hex } from "./jpeg.ts";

function segment(marker: number, payload: number[]): number[] {
  const len = payload.length + 2;
  return [0xff, marker, len >> 8, len & 0xff, ...payload];
}
const bytes = (s: string) => Array.from(new TextEncoder().encode(s));

// Minimaler JPEG-Kopf: SOI, optionale Metadaten-Segmente, DQT, SOF0 mit 1500×2000, SOS
function fakeJpeg(extra: number[][] = []): Uint8Array<ArrayBuffer> {
  const parts: number[] = [0xff, 0xd8];
  parts.push(...segment(0xe0, [...bytes("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0])); // APP0 JFIF (wie vom Browser)
  for (const e of extra) parts.push(...e);
  parts.push(...segment(0xdb, [0, 0])); // DQT (Dummy)
  parts.push(...segment(0xc0, [0x08, 0x07, 0xd0, 0x05, 0xdc, 0x01, 0x01, 0x11, 0x00])); // SOF0: h=2000, w=1500
  parts.push(0xff, 0xda, 0x00, 0x02);
  return new Uint8Array(parts);
}

const EXIF = segment(0xe1, [...bytes("Exif"), 0, 0, 0x4d, 0x4d, 0, 0x2a]);
const XMP = segment(0xe1, [...bytes("http://ns.adobe.com/xap/1.0/"), 0, ...bytes('<x:xmpmeta xmlns:x="adobe:ns:meta/"/>')]);
const XMP_EXT = segment(0xe1, [...bytes("http://ns.adobe.com/xmp/extension/"), 0, ...bytes("ABCDEF")]);
const IPTC = segment(0xed, [...bytes("Photoshop 3.0"), 0, ...bytes("8BIM")]);
const ICC = segment(0xe2, [...bytes("ICC_PROFILE"), 0, 1, 1]);

Deno.test("JPEG: Maße werden gelesen, ohne Metadaten", () => {
  assertEquals(inspectJpeg(fakeJpeg()), { width: 1500, height: 2000, metadata: [] });
});

Deno.test("JPEG: EXIF wird erkannt (Upload wird abgelehnt)", () => {
  assertEquals(inspectJpeg(fakeJpeg([EXIF]))?.metadata, ["Exif"]);
});

Deno.test("JPEG: XMP und erweitertes XMP werden erkannt", () => {
  assertEquals(inspectJpeg(fakeJpeg([XMP]))?.metadata, ["XMP"]);
  assertEquals(inspectJpeg(fakeJpeg([XMP_EXT]))?.metadata, ["XMP"]);
});

Deno.test("JPEG: IPTC (APP13) wird erkannt", () => {
  assertEquals(inspectJpeg(fakeJpeg([IPTC]))?.metadata, ["IPTC"]);
});

Deno.test("JPEG: alles zusammen, Farbprofil (ICC) ist keine Metadaten-Angabe", () => {
  assertEquals(inspectJpeg(fakeJpeg([EXIF, XMP, IPTC, ICC]))?.metadata, ["Exif", "XMP", "IPTC"]);
  assertEquals(inspectJpeg(fakeJpeg([ICC]))?.metadata, []);
});

Deno.test("JPEG: kein JPEG → null", () => {
  assertEquals(inspectJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
});

Deno.test("SHA-256 hex", async () => {
  assertEquals(await sha256Hex(new TextEncoder().encode("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});
