// Minimale JPEG-Prüfung: Signatur, Maße aus dem SOF-Segment, keine Metadaten.
// Als Metadaten gelten EXIF (APP1 "Exif", enthält ggf. GPS), XMP (APP1 "http://ns.adobe.com/xap/1.0/"
// bzw. erweitertes XMP) und IPTC/Photoshop (APP13). Die App entfernt sie vor dem Upload; WebKit schreibt beim
// Neukodieren über <canvas> selbst ein Exif-Segment. Kommt trotzdem etwas an, bereinigt der Server die Datei
// (stripJpegMetadata, gleiche Logik wie src/lib/jpegStrip.ts) und lehnt nur ab, was sich nicht bereinigen lässt.

export type JpegMetadata = "Exif" | "XMP" | "IPTC";

export interface JpegInfo {
  width: number;
  height: number;
  metadata: JpegMetadata[];
}

function ascii(b: Uint8Array, from: number, len: number): string {
  let s = "";
  for (let k = from; k < Math.min(from + len, b.length); k++) s += String.fromCharCode(b[k]);
  return s;
}

export function inspectJpeg(b: Uint8Array): JpegInfo | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  const metadata = new Set<JpegMetadata>();
  let width = 0;
  let height = 0;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xd9 || marker === 0xda) break; // EOI / Start of Scan
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2) return null;
    if (marker === 0xe1) {
      const id = ascii(b, i + 4, 35);
      if (id.startsWith("Exif")) metadata.add("Exif");
      else if (id.startsWith("http://ns.adobe.com/xap/1.0/") || id.startsWith("http://ns.adobe.com/xmp/extension/")) metadata.add("XMP");
    }
    if (marker === 0xed) metadata.add("IPTC"); // APP13 (Photoshop/IPTC)
    // SOF0..SOF15 außer DHT(C4), JPG(C8), DAC(CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc && i + 9 <= b.length) {
      height = (b[i + 5] << 8) | b[i + 6];
      width = (b[i + 7] << 8) | b[i + 8];
    }
    i += 2 + len;
  }
  if (!width || !height) return null;
  return { width, height, metadata: [...metadata] };
}

// Metadaten-Segmente entfernen (alle APP1 und APP13), ohne neu zu kodieren. APP0/JFIF und APP2/ICC bleiben.
/** Bereinigte Bytes, oder null, wenn die Datei kein lesbares JPEG ist. */
export function stripJpegMetadata(b: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const keep: [number, number][] = [[0, 2]];
  let i = 2;
  for (;;) {
    if (i + 2 > b.length) return null; // Ende ohne Start of Scan
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) { // Füllbyte
      i += 1;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) { // Start of Scan / EOI: Rest unverändert
      keep.push([i, b.length]);
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { // Marker ohne Länge
      keep.push([i, i + 2]);
      i += 2;
      continue;
    }
    if (i + 4 > b.length) return null;
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2 || i + 2 + len > b.length) return null;
    if (marker !== 0xe1 && marker !== 0xed) keep.push([i, i + 2 + len]);
    i += 2 + len;
  }
  const size = keep.reduce((n, [s, e]) => n + e - s, 0);
  const out = new Uint8Array(size);
  let o = 0;
  for (const [s, e] of keep) {
    out.set(b.subarray(s, e), o);
    o += e - s;
  }
  return out;
}

export async function sha256Hex(b: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", b);
  return Array.from(new Uint8Array(digest)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
