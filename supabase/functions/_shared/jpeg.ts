// Minimale JPEG-Prüfung: Signatur, Maße aus dem SOF-Segment, keine Metadaten.
// Als Metadaten gelten EXIF (APP1 "Exif", enthält ggf. GPS), XMP (APP1 "http://ns.adobe.com/xap/1.0/"
// bzw. erweitertes XMP) und IPTC/Photoshop (APP13). Die Neukodierung im Browser über <canvas>
// schreibt keines davon; findet der Server trotzdem welche, wird der Upload abgelehnt.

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

export async function sha256Hex(b: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", b);
  return Array.from(new Uint8Array(digest)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
