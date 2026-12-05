// Preistabelle für die KI-Verbrauchsschätzung: Umwandlung zwischen gespeichertem JSON und Formularzeilen.
// Gleiche Regeln wie private.valid_ai_price_table in der Datenbank (die prüft zusätzlich).

export interface ModelPrice { input: number; output: number; long_above?: number; long_input?: number; long_output?: number }
export interface PriceTable { checked_on: string; source?: string; models: Record<string, ModelPrice> }
export interface PriceRow { model: string; input: string; output: string; long_above: string; long_input: string; long_output: string }

const num = (v: number | undefined) => (v === undefined ? "" : String(v).replace(".", ","));

export function priceRows(t: PriceTable): PriceRow[] {
  return Object.entries(t.models ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([model, p]) => ({
    model, input: num(p.input), output: num(p.output), long_above: num(p.long_above), long_input: num(p.long_input), long_output: num(p.long_output),
  }));
}

function parseNum(s: string): number | null {
  const t = s.trim().replace(/\s/g, "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

const MODEL_RE = /^[a-z0-9][a-z0-9._:@/-]{0,79}$/;

export function parsePriceRows(rows: PriceRow[]): { models: Record<string, ModelPrice> } | { error: string } {
  const models: Record<string, ModelPrice> = {};
  const filled = rows.filter((r) => r.model.trim() || r.input.trim() || r.output.trim());
  if (filled.length > 20) return { error: "Höchstens 20 Modelle." };
  for (const r of filled) {
    const name = r.model.trim();
    if (!MODEL_RE.test(name)) return { error: `Der Modellname „${name}“ ist ungültig (nur Kleinbuchstaben, Ziffern, Punkt und Bindestrich, z. B. claude-sonnet-5-5).` };
    if (models[name]) return { error: `„${name}“ steht doppelt in der Liste.` };
    const input = parseNum(r.input);
    const output = parseNum(r.output);
    const ok = (n: number | null) => n !== null && !Number.isNaN(n) && n >= 0 && n <= 1000;
    if (!ok(input) || !ok(output)) return { error: `Bitte für „${name}“ Input- und Output-Preis als Zahl zwischen 0 und 1000 eintragen.` };
    const p: ModelPrice = { input: input!, output: output! };
    const la = parseNum(r.long_above);
    const li = parseNum(r.long_input);
    const lo = parseNum(r.long_output);
    if (la !== null || li !== null || lo !== null) {
      if (la === null || Number.isNaN(la) || la < 1 || !Number.isInteger(la) || !ok(li) || !ok(lo)) {
        return { error: `Die Stufe für lange Prompts bei „${name}“ braucht alle drei Angaben: ab wie vielen Tokens, Input- und Output-Preis.` };
      }
      p.long_above = la;
      p.long_input = li!;
      p.long_output = lo!;
    }
    models[name] = p;
  }
  return { models };
}
