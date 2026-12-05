// KI-Verbrauch (Elternbereich, nur Hauptkonto): Typen der Antwort von `ai_usage` und Formatierung.
// Beträge kommen in Mikro-USD (ganze Zahlen, 1 = 0,000001 $).

export interface AiUsage {
  month: string;
  total_micro: number;
  budget_micro: number;
  ratio: number;
  warn: boolean;
  per_child: { id: string; name: string; micro: number; calls: number }[];
  units_completed: number;
  avg_per_unit_micro: number | null;
  calls_today: number;
  unknown_models: { model: string; calls: number }[];
  missing_prices: string[];
  prices_checked_on: string;
}

export const CONSOLE_USAGE_URL = "https://platform.claude.com/spending/api-usage";

const usd2 = new Intl.NumberFormat("de-DE", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd4 = new Intl.NumberFormat("de-DE", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** „3,42 $“; Kleinstbeträge mit bis zu vier Nachkommastellen („0,0042 $“), damit nicht alles 0,00 $ heißt. */
export function usd(micro: number): string {
  const v = micro / 1_000_000;
  if (v > 0 && v < 0.01) return usd4.format(v);
  return usd2.format(v);
}

/** Prozent am Budget, ganzzahlig („84 %“). */
export function percent(ratio: number): string {
  return `${Math.round(ratio * 100)} %`;
}

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
export function monthName(yyyyMm: string): string {
  return MONTHS[Number(yyyyMm.slice(5, 7)) - 1] ?? yyyyMm;
}
