// Versionsabgleich App ↔ Server (docs/DECISIONS.md 118). Die App schickt bei jedem Aufruf ihre Schnittstellen-Stufe
// im Header „x-sigma-api“. Ist sie älter als MIN_CLIENT_LEVEL (oder fehlt sie, wie bei App-Ständen vor dem
// 11.12.2026), antwortet der Server mit 426 und „reload“: Die App lädt dann die neue Version. So können eine alte,
// zwischengespeicherte App und ein neuer Server nicht mehr auseinanderlaufen (Anlass: Einheit hing auf „Fertig“).
// Bei jeder Änderung, die alte App-Stände falsch bedienen würde, beide Stufen erhöhen (hier und src/lib/version.ts).
export const API_LEVEL = 2;
export const MIN_CLIENT_LEVEL = 2;
export const VERSION_HEADER = "x-sigma-api";

/** Aufrufe ohne App (Sicherung per GitHub Action, Schuldaten per pg_cron) prüfen ihr eigenes Token. */
export const MACHINE_ROUTES = new Set(["backup_export", "sync_school"]);

export function clientTooOld(route: string, header: string | null): boolean {
  if (MACHINE_ROUTES.has(route)) return false;
  const level = Number(header ?? "");
  return !Number.isInteger(level) || level < MIN_CLIENT_LEVEL;
}
