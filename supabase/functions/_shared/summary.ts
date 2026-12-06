// Zusammenfassung am Ende einer Einheit (docs/DECISIONS.md 101). Die Prüfung soll nur Ausreden abfangen
// („weiß nicht“, Unsinn, Themenfremdes, ein Wort) – jeder ernsthafte Versuch mit Bezug zum Thema zählt,
// auch unvollständig, holprig oder fachlich ungenau. Reine Funktionen, getestet in summary_test.ts.
import { SUMMARY_ACCEPTED } from "./wording.ts";

/** Mindestlänge: 3 Wörter. */
export const MIN_WORDS = 3;

export function wordCount(s: string): number {
  return s.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Offensichtliche Ausrede oder Gekritzel – wird ohne KI abgelehnt und zählt nicht als Versuch. */
export function isExcuse(s: string): boolean {
  const t = s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  if (!t) return true;
  if (/^(ich )?(weiß|weiss|wei) (es )?(nicht|nich|net|nix)( mehr)?( so genau)?$/.test(t)) return true;
  if (/^(keine|kein) (ahnung|plan|idee|lust)( mehr)?$/.test(t)) return true;
  if (/^(ich )?(weiß|weiss) (es )?nicht( keine ahnung)?( ehrlich)?$|^(weiß|weiss) nicht keine ahnung( ehrlich)?$/.test(t)) return true;
  if (/^(nix|nichts|egal|idk|bla( bla)*|hä|keine ahnung keine ahnung)$/.test(t)) return true;
  // nur ein Zeichen wiederholt oder kein einziger Vokal in einem langen Wort („asdfghjkl“)
  if (/^(.)\1+$/.test(t.replace(/\s/g, ""))) return true;
  if (t.split(" ").every((w) => w.length >= 5 && !/[aeiouäöüy]/.test(w))) return true;
  return false;
}

/** Was im Code vor der KI passiert: zu kurz oder Ausrede → freundlich nochmal, ohne KI-Aufruf. */
export function precheck(s: string): "short" | "excuse" | null {
  if (isExcuse(s)) return "excuse";
  if (wordCount(s) < MIN_WORDS) return "short";
  return null;
}

export const SUMMARY_RULES = `Prüfe die Zusammenfassung des Kindes. Sinn der Prüfung ist nur, Ausreden abzufangen.
– ok = true für jeden ernsthaften Versuch mit Bezug zum Thema – auch wenn er unvollständig, holprig formuliert oder fachlich ungenau ist.
– ok = false nur bei: „weiß nicht“ o. Ä., Unsinn, Themenfremdem, wörtlich kopierten Aufgabentexten oder nur einem Wort.
– Im Zweifel ok = true. Verlange keine Fachbegriffe, keine Vollständigkeit, kein „warum hilft das“ und keine Beispiele.
„unsinn“: true nur, wenn der Text leer, Gekritzel oder offensichtlicher Unsinn ist.
„kommentar“: Bei ok = true ein kurzer, warmer Satz, der würdigt, was das Kind verstanden hat. Eine kleine Korrektur höchstens als freundlicher Zusatz („Kleiner Tipp: …“), nie als Aufforderung, nochmal zu schreiben.
Bei ok = false ein freundlicher Satz, der sagt, dass ein, zwei eigene Sätze zum Thema reichen.
„sorge“: true, wenn der Text Anzeichen von Belastung oder Gefahr zeigt.`;

/**
 * Endgültige Entscheidung. `attempt` = wievielter von der KI geprüfter Versuch (1, 2, …).
 * Spätestens der zweite Versuch wird akzeptiert, wenn er nicht offensichtlicher Unsinn ist – kein drittes Nachbessern.
 */
export function decide(attempt: number, ai: { ok: boolean; unsinn: boolean; kommentar: string }): { ok: boolean; kommentar: string } {
  if (ai.ok) return { ok: true, kommentar: ai.kommentar || SUMMARY_ACCEPTED };
  if (attempt >= 2 && !ai.unsinn) return { ok: true, kommentar: SUMMARY_ACCEPTED };
  return { ok: false, kommentar: ai.kommentar };
}
