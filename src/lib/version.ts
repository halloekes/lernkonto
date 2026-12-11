// Versionsabgleich App ↔ Server (docs/DECISIONS.md 118). Gleiche Stufe wie supabase/functions/_shared/version.ts.
// Antwortet der Server mit 426 („App zu alt“), holt die App die neue Version und lädt neu – höchstens einmal pro
// Minute, damit sie bei einem Fehler nicht in einer Schleife neu lädt.
export const API_LEVEL = 2;
export const VERSION_HEADER = "x-sigma-api";

const KEY = "sigma:reload-at";

/** Darf jetzt neu geladen werden? (nicht öfter als einmal pro Minute) */
export function reloadAllowed(last: number | null, now: number): boolean {
  return last === null || !Number.isFinite(last) || now - last > 60_000;
}

/** Neue Version holen (Service Worker aktualisieren) und neu laden. */
export async function reloadToNewVersion(): Promise<void> {
  const last = Number(sessionStorage.getItem(KEY) ?? "NaN");
  if (!reloadAllowed(Number.isFinite(last) ? last : null, Date.now())) return;
  sessionStorage.setItem(KEY, String(Date.now()));
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
  } catch {
    // ohne Service Worker (z. B. im Test) einfach neu laden
  }
  window.location.reload();
}
