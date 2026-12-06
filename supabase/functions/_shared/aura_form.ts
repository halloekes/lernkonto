// Aura-Form: wie sehr ein Kind gerade dranbleibt, 0–100 %. Reine Anzeige – sie bucht nichts und zieht
// nie Aura ab (star_ledger, Wünsche und Taschengeld bleiben unberührt). Reine Funktion, getestet in aura_form_test.ts.
//
// Grundlage sind die letzten 10 „Zähltage“, rückwärts ab heute:
// – jeder Schultag (Mo–Fr ohne Ferien/Feiertage) ist ein Zähltag, gelernt oder nicht;
// – ein schulfreier Tag (Wochenende, Ferien, Feiertag) ist nur dann ein Zähltag, wenn an ihm gelernt wurde
//   (wie bei der Serie: freie Tage ohne Lernen schaden nicht, freie Tage mit Lernen zählen mit);
// – heute zählt erst, wenn heute gelernt wurde (bis dahin ist der Tag noch offen, nicht verpasst);
// – Tage vor dem ersten Tag mit der App (erste Einheit, `since`) zählen nicht (docs/DECISIONS.md 100):
//   ein neues Kind hat dann weniger als 10 Zähltage, und nur die werden bewertet.
// Gewichte fallen linear: der jüngste Zähltag zählt 10, der nächste 9 usw. Form = Summe der Gewichte
// gelernter Zähltage / Summe der Gewichte aller Zähltage im Fenster (bei 10 Zähltagen also / 55).
// Nach einer Pause sinkt die Form schrittweise, jeder Lerntag hebt sie spürbar. Über Ferien bleibt sie stehen.
// Ohne Lerntag: 0 %.
import { addDays } from "./dates.ts";
import { isSchoolDay } from "./streak.ts";

export const FORM_DAYS = 10;
const MAX_LOOKBACK_DAYS = 400;

/** Die bis zu 10 Zähltage ab `since` (inklusive), jüngster zuerst, mit „gelernt ja/nein“. */
export function formWindow(
  today: string,
  learned: Set<string>,
  holidays: Set<string>,
  since: string | null = null,
): { date: string; learned: boolean }[] {
  const out: { date: string; learned: boolean }[] = [];
  let d = learned.has(today) ? today : addDays(today, -1);
  for (let i = 0; i < MAX_LOOKBACK_DAYS && out.length < FORM_DAYS; i++) {
    if (since && d < since) break;
    const did = learned.has(d);
    if (did || isSchoolDay(d, holidays)) out.push({ date: d, learned: did });
    d = addDays(d, -1);
  }
  return out;
}

/**
 * Aura-Form in Prozent (ganzzahlig, 0–100).
 * `since`: erster Tag mit der App (Datum der ersten Einheit); ohne Angabe der früheste Lerntag.
 */
export function auraForm(
  today: string,
  learnedDays: Iterable<string>,
  holidays: Iterable<string>,
  since?: string | null,
): number {
  const learned = new Set(learnedDays);
  if (learned.size === 0) return 0;
  const first = [since ?? null, ...learned].filter((x): x is string => !!x).sort()[0];
  const win = formWindow(today, learned, new Set(holidays), first);
  let total = 0;
  let sum = 0;
  win.forEach((day, i) => {
    total += FORM_DAYS - i;
    if (day.learned) sum += FORM_DAYS - i;
  });
  return total === 0 ? 0 : Math.round((sum / total) * 100);
}
