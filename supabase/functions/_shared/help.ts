// Ausführliche Hilfe, wenn ein Kind feststeckt (docs/DECISIONS.md 88 ff.). Reine Funktionen, getestet in help_test.ts.

/** Höchstens so viele Erklärungen pro Aufgabe; danach freundlich abbrechen und für die Eltern markieren. */
export const MAX_EXPLANATIONS = 3;

const STUCK_PHRASES = [
  "keine ahnung", "kein plan", "keinen plan", "keine idee", "kp", "ka", "k a", "idk", "weiss nicht", "weis nicht", "weiß nicht",
  "weiss ich nicht", "weiß ich nicht", "versteh ich nicht", "verstehe ich nicht", "versteh ich net", "verstehe das nicht",
  "versteh das nicht", "nicht verstanden", "gar nicht verstanden", "check ich nicht", "checke ich nicht", "raff ich nicht",
  "hab keine ahnung", "null ahnung", "keinen schimmer", "kein schimmer", "hilfe", "keine lust", "egal", "hä", "hae", "haeh", "häh",
];
const FRUST = /\b(g+r{2,}h*|a+r+g+h+|m+a+n+o+|boa+h+|u+g+h+|n+e+r+v+t?|mist|bl(oe|ö)d|doof|hass|schei(ss|ß)|kacke?|menno)\b/i;
const NEGATIVE = /\b(nicht|nix|nichts|kein|keine|nie|gar)\b/i;

function normalize(s: string): string {
  return s.toLowerCase().replace(/[.,;:!?…'’"„“()\-_/]+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Antwort, die eher „ich steck fest“ heißt als ein Lösungsversuch: leer, nur Satzzeichen, „keine Ahnung“,
 * „versteh ich nicht“, Frust („GRRR“, „boah nervt“) oder Geschrei in Großbuchstaben mit Verneinung
 * („ICH CHECK DAS NICHT“). Ein echter Versuch in Großbuchstaben („NaCl“, „BERLIN“) zählt nicht.
 */
export function isStuckAnswer(raw: string | null | undefined): boolean {
  const s = (raw ?? "").trim();
  if (!s) return true;
  if (/^[?!.…\s-]+$/.test(s)) return true;
  const n = normalize(s);
  if (!n) return true;
  for (const p of STUCK_PHRASES) {
    // kurze Wörter („ka“, „kp“, „egal“, „hilfe“, „hä“) nur, wenn sie allein stehen („Erste Hilfe“ ist eine Antwort)
    if (p.length <= 5) {
      if (n === p) return true;
      continue;
    }
    if (n === p || n.startsWith(p + " ") || n.endsWith(" " + p) || n.includes(" " + p + " ")) return true;
  }
  if (FRUST.test(n)) return true;
  const letters = s.replace(/[^A-Za-zÄÖÜäöüß]/g, "");
  const upper = s.replace(/[^A-ZÄÖÜ]/g, "");
  if (letters.length >= 8 && upper.length / letters.length >= 0.8 && NEGATIVE.test(n)) return true;
  return false;
}

export type HelpStatus = "explaining" | "checking" | "understood" | "parents";

/** „Erklär’s mir bitte nochmal ausführlicher“: neue Erklärung oder – nach der dritten – an die Eltern. */
export function afterAgain(explanations: number): "explain" | "parents" {
  return explanations >= MAX_EXPLANATIONS ? "parents" : "explain";
}

/** Prüfaufgabe ausgewertet: richtig → verstanden; falsch → neue Erklärung, nach der dritten an die Eltern. */
export function afterCheck(explanations: number, correct: boolean): "understood" | "explain" | "parents" {
  if (correct) return "understood";
  return afterAgain(explanations);
}

/** Themen vergleichbar machen: „Brüche kürzen“ = „Kürzen von Brüchen“ (Wortanfänge, sortiert, ohne Füllwörter). */
export function topicKey(topic: string): string {
  const stop = new Set(["von", "der", "die", "das", "den", "dem", "des", "mit", "und", "oder", "beim", "bei", "zum", "zur", "ein", "eine", "einer", "im", "in", "am", "an", "auf"]);
  const words = normalize(topic).split(" ").filter((w) => w.length >= 3 && !stop.has(w));
  return [...new Set(words.map((w) => w.slice(0, 5)))].sort().join(" ");
}

/**
 * Themen, bei denen das Kind in mehreren Einheiten festgesteckt hat (mindestens `minSessions` verschiedene
 * Einheiten). Neueste Bezeichnung gewinnt. Ohne Thema zählt nichts.
 */
export function persistentTopics(
  rows: { session_id: string; topic: string; created_at: string }[],
  minSessions = 2,
): string[] {
  const groups = new Map<string, { sessions: Set<string>; label: string; last: string }>();
  for (const r of rows) {
    const key = topicKey(r.topic);
    if (!key) continue;
    const g = groups.get(key) ?? { sessions: new Set<string>(), label: r.topic.trim(), last: "" };
    g.sessions.add(r.session_id);
    if (r.created_at >= g.last) {
      g.last = r.created_at;
      g.label = r.topic.trim();
    }
    groups.set(key, g);
  }
  return [...groups.values()].filter((g) => g.sessions.size >= minSessions).sort((a, b) => b.last.localeCompare(a.last)).map((g) => g.label);
}

/** Aufgabe erledigt: im ersten Versuch richtig oder der zweite Versuch (bzw. die Hilfe) ist abgeschlossen. */
export function isResolved(t: { correct_1: boolean | null; correct_2: boolean | null }): boolean {
  return t.correct_1 === true || t.correct_2 !== null;
}
