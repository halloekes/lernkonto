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

// ---------------------------------------------------------------- Heute-Status (docs/DECISIONS.md 99)
// Der Zustand kommt vom Server (`today_state`): done, started, none, free.
export type TodayState = "done" | "started" | "none" | "free";
/** Startseite des Kindes, ganze Zeile. Bei „started“ ist der Text ein Link zur offenen Einheit. */
export const TODAY_CHILD: Record<TodayState, { lead: string; text: string }> = {
  done: { lead: "Heute:", text: "geschafft ✓" },
  started: { lead: "Heute:", text: "Einheit angefangen – mach sie fertig, dann zählt der Tag" },
  none: { lead: "Heute:", text: "noch keine Einheit" },
  free: { lead: "Heute schulfrei", text: "– Lernen zählt als Extra-Tag" },
};
/** Elternübersicht, kurz neben dem Namen des Kindes. */
export const TODAY_PARENT: Record<TodayState, string> = {
  done: "heute geschafft ✓",
  started: "heute angefangen, noch nicht fertig",
  none: "heute noch keine Einheit",
  free: "heute schulfrei",
};

// ---------------------------------------------------------------- Ausführliche Hilfe (docs/DECISIONS.md 88 ff.)
// Die mit „Server“ markierten Texte stehen gleich in supabase/functions/_shared/wording.ts (ein Deno-Test prüft das).

/** Knopf an jeder Aufgabe */
export const HELP_BUTTON = "Versteh ich nicht";
/** Knopf unter der Erklärung: Prüfaufgabe */
export const HELP_GOT_IT = "Jetzt hab ich’s 💡";
/** Knopf unter der Erklärung: neue, ausführlichere Erklärung */
export const HELP_AGAIN = "Erklär’s mir bitte nochmal ausführlicher";
/** Überschrift über der Erklärung */
export const HELP_TITLE = "Lass uns das in Ruhe anschauen";
/** Einleitung zur Prüfaufgabe */
export const HELP_CHECK_INTRO = "Probier’s gleich aus – eine ganz ähnliche Aufgabe:";
/** Wartetexte */
export const HELP_LOADING = "Ich schreib dir eine Erklärung …";
export const HELP_CHECK_LOADING = "Ich suche dir eine ähnliche Aufgabe …";
/** Hinweis, solange eine Erklärung offen ist */
export const HELP_OPEN_HINT = "Schau dir erst die Erklärung an – dann geht’s weiter.";
/** Server: Frust ernst nehmen (statt Ein-Satz-Hinweis) */
export const HELP_EMPATHY = "Verstehe, das nervt. Ich erklär’s dir in Ruhe.";
/** Server: nach der dritten Erklärung ohne Erfolg */
export const HELP_PARENTS = "Das schauen wir uns am besten mit Mama oder Papa an – ich hab’s für sie markiert.";
/** Server: Prüfaufgabe richtig */
export const HELP_PRAISE = "Super, jetzt hast du’s! 💡";
/** Server: Prüfaufgabe falsch, es folgt eine neue Erklärung */
export const HELP_CHECK_WRONG = "Noch nicht ganz – kein Problem. Ich erklär’s dir anders.";
/** Elternbereich: Überschrift */
export const STUCK_TITLE = "Hier hängt’s gerade";

// ---------------------------------------------------------------- Zusammenfassung (docs/DECISIONS.md 101, Server)
export const SUMMARY_ACCEPTED = "Danke dir – schön, dass du’s in eigenen Worten aufgeschrieben hast! ✓";
export const SUMMARY_SHORT = "Schreib noch ein paar Wörter dazu: Was hast du heute verstanden?";
export const SUMMARY_EXCUSE = "Ein, zwei eigene Sätze reichen – egal wie holprig. Was ist dir heute klarer geworden?";

