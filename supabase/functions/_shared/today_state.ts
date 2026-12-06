// Was heute noch fehlt – für die Startseite des Kindes und die Elternübersicht (docs/DECISIONS.md 99).
// Reine Funktion, getestet in today_state_test.ts. Die Texte dazu stehen in src/lib/wording.ts.
export type TodayState = "done" | "started" | "none" | "free";

/**
 * done: heute mindestens eine Einheit abgeschlossen (zählt immer, auch an schulfreien Tagen);
 * started: eine Einheit von heute ist angefangen, aber nicht fertig;
 * free: schulfreier Tag (Wochenende, Feiertag, Ferien) ohne Einheit – Lernen zählt als Extra-Tag;
 * none: Schultag, noch keine Einheit.
 */
export function todayState(o: { doneToday: boolean; openSession: boolean; schoolDay: boolean }): TodayState {
  if (o.doneToday) return "done";
  if (o.openSession) return "started";
  return o.schoolDay ? "none" : "free";
}
