// Metadaten-Segmente aus einem JPEG entfernen, ohne das Bild neu zu kodieren.
// Entfernt werden alle APP1- (Exif, XMP, erweitertes XMP) und APP13-Segmente (IPTC/Photoshop);
// APP0 (JFIF), APP2 (ICC-Farbprofil) und alles andere bleibt. Ab dem Start of Scan wird unverändert kopiert.
// WebKit (alle Browser auf iPhone/iPad) schreibt bei canvas.toBlob("image/jpeg") selbst ein Exif-Segment.
// Gleiche Logik serverseitig in supabase/functions/_shared/jpeg.ts (ein Deno-Test vergleicht beide).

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
