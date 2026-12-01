// Geldbeträge sind immer Integer in Cent.

export function euro(cents: number): string {
  const sign = cents < 0 ? "−" : "";
  const abs = Math.abs(Math.trunc(cents));
  const e = Math.floor(abs / 100);
  const c = String(abs % 100).padStart(2, "0");
  return `${sign}${e.toLocaleString("de-DE")},${c} €`;
}

/** "1,50" oder "1.50" oder "2" → Cent; null bei ungültiger Eingabe. */
export function parseEuro(input: string): number | null {
  const s = input.trim().replace(/\s|€/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [e, c = ""] = s.split(".");
  return Number(e) * 100 + Number(c.padEnd(2, "0"));
}

const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

/** "2026-12-03" → "Do, 3.12." */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[wd]}, ${d}.${m}.`;
}

export function dayWord(n: number): string {
  return n === 1 ? "Tag" : "Tage";
}

/** Aktuelle Stunde (0–23) in Europe/Berlin. */
export function berlinHour(now = new Date()): number {
  const h = Number(new Intl.DateTimeFormat("de-DE", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Berlin" }).format(now));
  return Number.isFinite(h) ? h : 12;
}
