// Gestaltung (SPEC-belohnungen 7): Freischaltung der Farbschemata nach Stufe. Die Liste muss zu
// src/lib/themes.ts passen (look_test.ts vergleicht beide Dateien).
export const THEME_UNLOCK: Record<string, number> = {
  karo: 1,
  ozean: 1,
  wald: 2,
  sonnenuntergang: 3,
  nacht: 4,
  neon: 5,
};
export const AVATARS = ["🦊", "🐼", "🐯", "🦉", "🐙", "🦄", "🐸", "🐧", "🐨", "🦁", "🐳", "🦋", "🐢", "🐝", "🚀", "⚽"];

export function themeAllowed(theme: string, level: number): boolean {
  const need = THEME_UNLOCK[theme];
  return need !== undefined && level >= need;
}
