// Sichtbare Namen an EINER Stelle. Ein späterer Wechsel (App-Name, Name der Belohnung) passiert nur hier
// (und in supabase/functions/_shared/wording.ts für Server-Meldungen; ein Deno-Test hält beide gleich).
// Interne Bezeichner bleiben unverändert: stars_enabled, star_ledger, stars_per_unit, /wuensche …

export const APP_NAME = "Sigma Brain";
export const APP_DESCRIPTION = "Jeden Tag ein bisschen Schulstoff – und eine Belohnung fürs Dranbleiben.";

/** Name der Belohnungseinheit. Kein Plural: „10 Aura“, „die Aura“. */
export const AURA = "Aura";
export const AURA_ICON = "✨";
/** Name des ganzen Belohnungssystems (Aura, Wunschliste, Einlösungen). */
export const AURA_SYSTEM = "Aura Farming";

/** „10 Aura“ */
export const aura = (n: number): string => `${n} ${AURA}`;
/** „+10 Aura ✨“ */
export const auraPlus = (n: number): string => `+${n} ${AURA} ${AURA_ICON}`;
/** „✨ 10 Aura“ (Stand) */
export const auraBadge = (n: number): string => `${AURA_ICON} ${n} ${AURA}`;

/** Name der Dranbleib-Anzeige (0–100 %). Reine Anzeige, zieht nie Aura ab. */
export const AURA_FORM = "Aura-Form";
/**
 * Sprüche je Stufe, aufsteigend nach Untergrenze in Prozent. Kein Schimpfen, keine Verlust-Botschaften.
 * Hier ändern, um Stufen oder Sprüche anzupassen.
 */
export const AURA_FORM_LEVELS: { from: number; text: string }[] = [
  { from: 0, text: "Aura im Keller" },
  { from: 25, text: "Aura lädt …" },
  { from: 50, text: "Solide Aura" },
  { from: 80, text: "Max Aura ✨" },
];
/** Spruch zur Aura-Form in Prozent. */
export function auraFormText(percent: number): string {
  let text = AURA_FORM_LEVELS[0].text;
  for (const l of AURA_FORM_LEVELS) if (percent >= l.from) text = l.text;
  return text;
}
