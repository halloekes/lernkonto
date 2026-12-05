// KI-Verbrauch schätzen (Elternbereich, nur Hauptkonto): reine Funktionen, getestet in ai_cost_test.ts.
// Preise stehen in family_settings.ai_price_table (USD pro Million Tokens). Beträge rechnen wir in
// Mikro-USD (1 = 0,000001 $) als ganze Zahlen. Modelle ohne Preis werden nicht geschätzt, sondern getrennt gezählt.

export interface ModelPrice {
  input: number;
  output: number;
  /** Zweite Preisstufe für lange Prompts: gilt, wenn input_tokens > long_above */
  long_above?: number;
  long_input?: number;
  long_output?: number;
}

export interface PriceTable {
  checked_on: string;
  source?: string;
  models: Record<string, ModelPrice>;
}

export interface CallRow {
  child_id: string;
  session_id: string | null;
  model: string;
  input_tokens: number;
  output_tokens: number;
  /** Kalendertag in Europe/Berlin */
  day: string;
}

/** Kosten eines Aufrufs in Mikro-USD, oder null, wenn für das Modell kein Preis hinterlegt ist. */
export function callCostMicro(table: PriceTable, model: string, inputTokens: number, outputTokens: number): number | null {
  const p = table.models?.[model];
  if (!p) return null;
  const long = p.long_above !== undefined && p.long_input !== undefined && p.long_output !== undefined && inputTokens > p.long_above;
  const inPrice = long ? p.long_input! : p.input;
  const outPrice = long ? p.long_output! : p.output;
  // Preis pro Million Tokens in USD = Mikro-USD pro Token
  return Math.round(Math.max(0, inputTokens) * inPrice + Math.max(0, outputTokens) * outPrice);
}

export interface UsageSummary {
  month: string;
  total_micro: number;
  budget_micro: number;
  /** Anteil am Budget, 0.84 = 84 % */
  ratio: number;
  warn: boolean;
  per_child: { id: string; name: string; micro: number; calls: number }[];
  units_completed: number;
  avg_per_unit_micro: number | null;
  calls_today: number;
  /** Aufrufe mit Modellen ohne Preis: nicht in den Summen enthalten */
  unknown_models: { model: string; calls: number }[];
  /** Eingestellte Modelle (MODEL_MAIN/MODEL_QUICK) ohne Preis in der Tabelle */
  missing_prices: string[];
  prices_checked_on: string;
}

export const WARN_RATIO = 0.8;

export function summarize(opts: {
  month: string;
  today: string;
  calls: CallRow[];
  children: { id: string; name: string }[];
  /** abgeschlossene Einheiten dieses Monats */
  completedSessions: string[];
  table: PriceTable;
  budgetUsd: number;
  configuredModels: string[];
}): UsageSummary {
  const { table } = opts;
  const perChild = new Map(opts.children.map((c) => [c.id, { id: c.id, name: c.name, micro: 0, calls: 0 }]));
  const unknown = new Map<string, number>();
  const completed = new Set(opts.completedSessions);
  let total = 0;
  let unitCost = 0;
  let callsToday = 0;
  for (const c of opts.calls) {
    if (!c.day.startsWith(opts.month)) continue;
    if (c.day === opts.today) callsToday++;
    const child = perChild.get(c.child_id) ?? { id: c.child_id, name: "", micro: 0, calls: 0 };
    perChild.set(c.child_id, child);
    child.calls++;
    const cost = callCostMicro(table, c.model, c.input_tokens, c.output_tokens);
    if (cost === null) {
      unknown.set(c.model, (unknown.get(c.model) ?? 0) + 1);
      continue;
    }
    total += cost;
    child.micro += cost;
    if (c.session_id && completed.has(c.session_id)) unitCost += cost;
  }
  const budget = Math.round(Math.max(0, opts.budgetUsd) * 1_000_000);
  const ratio = budget > 0 ? total / budget : 0;
  return {
    month: opts.month,
    total_micro: total,
    budget_micro: budget,
    ratio,
    warn: ratio >= WARN_RATIO,
    per_child: [...perChild.values()].filter((c) => c.name || c.calls > 0),
    units_completed: completed.size,
    avg_per_unit_micro: completed.size > 0 ? Math.round(unitCost / completed.size) : null,
    calls_today: callsToday,
    unknown_models: [...unknown.entries()].map(([model, calls]) => ({ model, calls })).sort((a, b) => b.calls - a.calls),
    missing_prices: [...new Set(opts.configuredModels.filter((m) => m && !table.models?.[m]))],
    prices_checked_on: table.checked_on,
  };
}
