import { assert, assertEquals } from "jsr:@std/assert@1";
import { inspectJpeg, sha256Hex, stripJpegMetadata } from "./jpeg.ts";
import { stripJpegMetadata as stripInApp } from "../../../src/lib/jpegStrip.ts";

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
  parts.push(0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd9); // „Bilddaten“ mit gestopftem 0xFF und EOI
  return new Uint8Array(parts);
}

// Exif wie von WebKit bzw. einer Kamera: TIFF-Kopf, IFD0 mit Zeiger auf ein GPS-IFD (Breitengrad 51° N)
function exifWithGps(): number[] {
  const be16 = (n: number) => [n >> 8, n & 0xff];
  const be32 = (n: number) => [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  const tiff = [
    0x4d, 0x4d, 0x00, 0x2a, ...be32(8), // „MM“, 42, IFD0 ab 8
    ...be16(1), ...be16(0x8825), ...be16(4), ...be32(1), ...be32(26), ...be32(0), // IFD0: GPSInfo → 26
    ...be16(2), // GPS-IFD ab 26
    ...be16(0x0001), ...be16(2), ...be32(2), 0x4e, 0, 0, 0, // GPSLatitudeRef = "N"
    ...be16(0x0002), ...be16(5), ...be32(3), ...be32(56), // GPSLatitude → 56
    ...be32(0),
    ...be32(51), ...be32(1), ...be32(3), ...be32(1), ...be32(0), ...be32(1), // 51/1, 3/1, 0/1
  ];
  return segment(0xe1, [...bytes("Exif"), 0, 0, ...tiff]);
}
const tail = (b: Uint8Array) => Array.from(b.subarray(b.indexOf(0xda) - 1));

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

Deno.test("Bereinigen: Exif mit GPS-IFD, XMP und IPTC raus, JFIF und ICC bleiben, Bilddaten unverändert", () => {
  const dirty = fakeJpeg([exifWithGps(), ICC, XMP, XMP_EXT, IPTC]);
  assertEquals(inspectJpeg(dirty)?.metadata, ["Exif", "XMP", "IPTC"]);
  const clean = stripJpegMetadata(dirty)!;
  assertEquals(inspectJpeg(clean), { width: 1500, height: 2000, metadata: [] });
  assertEquals(Array.from(clean), Array.from(fakeJpeg([ICC])));
  assertEquals(tail(clean), tail(dirty));
  const text = new TextDecoder("latin1").decode(clean);
  assert(!text.includes("Exif") && !text.includes("adobe") && !text.includes("Photoshop"));
  assert(text.includes("JFIF") && text.includes("ICC_PROFILE"));
});

Deno.test("Bereinigen: sauberes JPEG bleibt Byte für Byte gleich", () => {
  const ok = fakeJpeg([ICC]);
  assertEquals(Array.from(stripJpegMetadata(ok)!), Array.from(ok));
});

Deno.test("Bereinigen: kaputte Dateien → null (Server lehnt dann ab)", () => {
  assertEquals(stripJpegMetadata(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
  const cut = fakeJpeg([exifWithGps()]).subarray(0, 30); // mitten im Exif abgeschnitten
  assertEquals(stripJpegMetadata(cut), null);
  assertEquals(stripJpegMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x01, 0x00])), null); // Länge < 2
});

Deno.test("Bereinigen: App und Server arbeiten gleich", () => {
  for (const b of [fakeJpeg(), fakeJpeg([exifWithGps()]), fakeJpeg([exifWithGps(), ICC, XMP, IPTC]), new Uint8Array([1, 2, 3])]) {
    assertEquals(stripInApp(b) && Array.from(stripInApp(b)!), stripJpegMetadata(b) && Array.from(stripJpegMetadata(b)!));
  }
});
