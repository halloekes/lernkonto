// Spielelemente in der Kinder-Ansicht: Typen (vom Server berechnet) und die Begrüßung.
// Alles belohnt Dranbleiben und Neugier, nie richtige Antworten.

export type DayState = "done" | "missed" | "free" | "open" | "future";

export interface Progress {
  week: { date: string; label: string; state: DayState }[];
  /** Taschengeld an: Weg zum Serienbonus. Sterne an: Wochenziel mit Sternen. Nichts an: Wochenziel ohne Betrag. */
  goals: Goal[];
  level: { level: number; name: string; emoji: string; units: number; next_at: number | null; next_name: string | null; progress: number };
  stickers: { id: string; emoji: string; title: string; text: string; earned: boolean; have: number; need: number }[];
}

export type Goal =
  | { kind: "bonus"; filled: number; of: number; days_left: number; bonus_cents: number }
  | { kind: "week"; filled: number; of: number; days_left: number; stars?: number };

/** Sterne-Stand (nur vorhanden, wenn Sterne für das Kind an sind). */
export interface Stars {
  balance: number;
  reserved: number;
  credited?: { unit?: number; exam_bonus?: number; week_goal?: number };
}

export interface GreetingInput {
  name: string;
  hour: number;
  today: string; // YYYY-MM-DD, für eine pro Tag feste Auswahl
  streak: number;
  doneToday: boolean;
  goal: { kind: "bonus" | "week"; days_left: number } | null;
  examToday: boolean;
}

function pick<T>(list: T[], seed: string): T {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}

/** Begrüßung: Überschrift plus ein motivierender Satz. Pro Tag stabil, damit sie nicht bei jedem Laden springt. */
export function greeting(g: GreetingInput): { title: string; line: string } {
  const hello = g.hour < 5 ? "Hallo" : g.hour < 11 ? "Guten Morgen" : g.hour < 18 ? pick(["Hallo", "Hi", "Hey"], g.today) : "Guten Abend";
  const emoji = g.hour < 11 ? "☀️" : g.hour < 18 ? "👋" : "🌙";
  const title = `${hello}, ${g.name}! ${emoji}`;

  let line: string;
  if (g.doneToday) {
    line = pick([
      "Heute hast du’s schon geschafft – stark! 💪",
      "Erledigt für heute. Darauf kannst du stolz sein! ✨",
      "Haken dran! Morgen geht’s weiter. 🙌",
    ], g.today);
  } else if (g.examToday) {
    line = "Heute ist eine Arbeit dran – du schaffst das! 🍀";
  } else if (g.goal?.kind === "bonus" && g.goal.days_left === 1 && g.streak > 0) {
    line = "Heute wartet dein Serienbonus – nur noch eine Einheit! 🎁";
  } else if (g.goal?.kind === "week" && g.goal.days_left === 1) {
    line = "Heute erreichst du dein Wochenziel – nur noch eine Einheit! 🏁";
  } else if (g.streak >= 2) {
    line = pick([
      `Deine Serie steht bei ${g.streak} Tagen 🔥 Halt sie heute am Leben!`,
      `${g.streak} Tage am Stück – Wahnsinn! Machst du heute weiter? 🔥`,
      `Schon ${g.streak} Tage dabei. Dein Feuer brennt! 🔥`,
    ], g.today);
  } else if (g.streak === 1) {
    line = "Gestern warst du dabei – heute wird Tag 2 deiner Serie! 🔥";
  } else {
    line = pick([
      "Schön, dass du da bist! Heute startest du eine neue Serie. 🌱",
      "10 Minuten reichen – leg einfach los! 🚀",
      "Neuer Tag, neue Serie. Los geht’s! 🌱",
    ], g.today);
  }
  return { title, line };
}

/** Name für die Ansprache: Spitzname, sonst der erste Vorname. */
export function callName(nickname: string | null | undefined, displayName: string): string {
  return nickname?.trim() || displayName.trim().split(/\s+/)[0] || displayName;
}

/** Startseite: merkt sich beim allerersten Besuch die schon vorhandenen Sticker, damit später nur
 *  wirklich neue gefeiert werden. Nur Komfort pro Gerät; ohne Speicher passiert einfach nichts. */
export function primeStickers(earnedIds: string[], key: string): void {
  try {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(earnedIds));
  } catch {
    /* ohne Speicher keine „neu“-Markierung */
  }
}

/** Abschluss-Seite: Sticker, die auf diesem Gerät noch nicht gefeiert wurden; danach als gesehen merken. */
export function newStickers(earnedIds: string[], key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    const seen = new Set<string>(raw === null ? [] : JSON.parse(raw));
    localStorage.setItem(key, JSON.stringify(earnedIds));
    return earnedIds.filter((id) => !seen.has(id));
  } catch {
    return [];
  }
}
