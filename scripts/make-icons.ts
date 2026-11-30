// Erzeugt die PNG-App-Icons (gelbes Feld mit rotem Haken) ohne Grafik-Abhängigkeiten.
// Aufruf: deno run --allow-write scripts/make-icons.ts

const BG = [0xff, 0xf3, 0x6b];
const FG = [0xc6, 0x28, 0x28];

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const cs = new Blob([data]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(cs).arrayBuffer());
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

async function icon(size: number, rounded: boolean): Promise<Uint8Array> {
  const s = size / 64;
  const raw = new Uint8Array(size * (size * 4 + 1));
  const r = rounded ? 14 * s : 0;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const i = y * (size * 4 + 1) + 1 + x * 4;
      // abgerundete Ecken
      const cx = Math.min(Math.max(x + 0.5, r), size - r), cy = Math.min(Math.max(y + 0.5, r), size - r);
      const inside = !rounded || Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r;
      const d = Math.min(
        distToSegment(x + 0.5, y + 0.5, 17 * s, 33 * s, 27 * s, 43 * s),
        distToSegment(x + 0.5, y + 0.5, 27 * s, 43 * s, 47 * s, 21 * s),
      );
      const ink = Math.max(0, Math.min(1, 3.5 * s - d + 0.5));
      const col = BG.map((b, k) => Math.round(b * (1 - ink) + FG[k] * ink));
      raw[i] = col[0];
      raw[i + 1] = col[1];
      raw[i + 2] = col[2];
      raw[i + 3] = inside ? 255 : 0;
    }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, size);
  dv.setUint32(4, size);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", await deflate(raw)),
    chunk("IEND", new Uint8Array()),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

await Deno.writeFile("public/icon-192.png", await icon(192, false));
await Deno.writeFile("public/icon-512.png", await icon(512, false));
await Deno.writeFile("public/apple-touch-icon.png", await icon(180, false));
console.log("Icons geschrieben.");
