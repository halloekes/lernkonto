// Gestaltung (SPEC-belohnungen 7): Farbschemata und Profil-Emojis für die Kinderansicht.
// Zwei Schemata sind von Anfang an da, die übrigen kommen mit den Stufen (unabhängig von Sternen).
// Die Freischalt-Stufen stehen gleich in supabase/functions/_shared/look.ts (ein Test vergleicht beide).
// Jedes Schema erfüllt WCAG AA für Text (Test in lib.test.ts), Rotstift-Kommentare bleiben lesbar.

export type ThemeId = "karo" | "ozean" | "wald" | "sonnenuntergang" | "nacht" | "neon";

export interface Theme {
  id: ThemeId;
  name: string;
  unlock: number; // ab dieser Stufe wählbar
  dark: boolean;
  /** null = Standard aus styles.css (Karopapier, folgt dem Hell/Dunkel des Geräts) */
  vars: Record<string, string> | null;
}

const KARO_LIGHT = {
  "--paper": "#fbfaf5", "--page": "#ffffff", "--ink": "#1f2430", "--muted": "#5b6272", "--line": "#d9dbe2",
  "--correct": "#c62828", "--marker": "#fff36b", "--marker-ink": "#1f2430", "--accent": "#1f4fbf", "--accent-ink": "#ffffff",
  "--ok": "#1d7a3a", "--warn-bg": "#fff4e5", "--warn-ink": "#7a4100",
};
const KARO_DARK = {
  "--paper": "#16171b", "--page": "#1f2026", "--ink": "#e8e9ee", "--muted": "#a3a8b6", "--line": "#353845",
  "--correct": "#ff8a80", "--marker": "#6b5f00", "--marker-ink": "#fff9c4", "--accent": "#8fb0ff", "--accent-ink": "#10131a",
  "--ok": "#7ed79a", "--warn-bg": "#3a2a12", "--warn-ink": "#ffd8a0",
};
/** Nur für den Kontrast-Test: die Standardfarben aus styles.css. */
export const KARO_REFERENCE = { light: KARO_LIGHT, dark: KARO_DARK };

export const THEMES: Theme[] = [
  { id: "karo", name: "Karopapier", unlock: 1, dark: false, vars: null },
  {
    id: "ozean", name: "Ozean", unlock: 1, dark: false,
    vars: {
      "--paper": "#eaf4fa", "--page": "#ffffff", "--grid": "rgba(30, 110, 160, 0.13)", "--ink": "#0f2a3a", "--muted": "#3f5b6b",
      "--line": "#cfe0ea", "--margin-red": "#e2574c", "--correct": "#b3261e", "--marker": "#a6e6f2", "--marker-ink": "#0f2a3a",
      "--accent": "#0b6e99", "--accent-ink": "#ffffff", "--ok": "#1d7a3a", "--warn-bg": "#fff4e5", "--warn-ink": "#7a4100", "--focus": "#0b6e99",
    },
  },
  {
    id: "wald", name: "Wald", unlock: 2, dark: false,
    vars: {
      "--paper": "#eff5ea", "--page": "#ffffff", "--grid": "rgba(60, 120, 60, 0.13)", "--ink": "#1d2b1f", "--muted": "#4a5c4d",
      "--line": "#d3dfd0", "--margin-red": "#d1573f", "--correct": "#b3261e", "--marker": "#cdeeb0", "--marker-ink": "#1d2b1f",
      "--accent": "#2c6a2c", "--accent-ink": "#ffffff", "--ok": "#1d6e33", "--warn-bg": "#fff4e5", "--warn-ink": "#7a4100", "--focus": "#2c6a2c",
    },
  },
  {
    id: "sonnenuntergang", name: "Sonnenuntergang", unlock: 3, dark: false,
    vars: {
      "--paper": "#fff2ea", "--page": "#fffdfb", "--grid": "rgba(200, 100, 60, 0.13)", "--ink": "#2e1d1a", "--muted": "#6b4a42",
      "--line": "#f0d6cb", "--margin-red": "#e2574c", "--correct": "#b3261e", "--marker": "#ffd0a3", "--marker-ink": "#2e1d1a",
      "--accent": "#a8400f", "--accent-ink": "#ffffff", "--ok": "#1d7a3a", "--warn-bg": "#fff4e5", "--warn-ink": "#7a4100", "--focus": "#a8400f",
    },
  },
  {
    id: "nacht", name: "Nacht", unlock: 4, dark: true,
    vars: {
      "--paper": "#0f1424", "--page": "#182036", "--grid": "rgba(140, 170, 230, 0.08)", "--ink": "#e6ecff", "--muted": "#a9b3cf",
      "--line": "#2c3654", "--margin-red": "#d9645b", "--correct": "#ff8a80", "--marker": "#3d4a8a", "--marker-ink": "#f0f3ff",
      "--accent": "#9db4ff", "--accent-ink": "#0f1424", "--ok": "#7ed79a", "--warn-bg": "#3a2a12", "--warn-ink": "#ffd8a0", "--focus": "#9db4ff",
    },
  },
  {
    id: "neon", name: "Neon", unlock: 5, dark: true,
    vars: {
      "--paper": "#0b0b10", "--page": "#15151f", "--grid": "rgba(255, 0, 200, 0.09)", "--ink": "#f2f2f7", "--muted": "#b8b8cc",
      "--line": "#2e2e40", "--margin-red": "#ff4fa3", "--correct": "#ff7eb6", "--marker": "#00e5ff", "--marker-ink": "#001a1f",
      "--accent": "#39ff88", "--accent-ink": "#00140a", "--ok": "#39ff88", "--warn-bg": "#2e2410", "--warn-ink": "#ffe08a", "--focus": "#00e5ff",
    },
  },
];

export const AVATARS = ["🦊", "🐼", "🐯", "🦉", "🐙", "🦄", "🐸", "🐧", "🐨", "🦁", "🐳", "🦋", "🐢", "🐝", "🚀", "⚽"];

export function themeById(id: string | null | undefined): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

/** Farbschema auf die ganze Seite anwenden (nur Kinderansicht); `null` stellt den Standard wieder her. */
export function applyTheme(id: string | null | undefined, root: HTMLElement = document.documentElement): void {
  for (const t of THEMES) for (const k of Object.keys(t.vars ?? {})) root.style.removeProperty(k);
  root.style.removeProperty("color-scheme");
  const t = themeById(id);
  if (!t.vars) return;
  for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(k, v);
  root.style.setProperty("color-scheme", t.dark ? "dark" : "light");
}

// --- Kontrast nach WCAG 2.1 ---
function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Paare aus Schrift- und Hintergrundfarbe, die in der App vorkommen. */
export const TEXT_PAIRS: [string, string][] = [
  ["--ink", "--page"], ["--ink", "--paper"], ["--muted", "--page"], ["--muted", "--paper"],
  ["--correct", "--page"], ["--marker-ink", "--marker"], ["--accent-ink", "--accent"], ["--accent", "--page"],
  ["--ok", "--page"], ["--warn-ink", "--warn-bg"], ["--page", "--ok"], ["--page", "--correct"],
];
