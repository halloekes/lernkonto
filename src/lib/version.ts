// Versionsabgleich App ↔ Server (docs/DECISIONS.md 118, 127). Gleiche Stufe wie supabase/functions/_shared/version.ts.
// Der Server lehnt nur App-Stände unter MIN_CLIENT_LEVEL ab (426); die Stufe wird nur angehoben, wenn es gar nicht
// anders geht – laufende Einheiten mit der vorherigen App-Version müssen weiter funktionieren. Neu laden steuert
// pwa.ts (nie mitten in einer Einheit), höchstens einmal pro Minute, damit es bei einem Fehler keine Schleife gibt.
export const API_LEVEL = 2;
export const VERSION_HEADER = "x-sigma-api";

export const RELOAD_KEY = "sigma:reload-at";

/** Darf jetzt neu geladen werden? (nicht öfter als einmal pro Minute) */
export function reloadAllowed(last: number | null, now: number): boolean {
  return last === null || !Number.isFinite(last) || now - last > 60_000;
}

export const RETURN_CHECK_MS = 30 * 60 * 1000;
export const STUCK_AFTER_MS = 10_000;

/** Jetzt übernehmen? Nur mit wartender Version und ohne laufende Einheit. */
export function shouldApply(s: { waiting: boolean; unitActive: boolean; applying: boolean }): boolean {
  return s.waiting && !s.unitActive && !s.applying;
}

/** Beim Zurückkehren prüfen, wenn die App länger als 30 Minuten im Hintergrund war. */
export function checkOnReturn(hiddenAt: number | null, now: number): boolean {
  return hiddenAt !== null && now - hiddenAt > RETURN_CHECK_MS;
}
