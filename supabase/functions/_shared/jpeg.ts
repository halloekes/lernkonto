// Minimale JPEG-Prüfung: Signatur, Maße aus dem SOF-Segment, keine EXIF-/GPS-Daten.

export interface JpegInfo {
  width: number;
  height: number;
  hasExif: boolean;
}

export function inspectJpeg(b: Uint8Array): JpegInfo | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  let hasExif = false;
  let width = 0;
  let height = 0;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xd9 || marker === 0xda) break; // EOI / Start of Scan
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2) return null;
    if (marker === 0xe1 && i + 10 <= b.length) {
      const id = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      if (id === "Exif") hasExif = true;
    }
    // SOF0..SOF15 außer DHT(C4), JPG(C8), DAC(CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc && i + 9 <= b.length) {
      height = (b[i + 5] << 8) | b[i + 6];
      width = (b[i + 7] << 8) | b[i + 8];
    }
    i += 2 + len;
  }
  if (!width || !height) return null;
  return { width, height, hasExif };
}

export async function sha256Hex(b: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", b);
  return Array.from(new Uint8Array(digest)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
