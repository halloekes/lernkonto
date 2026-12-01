import { describe, expect, it } from "vitest";
import { dayWord, euro, parseEuro, shortDate } from "./format";
import { createSseParser } from "./sse";
import { targetSize } from "./imageSize";

describe("euro", () => {
  it("formatiert Cent als Euro", () => {
    expect(euro(0)).toBe("0,00 €");
    expect(euro(105)).toBe("1,05 €");
    expect(euro(123456)).toBe("1.234,56 €");
    expect(euro(-700)).toBe("−7,00 €");
  });
  it("liest Eingaben", () => {
    expect(parseEuro("1,50")).toBe(150);
    expect(parseEuro("2")).toBe(200);
    expect(parseEuro("0.05")).toBe(5);
    expect(parseEuro("7 €")).toBe(700);
    expect(parseEuro("abc")).toBeNull();
    expect(parseEuro("1,555")).toBeNull();
  });
});

describe("Datum", () => {
  it("kurzes Datum mit Wochentag", () => {
    expect(shortDate("2026-12-03")).toBe("Do, 3.12.");
    expect(dayWord(1)).toBe("Tag");
    expect(dayWord(3)).toBe("Tage");
  });
});

describe("SSE-Parser", () => {
  it("setzt Ereignisse über Chunk-Grenzen zusammen", () => {
    const events: unknown[] = [];
    const parse = createSseParser((e) => events.push(e));
    parse('data: {"t":"Hal');
    parse('lo"}\n\ndata: {"t":" Welt"}\n');
    parse('\ndata: {"done":true}\n\n');
    expect(events).toEqual([{ t: "Hallo" }, { t: " Welt" }, { done: true }]);
  });
});

describe("Bildgröße", () => {
  it("verkleinert auf 2000 px lange Kante, vergrößert nie", () => {
    expect(targetSize(4032, 3024)).toEqual({ width: 2000, height: 1500 });
    expect(targetSize(3024, 4032)).toEqual({ width: 1500, height: 2000 });
    expect(targetSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

import { chunks, speakable } from "./speech";

describe("Vorlesen", () => {
  it("schreibt Rechenausdrücke vorlesbar um", () => {
    expect(speakable("3/4 · 2 = 6/4")).toBe("3 durch 4 mal 2 gleich 6 durch 4");
    expect(speakable("12 : 3 und x² und √9")).toBe("12 geteilt durch 3 und x hoch 2 und Wurzel aus 9");
    expect(speakable("– erster Punkt\n– zweiter")).toBe("erster Punkt\nzweiter");
    expect(speakable("Text [[SORGE]]")).toBe("Text");
  });
  it("teilt lange Texte in Sätze", () => {
    expect(chunks("Eins. Zwei! Drei?\nVier")).toEqual(["Eins.", "Zwei!", "Drei?", "Vier"]);
    expect(chunks("a".repeat(500)).every((c) => c.length <= 220)).toBe(true);
  });
});
