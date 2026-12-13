import { describe, expect, it } from "vitest";
import { showsWorkPhoto } from "./workPhoto";

describe("Rechenweg-Foto nach Fach", () => {
  it("Mathe und Naturwissenschaften: ja", () => {
    for (const s of ["Mathe", "Mathematik", "mathematik ", "Physik", "Chemie", "NaWi"]) expect(showsWorkPhoto(s, "Was ist x?")).toBe(true);
  });
  it("Biologie nur bei Rechenaufgaben", () => {
    expect(showsWorkPhoto("Biologie", "Ein Herz schlägt 70-mal pro Minute. Wie viele Schläge sind es in 3 Minuten?")).toBe(true);
    expect(showsWorkPhoto("Bio", "Berechne 12 · 4")).toBe(true);
    expect(showsWorkPhoto("Biologie", "Wie heißt das Organ, das Blut pumpt?")).toBe(false);
  });
  it("Sprachen und andere Fächer: nein", () => {
    for (const s of ["Englisch", "Deutsch", "Französisch", "Latein", "Geschichte", "Erdkunde", "Musik"]) expect(showsWorkPhoto(s, "Berechne 2 + 3")).toBe(false);
  });
});
