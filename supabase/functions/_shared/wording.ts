// Sichtbare Namen und feste Texte in Server-Antworten. Muss zu src/lib/wording.ts passen (wording_test.ts prüft das).
export const AURA = "Aura";

// Ausführliche Hilfe (docs/DECISIONS.md 88 ff.)
export const HELP_EMPATHY = "Verstehe, das nervt. Ich erklär’s dir in Ruhe.";
export const HELP_PARENTS = "Das schauen wir uns am besten mit Mama oder Papa an – ich hab’s für sie markiert.";
export const HELP_PRAISE = "Super, jetzt hast du’s! 💡";
export const HELP_CHECK_WRONG = "Noch nicht ganz – kein Problem. Ich erklär’s dir anders.";
export const HELP_OPEN_HINT = "Schau dir erst die Erklärung an – dann geht’s weiter.";

// Zusammenfassung (docs/DECISIONS.md 101)
export const SUMMARY_ACCEPTED = "Danke dir – schön, dass du’s in eigenen Worten aufgeschrieben hast! ✓";
export const SUMMARY_SHORT = "Schreib noch ein paar Wörter dazu: Was hast du heute verstanden?";
export const SUMMARY_EXCUSE = "Ein, zwei eigene Sätze reichen – egal wie holprig. Was ist dir heute klarer geworden?";

// Anders gelernt (docs/DECISIONS.md 104)
export const OTHER_SAVED = "Stark, dass du drangeblieben bist – der Tag zählt! ✓";
export const OTHER_NOTE_SHORT = "Schreib kurz in ein paar Wörtern, was du gemacht hast.";
export const OTHER_DAY_TAKEN = "Für diesen Tag ist schon etwas eingetragen – der Tag zählt schon.";

// Aura von Hand nachtragen (Elternbereich)
export const MANUAL_DATE_BAD = "Bitte wähl ein gültiges Datum.";
export const MANUAL_DATE_FUTURE = "Nachtragen geht nur für heute oder vergangene Tage.";
export const MANUAL_STARS_BAD = "Der Betrag ist eine ganze Zahl von 1 bis 500.";
export const MANUAL_REASON_SHORT = "Bitte schreib kurz einen Grund (3 bis 200 Zeichen).";
export const MANUAL_NOT_MANAGED = "Nachtragen dürfen nur Eltern, die dieses Kind verwalten.";
export const MANUAL_STARS_OFF = "Für dieses Kind ist Aura Farming ausgeschaltet.";

// Falsche Antworten: Tipp statt Erklärung (docs/DECISIONS.md 115)
export const TIP_FALLBACK = "Lies die Aufgabe nochmal in Ruhe: Was ist gegeben, was ist gesucht? Fang mit dem ersten kleinen Schritt an.";
export const TIP_NONE_LEFT = "Mehr Tipps gibt’s bei dieser Aufgabe nicht – versuch’s nochmal oder lass dir den Lösungsweg zeigen.";
export const HELP_BACK_TO_TASK = "Super! Dann probier die Aufgabe jetzt nochmal selbst.";

// Versionsabgleich und Abschluss (docs/DECISIONS.md 118 f.)
export const CLIENT_TOO_OLD = "Sigma Brain wird aktualisiert …";
/** {n} = Nummer der offenen Aufgabe */
export const TASK_STILL_OPEN = "Aufgabe {n} ist noch offen – ich bring dich hin.";
export const TASKS_NOT_READY = "Die Aufgaben sind noch nicht fertig – ich bring dich hin.";

// Fairere Bewertung (docs/DECISIONS.md 122): richtig, aber anders geschrieben als üblich. {x} = übliche Form
export const ANSWER_FORM_NOTE = "Kleiner Tipp: Üblich schreibt man „{x}“.";

// „Noch ein Schwung?“ (docs/DECISIONS.md 125)
export const EXTRA_NOT_YET = "Mach erst die Aufgaben fertig, dann gibt’s Nachschub.";
export const EXTRA_LIMIT = "Drei Extra-Schwünge sind geschafft – jetzt noch die Zusammenfassung.";

// Wunschvorschläge der Kinder (docs/DECISIONS.md 120 ff.)
export const PROPOSAL_TITLE_BAD = "Gib deinem Wunsch einen Namen (höchstens 60 Zeichen).";
export const PROPOSAL_NOTE_LONG = "Die Notiz ist zu lang (höchstens 300 Zeichen).";
export const PROPOSAL_STARS_BAD = "Der Aura-Vorschlag ist eine ganze Zahl von 1 bis 10000 – oder lass das Feld leer.";
export const PROPOSAL_STARS_OFF = "Wünsche vorschlagen geht nur mit Aura Farming.";
export const PROPOSAL_LIMIT = "Du hast schon 5 Vorschläge, die auf Freigabe warten. Warte, bis Mama oder Papa sie angeschaut haben.";
export const PROPOSAL_SAVED = "Danke! Dein Vorschlag wartet jetzt auf Freigabe.";
