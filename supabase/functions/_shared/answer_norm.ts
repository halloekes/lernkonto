// Fairere Bewertung (docs/DECISIONS.md 122): korrigieren ja, wegen Kleinigkeiten ablehnen nein.
// 1. Apostrophe vereinheitlichen, bevor geprüft wird (iPhone-Tastatur schreibt ’ statt ').
// 2. Sicherheitsnetz nach der KI: Stimmt die Antwort nach Normalisierung (Groß-/Kleinschreibung, Satzzeichen am
//    Ende, Kurz-/Langform, „was'nt“ statt „wasn't“) mit dem Ergebnis der Musterlösung überein, ist sie richtig –
//    auch wenn die KI „falsch“ gesagt hat. Das Netz macht nur aus falsch richtig, nie umgekehrt.

const APOSTROPHES = /[’‘`´ʼ′]/g;

/** Alle Apostroph-Varianten (’ ‘ ` ´ ʼ ′) werden zu '. */
export function normalizeApostrophes(s: string): string {
  return s.replace(APOSTROPHES, "'");
}

/** Leicht normalisiert: Apostrophe, Anführungszeichen außen, Kleinschreibung, Leerzeichen, Satzzeichen am Ende. */
export function loose(s: string): string {
  return normalizeApostrophes(s)
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["„“”«»']+|["„“”«»']+$/g, "")
    .replace(/\s*[.!?;:,]+$/, "")
    .trim();
}

const NOT_SPECIAL: Record<string, string> = { "can't": "can not", "won't": "will not", "shan't": "shall not", "ain't": "am not" };
const PRONOUN_IS = /\b(he|she|it|that|there|what|who|where|here)'s\b/g;

/** Kurzformen ausgeschrieben, typische Apostroph-Vertipper („was'nt“) korrigiert; „cannot“ = „can not“. */
export function canonical(s: string): string {
  let t = loose(s)
    .replace(/\b(\w+)'nt\b/g, "$1n't") // was'nt → wasn't
    .replace(/\b(\w+)n' t\b/g, "$1n't")
    .replace(/\bcannot\b/g, "can not");
  t = t.replace(/\b(can't|won't|shan't|ain't)\b/g, (m) => NOT_SPECIAL[m]);
  t = t.replace(/\b(\w+)n't\b/g, "$1 not")
    .replace(/\bi'm\b/g, "i am")
    .replace(/\b(\w+)'re\b/g, "$1 are")
    .replace(/\b(i|you|we|they|he|she|it)'ve\b/g, "$1 have")
    .replace(/\b(i|you|we|they|he|she|it|that|there)'ll\b/g, "$1 will")
    .replace(/\blet's\b/g, "let us")
    .replace(PRONOUN_IS, "$1 is");
  return t.replace(/\s+/g, " ").trim();
}

/** Gleiche Antwort wie das Ergebnis, bis auf Kleinigkeiten? Leeres Ergebnis → nie. */
export function sameAnswer(answer: string, result: string): boolean {
  const r = canonical(result);
  return r.length > 0 && canonical(answer) === r;
}

/**
 * Hat die Antwort eine Kleinigkeit, die einen Lernhinweis wert ist (Kurz-/Langform, Apostroph-Vertipper)?
 * Groß-/Kleinschreibung und Satzpunkt allein sind keinen Hinweis wert.
 */
export function differsInForm(answer: string, result: string): boolean {
  return sameAnswer(answer, result) && loose(answer) !== loose(result);
}
