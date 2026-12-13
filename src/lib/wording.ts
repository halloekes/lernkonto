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
/** Knopf unter der Erklärung: zurück zur selben Aufgabe */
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
export type OtherKind = "tutoring" | "parents" | "exam" | "other" | "parent_added";
export const OTHER_BUTTON = "Ich hab heute anders gelernt";
export const OTHER_TITLE = "Anders gelernt";
export const OTHER_INTRO = "Nachhilfe, mit Mama oder Papa, für eine Arbeit? Das zählt auch als Lerntag.";
/** Auswahl für das Kind (lang) */
export const OTHER_KIND_CHILD: Record<OtherKind, string> = {
  tutoring: "Nachhilfe",
  parents: "mit Mama oder Papa gelernt",
  exam: "selbst für eine Arbeit gelernt",
  other: "Sonstiges",
  parent_added: "von Mama oder Papa nachgetragen",
};
/** Kurzname für die Eltern */
export const OTHER_KIND_PARENT: Record<OtherKind, string> = {
  tutoring: "Nachhilfe",
  parents: "Mit Eltern gelernt",
  exam: "Für eine Arbeit gelernt",
  other: "Anders gelernt",
  parent_added: "Von Eltern nachgetragen",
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
/** Hinweise in der Aura-Farming-Karte, solange heute bzw. gestern noch kein Lerntag zählt */
export const OTHER_NUDGE_TODAY = "Nachhilfe gehabt oder anders gelernt?";
export const OTHER_NUDGE_TODAY_LINK = "Eintragen";
export const OTHER_NUDGE_YESTERDAY = "Gestern Nachhilfe oder anders gelernt? Heute kannst du’s noch nachtragen.";
export const OTHER_NUDGE_YESTERDAY_LINK = "Für gestern eintragen";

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

// ---------------------------------------------------------------- Aura-Regeln und Nachträge (docs/DECISIONS.md 112 f.)
export const AURA_RULES_TITLE = "Aura-Regeln";
export const AURA_RULES_INTRO = "Gilt für die ganze Familie – alle Kinder bekommen gleich viel. Änderungen gelten ab sofort, schon Verdientes bleibt, wie es ist.";
export const AURA_RULES_READONLY = "Ändern dürfen nur Eltern, die mindestens ein Kind verwalten.";
export const AURA_RULES_NOTE = "Für richtige Antworten in Einheiten und Prüfaufgaben gibt es keine Aura – belohnt wird das Dranbleiben. Einzige Ausnahme ist die Blitzrunde.";
export interface AuraRules {
  stars_per_unit: number;
  stars_other: number | null;
  stars_exam_bonus: number;
  stars_week_goal: number;
  stars_blitz_per_correct: number;
  week_goal_days: number;
  stars_extra_round: number;
}
/** Blitzrunde: 5 Fragen, höchstens einmal pro Tag */
export const BLITZ_QUESTIONS = 5;
/** Ungefähr pro Woche bei `days` Lerntagen mit Einheit: Tage × Einheit + Wochenziel (wenn erreicht); Blitzrunde getrennt (höchstens). */
export function weeklyAura(r: AuraRules, days = 5): { base: number; blitzMax: number } {
  const base = days * r.stars_per_unit + (days >= r.week_goal_days ? r.stars_week_goal : 0);
  return { base, blitzMax: days * BLITZ_QUESTIONS * r.stars_blitz_per_correct };
}
export const auraRulesPreview = (r: AuraRules, days = 5): string => {
  const w = weeklyAura(r, days);
  return `So viel ${AURA} gibt es ungefähr pro Woche bei ${days} Lerntagen: ${w.base} ${AURA}` +
    (w.blitzMax > 0 ? `, mit Blitzrunden bis zu ${w.base + w.blitzMax}.` : ".");
};
export const MANUAL_TITLE = `${AURA} nachtragen`;
export const MANUAL_INTRO = "Zum Beispiel für Nachhilfe, ein Referat oder Lernen, das nicht in der App war. Nur für Kinder, die du verwaltest.";
export const MANUAL_LEARN = "Diesen Tag auch als Lerntag zählen (Serie, Aura-Form, Wochenziel, Teamziel)";
export const MANUAL_SUBMIT = "Nachtragen";
export const MANUAL_LIST_TITLE = "Letzte Nachträge";
export const MANUAL_REVOKE_CONFIRM = "Nachtrag zurücknehmen? Die Aura wird per Gegenbuchung wieder abgezogen; zählte der Tag dadurch als Lerntag, zählt er nicht mehr.";
export const manualSaved = (stars: number, learn: "no" | "added" | "already"): string =>
  `Nachgetragen: ${auraPlus(stars)}.` +
  (learn === "added" ? " Der Tag zählt jetzt als Lerntag." : learn === "already" ? " Der Tag zählte schon als Lerntag." : "");
/** Aura-Verlauf des Kindes: „+30 Aura – von Papa nachgetragen: Nachhilfe 7.12.“ */
export const manualLine = (stars: number, by: string, reason: string): string =>
  `+${stars} ${AURA} – von ${by || "deinen Eltern"} nachgetragen: ${reason}`;
export const MANUAL_NOTE_OK = "Super, danke!";
export const AURA_HISTORY_TITLE = `${AURA}-Verlauf`;
export const AURA_KIND_LABEL: Record<string, string> = {
  unit: "Lerntag", exam_bonus: "Üben auf eine Arbeit", week_goal: "Wochenziel geschafft", blitz: "Blitzrunde",
  other: "Anders gelernt", other_revoke: "Anders gelernt – zurückgenommen", manual: "Nachgetragen",
  manual_revoke: "Nachtrag zurückgenommen", extra_round: "Extra-Schwung", redeem: "Wunsch eingelöst", redeem_cancel: "Wunsch zurückgegeben", correction: "Korrektur",
};
// Server
export const MANUAL_DATE_BAD = "Bitte wähl ein gültiges Datum.";
export const MANUAL_DATE_FUTURE = "Nachtragen geht nur für heute oder vergangene Tage.";
export const MANUAL_STARS_BAD = "Der Betrag ist eine ganze Zahl von 1 bis 500.";
export const MANUAL_REASON_SHORT = "Bitte schreib kurz einen Grund (3 bis 200 Zeichen).";
export const MANUAL_NOT_MANAGED = "Nachtragen dürfen nur Eltern, die dieses Kind verwalten.";
export const MANUAL_STARS_OFF = "Für dieses Kind ist Aura Farming ausgeschaltet.";

// ---------------------------------------------------------------- Falsche Antworten: Tipp statt Erklärung (docs/DECISIONS.md 115 ff.)
/** Kurze Meldung bei einer falschen Antwort – keine Erklärung, kein Lösungsweg. Abwechselnd. */
export const WRONG = [
  "Das stimmt leider noch nicht.",
  "Noch nicht ganz.",
  "Hm, das passt noch nicht.",
  "Leider noch nicht richtig.",
];
export const wrongFor = (n: number): string => WRONG[((n % WRONG.length) + WRONG.length) % WRONG.length];
export const TIP_BUTTON = "Tipp bitte";
export const RETRY_BUTTON = "Nochmal versuchen";
export const REVEAL_BUTTON = "Keine Ahnung – zeig mir den Lösungsweg";
export const STILL_LOST_BUTTON = "Versteh ich trotzdem nicht";
export const TIP_LOADING = "Ich überleg mir einen Tipp …";
export const tipLabel = (n: number): string => `Tipp ${n}`;
export const attemptsLeft = (n: number): string => (n === 1 ? "Noch 1 Versuch." : `Noch ${n} Versuche.`);
export const TASK_WAY = "So geht’s";
export const TASK_REVEALED_AUTO = "Drei Versuche sind um – hier ist der Lösungsweg. Schau ihn dir in Ruhe an.";
/** Markierung erledigter Aufgaben (Kind und Eltern) */
export const OUTCOME_LABEL: Record<"ok" | "tip" | "help" | "revealed", string> = {
  ok: "richtig",
  tip: "mit Tipp",
  help: "mit Erklärung",
  revealed: "Lösung angesehen",
};
export const TASKS_PER_UNIT_LABEL = "Aufgaben pro Einheit";
// Server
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

// Updates ohne Unterbrechung (docs/DECISIONS.md 127)
export const UPDATE_RUNNING = "Sigma Brain wird aktualisiert …";
export const UPDATE_STUCK = "Neue Version! Schließ die App (von unten nach oben wischen) und öffne sie neu.";

// „Noch ein Schwung?“ (docs/DECISIONS.md 125)
export const extraQuestion = (stars: number): string =>
  `Stark! Willst du noch einen Schwung ähnlicher Übungsaufgaben?${stars > 0 ? ` (+${stars} ${AURA})` : ""}`;
export const EXTRA_YES = "Ja, her damit!";
export const EXTRA_NO = "Nein, Schluss für heute";
export const EXTRA_LOADING = "Neue Aufgaben werden erstellt …";
export const extraBooked = (stars: number): string => `Extra-Schwung geschafft: +${stars} ${AURA}`;
export const extraRoundsLabel = (n: number): string => (n === 1 ? "1 Extra-Schwung" : `${n} Extra-Schwünge`);
export const EXTRA_ROUND_RULE = `${AURA} pro abgeschlossenem Extra-Schwung`;
// Lösungsweg mit Bezug auf die Antworten des Kindes (docs/DECISIONS.md 123)
export const REVEAL_NOTE_LABEL = "Dein Fehler";

// Wunschvorschläge der Kinder (docs/DECISIONS.md 120 ff.)
export const PROPOSAL_TITLE_BAD = "Gib deinem Wunsch einen Namen (höchstens 60 Zeichen).";
export const PROPOSAL_NOTE_LONG = "Die Notiz ist zu lang (höchstens 300 Zeichen).";
export const PROPOSAL_STARS_BAD = "Der Aura-Vorschlag ist eine ganze Zahl von 1 bis 10000 – oder lass das Feld leer.";
export const PROPOSAL_STARS_OFF = "Wünsche vorschlagen geht nur mit Aura Farming.";
export const PROPOSAL_LIMIT = "Du hast schon 5 Vorschläge, die auf Freigabe warten. Warte, bis Mama oder Papa sie angeschaut haben.";
export const PROPOSAL_SAVED = "Danke! Dein Vorschlag wartet jetzt auf Freigabe.";
export const PROPOSE_BUTTON = "Wunsch vorschlagen";
export const PROPOSE_TITLE = "Wunsch vorschlagen";
export const PROPOSE_INTRO = "Mama oder Papa schauen sich deinen Vorschlag an und legen fest, wie viel Aura er kostet.";
export const PROPOSE_SUBMIT = "Vorschlagen";
export const PROPOSALS_TITLE = "Meine Vorschläge";
export const PROPOSAL_WAITING = "wartet auf Freigabe";
export const PROPOSAL_DECLINED = "nicht freigegeben";
export const PROPOSAL_HIDE = "Ausblenden";
export const proposalApprovedNote = (title: string, stars: number): string => `Dein Wunsch ‚${title}‘ ist jetzt auf der Liste – ${stars} Aura`;
export const PROPOSAL_NOTE_OK = "Super!";
export const PARENT_PROPOSALS_TITLE = "Wunschvorschläge";
export const PROPOSAL_APPROVE = "Freigeben";
export const PROPOSAL_DECLINE = "Ablehnen";
export const PROPOSAL_DECLINE_MESSAGE = "Kurze Nachricht ans Kind (optional)";
