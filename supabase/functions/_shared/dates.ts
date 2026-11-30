// Kalendertage als ISO-Strings "YYYY-MM-DD" in Europe/Berlin.

const berlinFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Heutiges Datum in Europe/Berlin. */
export function berlinToday(now: Date = new Date()): string {
  return berlinFormatter.format(now);
}

/** Stunde (0–23) in Europe/Berlin. */
export function berlinHour(now: Date = new Date()): number {
  const h = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Berlin",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(now);
  return Number(h);
}

function toUtcDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtcDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const d = toUtcDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUtcDate(d);
}

/** 1 = Montag … 7 = Sonntag */
export function isoWeekday(iso: string): number {
  const wd = toUtcDate(iso).getUTCDay();
  return wd === 0 ? 7 : wd;
}

/** Montag der Woche (Mo–So), in der `iso` liegt. */
export function weekStart(iso: string): string {
  return addDays(iso, 1 - isoWeekday(iso));
}

export function isWeekend(iso: string): boolean {
  return isoWeekday(iso) >= 6;
}
