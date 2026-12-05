// Aura-Form: wie sehr ein Kind gerade dranbleibt, 0–100 %. Reine Anzeige – sie bucht nichts und zieht
// nie Aura ab (star_ledger, Wünsche und Taschengeld bleiben unberührt). Reine Funktion, getestet in aura_form_test.ts.
//
// Grundlage sind die letzten 10 „Zähltage“, rückwärts ab heute:
// – jeder Schultag (Mo–Fr ohne Ferien/Feiertage) ist ein Zähltag, gelernt oder nicht;
// – ein schulfreier Tag (Wochenende, Ferien, Feiertag) ist nur dann ein Zähltag, wenn an ihm gelernt wurde
//   (wie bei der Serie: freie Tage ohne Lernen schaden nicht, freie Tage mit Lernen zählen mit);
// – heute zählt erst, wenn heute gelernt wurde (bis dahin ist der Tag noch offen, nicht verpasst).
// Gewichte fallen linear: der jüngste Zähltag zählt 10, der älteste 1. Form = Summe der Gewichte
// gelernter Zähltage / 55. Nach einer Pause sinkt die Form also schrittweise, jeder Lerntag hebt sie
// spürbar. Über Ferien bleibt sie stehen. Ohne Daten: 0 %.
import { addDays } from "./dates.ts";
import { isSchoolDay } from "./earnings.ts";

export const FORM_DAYS = 10;
const MAX_LOOKBACK_DAYS = 400;

/** Die bis zu 10 Zähltage, jüngster zuerst, mit „gelernt ja/nein“. */
export function formWindow(today: string, learned: Set<string>, holidays: Set<string>): { date: string; learned: boolean }[] {
  const out: { date: string; learned: boolean }[] = [];
  let d = learned.has(today) ? today : addDays(today, -1);
  for (let i = 0; i < MAX_LOOKBACK_DAYS && out.length < FORM_DAYS; i++) {
    const did = learned.has(d);
    if (did || isSchoolDay(d, holidays)) out.push({ date: d, learned: did });
    d = addDays(d, -1);
  }
  return out;
}

/** Aura-Form in Prozent (ganzzahlig, 0–100). */
export function auraForm(today: string, learnedDays: Iterable<string>, holidays: Iterable<string>): number {
  const learned = new Set(learnedDays);
  if (learned.size === 0) return 0;
  const win = formWindow(today, learned, new Set(holidays));
  const total = (FORM_DAYS * (FORM_DAYS + 1)) / 2;
  let sum = 0;
  win.forEach((day, i) => {
    if (day.learned) sum += FORM_DAYS - i;
  });
  return Math.round((sum / total) * 100);
}
