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

/** Bytes lesbar, deutsch: 980 B, 96 KB, 12,3 MB, 1,05 GB (Basis 1024). */
export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = Math.max(0, bytes);
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const digits = i === 0 || v >= 100 ? 0 : v >= 10 ? 1 : 2;
  return `${v.toLocaleString("de-DE", { maximumFractionDigits: digits })} ${units[i]}`;
}

/** Ab dieser Größe des Sicherungs-Repos warnt der Elternbereich (GitHub empfiehlt Repos unter 1 GB). */
export const BACKUP_WARN_BYTES = 1024 ** 3;
