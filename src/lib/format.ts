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
