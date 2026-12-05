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