// ---------------------------------------------------------------- Anders gelernt (docs/DECISIONS.md 104)
export type OtherKind = "tutoring" | "parents" | "exam" | "other";
export const OTHER_BUTTON = "Ich hab heute anders gelernt";
export const OTHER_TITLE = "Anders gelernt";
export const OTHER_INTRO = "Nachhilfe, mit Mama oder Papa, für eine Arbeit? Das zählt auch als Lerntag.";
/** Auswahl für das Kind (lang) */
export const OTHER_KIND_CHILD: Record<OtherKind, string> = {
  tutoring: "Nachhilfe",
  parents: "mit Mama oder Papa gelernt",
  exam: "selbst für eine Arbeit gelernt",
  other: "Sonstiges",
};
/** Kurzname für die Eltern */
export const OTHER_KIND_PARENT: Record<OtherKind, string> = {
  tutoring: "Nachhilfe",
  parents: "Mit Eltern gelernt",
  exam: "Für eine Arbeit gelernt",
  other: "Anders gelernt",
};
export const OTHER_DAY_LABEL = "Wann?";
export const OTHER_TODAY = "heute";
export const OTHER_YESTERDAY = "gestern (vergessen einzutragen)";
export const OTHER_NOTE_LABEL = "Was hast du gemacht? (ein kurzer Satz)";
export const OTHER_NOTE_PLACEHOLDER = "z. B. Brüche multiplizieren geübt";
export const OTHER_SUBMIT = "Eintragen";
export const OTHER_CANCEL = "Abbrechen";
export const OTHER_NONE_LEFT = "Heute und gestern zählen schon – mehr geht nicht.";
/** Elternzeile: „Nachhilfe – ‚Brüche multiplizieren geübt‘“ */
export const otherLine = (kind: OtherKind, note: string): string => `${OTHER_KIND_PARENT[kind]} – ‚${note}‘`;
export const OTHER_REVOKE = "Zurücknehmen";
export const OTHER_REVOKE_CONFIRM = "Eintrag zurücknehmen? Der Tag zählt dann nicht mehr, die Aura dafür wird wieder abgezogen.";
export const OTHER_REVOKED = "zurückgenommen";
// Server
export const OTHER_SAVED = "Stark, dass du drangeblieben bist – der Tag zählt! ✓";
export const OTHER_NOTE_SHORT = "Schreib kurz in ein paar Wörtern, was du gemacht hast.";
export const OTHER_DAY_TAKEN = "Für diesen Tag ist schon etwas eingetragen – der Tag zählt schon.";

// ---------------------------------------------------------------- Aufgaben nacheinander (docs/DECISIONS.md 109)
/** Kurzes Lob nach einer richtigen Antwort – abwechselnd, nie dasselbe zweimal hintereinander. */
export const PRAISE = [
  "Richtig! 🎯",
  "Stark, genau so! 💪",
  "Super gemacht! ⭐",
  "Treffer! ✓",
  "Läuft bei dir! 🚀",
  "Sauber gelöst! 👏",
  "Yes, passt! ✨",
  "Klasse! 🙌",
];
export const praiseFor = (n: number): string => PRAISE[((n % PRAISE.length) + PRAISE.length) % PRAISE.length];
export const taskProgress = (n: number, of: number): string => `Aufgabe ${n} von ${of}`;
export const TASK_CHECK = "Prüfen";
export const TASK_NEXT = "Weiter";
export const TASK_SECOND_TRY = "Zweiter Versuch – du schaffst das:";
export const TASK_DONE_HELP = "mit Hilfe";
export const TASK_SOLUTION = "Lösung";
export const TASK_TO_SUMMARY = "Weiter zur Zusammenfassung";
export const TASK_EMPTY = "Schreib eine Antwort – auch ein Versuch zählt. Wenn du nicht weiterkommst, tipp auf „Versteh ich nicht“.";
export const SOLUTION_PHOTO_BUTTON = "Rechenweg zeigen (Foto)";
export const SOLUTION_PHOTO_HINT = "Freiwillig: Wenn du eine Rückmeldung zu deinem Weg möchtest, fotografier ihn.";
export const SCRATCH_BUTTON = "Notizblock";
export const SCRATCH_TITLE = "Notizblock";
export const SCRATCH_PEN = "Stift";
export const SCRATCH_ERASER = "Radierer";
export const SCRATCH_UNDO = "Rückgängig";
export const SCRATCH_CLEAR = "Alles löschen";
export const SCRATCH_FULL = "Vollbild";
export const SCRATCH_SMALL = "Verkleinern";
export const SCRATCH_CLOSE = "Notizblock zu";
export const SCRATCH_NOTE = "Was du hier rechnest, schaut sich die KI beim Prüfen mit an.";
