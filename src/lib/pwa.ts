// Updates ohne Unterbrechung (docs/DECISIONS.md 127). Der Service Worker wartet mit einer neuen Version
// (registerType „prompt“), bis die App sie übernimmt:
// – geprüft wird beim Öffnen, beim Zurückkehren in die App nach mehr als 30 Minuten und sonst stündlich;
// – liegt eine neue Version bereit und läuft KEINE Einheit, übernimmt die App sie sofort: kurz „Sigma Brain wird
//   aktualisiert …“, Service Worker aktivieren, Seite neu laden. Die Kinder müssen nichts tun;
// – während einer Einheit nie: das Update kommt, sobald die Einheit verlassen wird (fertig, abgebrochen, zur
//   Startseite) oder beim nächsten Öffnen. Der Server bleibt mit der vorherigen App-Version kompatibel;
// – nur wenn das Neuladen nicht klappt: großer Hinweis über den ganzen Bildschirm.
import { registerSW } from "virtual:pwa-register";
import { UPDATE_RUNNING, UPDATE_STUCK } from "./wording";
import { checkOnReturn, reloadAllowed, RELOAD_KEY, shouldApply, STUCK_AFTER_MS } from "./version";

const state = { waiting: false, unitActive: false, applying: false };
let update: ((reload?: boolean) => Promise<void>) | null = null;

function overlay(id: string, text: string, big: boolean) {
  document.getElementById("sigma-update")?.remove();
  const el = document.createElement("div");
  el.id = "sigma-update";
  el.dataset.testid = id;
  el.setAttribute("role", "alert");
  el.className = big ? "update-overlay stuck" : "update-overlay";
  el.textContent = text;
  document.body.appendChild(el);
}

function maybeApply() {
  if (!shouldApply(state)) return;
  state.applying = true;
  // gerade erst neu geladen und trotzdem noch alt: nicht in einer Schleife neu laden, sondern Hinweis zeigen
  const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? "NaN");
  if (!reloadAllowed(Number.isFinite(last) ? last : null, Date.now())) return overlay("update-stuck", UPDATE_STUCK, true);
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  overlay("update-overlay", UPDATE_RUNNING, false);
  // Klappt das Neuladen nicht (z. B. iOS hält die alte Version fest): deutlicher Hinweis, App neu öffnen
  setTimeout(() => overlay("update-stuck", UPDATE_STUCK, true), STUCK_AFTER_MS);
  if (update) void update(true).catch(() => window.location.reload());
  else window.location.reload();
}

/** Die Einheit meldet sich an (Seite offen) und ab (verlassen). Danach wird ein wartendes Update übernommen. */
export function setUnitActive(active: boolean) {
  state.unitActive = active;
  if (!active) maybeApply();
}

export function unitActive(): boolean {
  return state.unitActive;
}

/** Server meldet „App zu alt“: wie eine wartende Version behandeln (nie mitten in der Einheit). */
export function newVersionNeeded() {
  state.waiting = true;
  maybeApply();
}

export function keepAppFresh() {
  if (!("serviceWorker" in navigator)) return;
  let hiddenAt: number | null = null;
  update = registerSW({
    immediate: true,
    onNeedRefresh() {
      state.waiting = true;
      maybeApply();
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      const check = () => reg.update().catch(() => undefined);
      check();
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") hiddenAt = Date.now();
        else if (checkOnReturn(hiddenAt, Date.now())) check();
      });
      setInterval(check, 60 * 60 * 1000);
    },
  });
}
