// Prüft im echten Browser, dass die Neukodierung in prepareImage (src/lib/image.ts) alle Metadaten entfernt.
// jsdom/Vitest haben kein <canvas>, deshalb läuft dieser Test im Browser:
//   1. `npm run dev` starten, http://localhost:5173/lernkonto/ öffnen
//   2. Diesen Code in der Entwicklerkonsole ausführen (oder per Browser-Automatisierung)
// Erwartung: alle output_has_* = false, in output_segments kein FFE1 (EXIF/XMP) und kein FFED (IPTC).
// Ergebnis 2026-12-01, Chrome 156: bestanden (Ausgabe nur JFIF + ICC-Farbprofil).
// Safari/iOS bitte bei Gelegenheit auf einem iPhone wiederholen.
(async () => {
  const enc = (s) => Array.from(new TextEncoder().encode(s));
  const seg = (m, p) => { const l = p.length + 2; return [0xff, m, l >> 8, l & 255, ...p]; };
  const c = document.createElement("canvas");
  c.width = 800; c.height = 600;
  const x = c.getContext("2d");
  x.fillStyle = "#c33"; x.fillRect(0, 0, 800, 600);
  x.fillStyle = "#fff"; x.font = "80px sans-serif"; x.fillText("Bruch 3/4", 100, 300);
  const base = new Uint8Array(await (await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9))).arrayBuffer());
  const xmp = seg(0xe1, [...enc("http://ns.adobe.com/xap/1.0/"), 0,
    ...enc('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="51,3.0N" exif:GPSLongitude="13,44.0E"/></rdf:RDF></x:xmpmeta>')]);
  const exif = seg(0xe1, [...enc("Exif"), 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 0]);
  const iptc = seg(0xed, [...enc("Photoshop 3.0"), 0, ...enc("8BIM")]);
  const src = new Uint8Array([0xff, 0xd8, ...exif, ...xmp, ...iptc, ...base.slice(2)]);
  const scan = (b) => {
    const out = []; let i = 2;
    while (i + 4 <= b.length && b[i] === 0xff) {
      const m = b[i + 1]; if (m === 0xda || m === 0xd9) break;
      const len = (b[i + 2] << 8) | b[i + 3];
      out.push("FF" + m.toString(16).toUpperCase() + ":" + String.fromCharCode(...b.slice(i + 4, i + 4 + Math.min(28, len - 2))).replace(/[^\x20-\x7e]/g, ""));
      i += 2 + len;
    }
    return out;
  };
  const txt = (b) => new TextDecoder("latin1").decode(b);
  const { prepareImage } = await import("/lernkonto/src/lib/image.ts");
  const prepared = await prepareImage(new File([src], "foto.jpg", { type: "image/jpeg" }));
  const out = new Uint8Array(await prepared.blob.arrayBuffer());
  const result = {
    input_segments: scan(src),
    output_segments: scan(out),
    output_has_xmp: txt(out).includes("xap") || txt(out).includes("xmpmeta"),
    output_has_exif: txt(out).includes("Exif"),
    output_has_gps: txt(out).includes("GPS"),
    output_has_iptc: txt(out).includes("Photoshop") || txt(out).includes("8BIM"),
  };
  const ok = !result.output_has_xmp && !result.output_has_exif && !result.output_has_gps && !result.output_has_iptc;
  console.log(ok ? "METADATEN-TEST OK" : "METADATEN-TEST FAIL", result);
  return { ok, ...result };
})();
