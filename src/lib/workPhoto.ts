// „Rechenweg zeigen (Foto)“ nur, wo es Sinn ergibt (docs/DECISIONS.md 124): Mathematik, Physik, Chemie und
// Naturwissenschaften immer, Biologie nur bei Rechenaufgaben. In Sprachen und anderen Fächern ausgeblendet.
// Der Notizblock bleibt überall.

const ALWAYS = /^(mathe|mathematik|math|physik|chemie|nawi|naturwissenschaft(en)?|informatik)\b/;
const BIOLOGY = /^(bio|biologie)\b/;
/** Rechenaufgabe: Zahl mit Rechenzeichen, Prozent, Einheit mit Zahl oder ein typisches Verb. */
const CALC = /\d\s*[+\-−·*×:/=^%]\s*\d|\d\s*%|\b(berechne|rechne|wie viele|wie viel|prozent)\b/i;

export function showsWorkPhoto(subject: string, question: string): boolean {
  const s = subject.trim().toLowerCase();
  if (ALWAYS.test(s)) return true;
  if (BIOLOGY.test(s)) return CALC.test(question);
  return false;
}
