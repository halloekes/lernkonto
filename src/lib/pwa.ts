// Startseiten-App aktuell halten (docs/DECISIONS.md 118): Der Service Worker aktualisiert sich selbst
// (registerType „autoUpdate“); sobald eine neue Version übernimmt, lädt die Seite neu. Geprüft wird beim Start,
// jedes Mal, wenn die App wieder in den Vordergrund kommt, und sonst stündlich – eine auf dem Handy offen
// gelassene App bleibt so nicht tagelang auf einem alten Stand.
import { registerSW } from "virtual:pwa-register";

export function keepAppFresh() {
  if (!("serviceWorker" in navigator)) return;
  registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      const check = () => reg.update().catch(() => undefined);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") check();
      });
      setInterval(check, 60 * 60 * 1000);
    },
  });
}
