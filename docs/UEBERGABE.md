# Übergabe Sigma Brain – Phase 1

Die App heißt seit dem 5.12.2026 **Sigma Brain** (vorher „Lernkonto“), die Sterne heißen **Aura**, das ganze Belohnungssystem **Aura Farming**. Geändert sind nur sichtbare Texte und das App-Symbol; Adresse, Repo und Datenbank heißen weiter „lernkonto“. Die sichtbaren Namen stehen zentral in `src/lib/wording.ts` (Server-Meldungen: `supabase/functions/_shared/wording.ts`).

**Seit dem 5.12.2026 gibt es kein Taschengeld-Konto mehr in der App.** Belohnt wird nur noch über **Aura Farming**: Das Kind sammelt Aura fürs Dranbleiben und löst sie auf seiner Wunschliste ein. Taschengeld ist dabei ein ganz normaler Wunsch, z. B. „5 € Taschengeld – 500 Aura“. Alle früheren Buchungen, Kontostände und Auszahlungen bleiben in der Datenbank erhalten (und in der nächtlichen Sicherung), die App zeigt sie nur nicht mehr an.

## Die App

**https://halloekes.github.io/lernkonto/**

Funktioniert im Browser auf Handy, Tablet und Computer. Alles, was die Kinder eingeben und fotografieren, siehst du im Elternbereich.

## 1. Dein Elternkonto anlegen (einmalig)

1. Öffne **https://halloekes.github.io/lernkonto/#/einrichten**
2. Gib den Einrichtungscode ein, den ich dir im Chat genannt habe. Er funktioniert genau einmal.
3. Familienname, dein Name, deine E-Mail und ein Passwort (mindestens 8 Zeichen). Fertig – du bist direkt im Elternbereich.

## 2. Kinderkonten und zweites Elternkonto anlegen

Elternbereich → **Konten**:

- **Kind anlegen:** Name, Klasse, E-Mail, Passwort. Ohne eigene Mail-Adresse nimm deine Gmail-Adresse mit Zusatz, z. B. `deinname+kind1@gmail.com`. Es werden keine Mails verschickt; die Adresse ist nur der Login-Name.
- **Weiteres Elternkonto anlegen:** genauso, mit der Adresse des anderen Elternteils. Alle Elternkonten sehen alle Kinder der Familie. Sie stehen unter *Konten → Elternkonten*.
- **Wer verwaltet welches Kind:** Unter *Konten → Elternkonten* steht bei jedem Elternkonto pro Kind ein Häkchen „verwaltet“. Nur wer das Häkchen hat, kann bei diesem Kind Optionen schalten, Klasse/Name/Spitzname ändern, das Passwort setzen und Wunsch-Einlösungen bestätigen. Die Häkchen setzt nur das **Hauptkonto** (das zuerst angelegte Elternkonto). Ein neu angelegtes Elternkonto verwaltet zunächst kein Kind – danach die passenden Häkchen setzen. Die bisherigen Elternkonten verwalten nach dem Update alle Kinder.
- Passwort vergessen? Unter Konten beim Kind auf **Ändern** → neues Passwort eintragen (nur bei Kindern, die du verwaltest).
- **Eigenes Passwort ändern:** Jedes Elternteil unter *Konten → Mein Passwort ändern* (bisheriges Passwort, neues mit mindestens 8 Zeichen, zweimal).
- **Spitzname:** beim Kind auf **Ändern** → „Spitzname“ (z. B. „Kiki“ für Kim). Damit begrüßt die App das Kind.

## 3. Was du den Kindern sagen musst

- **Adresse:** halloekes.github.io/lernkonto – am besten als App auf den Home-Bildschirm legen:
  - **iPhone (Safari):** Seite öffnen → Teilen-Symbol (Quadrat mit Pfeil) → „Zum Home-Bildschirm“ → „Hinzufügen“.
  - **Android (Chrome):** Seite öffnen → Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.
  - **Schon auf dem Home-Bildschirm (noch als „Lernkonto“)?** Name und Symbol aktualisieren sich dort nicht von selbst. Einmal das alte Symbol löschen (lange drücken → „App entfernen“ bzw. „Deinstallieren“ – dabei gehen keine Daten verloren, alles liegt auf dem Server) und die Seite wie oben neu hinzufügen. Danach heißt sie „Sigma Brain“ mit dem neuen Gehirn-Symbol (Quelldateien in `design/icons/`). Angemeldet ist man danach eventuell neu.
- **Login:** die E-Mail und das Passwort, die du beim Anlegen vergeben hast. Das Handy merkt sich die Anmeldung.
- **Ablauf, jeden Tag 10–15 Minuten:** Fach antippen → aufschreiben, wo es hakt → Fotos vom Heft/Buch/Tafel (mindestens eins, so viele wie nötig) → Erklärung lesen (bis zu 5 Nachfragen) → 4 Aufgaben (einstellbar), eine nach der anderen, mit sofortiger Rückmeldung (siehe „Aufgaben“ unten) → 1–2 Sätze Zusammenfassung → fertig. Die Zusammenfassung wird nur auf Ausreden geprüft („weiß nicht“, Unsinn, Themenfremdes, ein, zwei Wörter): Jeder ernsthafte Versuch zum Thema zählt, auch holprig oder fachlich ungenau. Spätestens der zweite Versuch wird angenommen, es gibt kein drittes Nachbessern. Mit eingeschaltetem Aura Farming gibt es dafür Aura.
- **Wenn’s hakt:** Bei einer falschen Antwort kommt nur eine kurze Meldung („Das stimmt leider noch nicht.“) und drei Knöpfe: **„Tipp bitte“** (ein kurzer Hinweis, dann dieselbe Aufgabe nochmal), **„Nochmal versuchen“** und **„Keine Ahnung – zeig mir den Lösungsweg“**. Höchstens 3 Versuche und 2 Tipps pro Aufgabe; nach dem 3. falschen Versuch kommt der Lösungsweg von selbst. Wer etwas gar nicht versteht, tippt auf **„Versteh ich nicht“**: Dann kommt eine ausführliche Erklärung mit einem durchgerechneten Beispiel, darunter **„Jetzt hab ich’s 💡“** (zurück zur selben Aufgabe) oder **„Erklär’s mir bitte nochmal ausführlicher“**. Die Erklärung kommt nur auf Wunsch, nie von selbst, und es gibt keine zusätzlichen Aufgaben. Sag den Kindern ruhig: Tipp oder Lösungsweg holen ist kein Verlieren – Aura gibt’s fürs Dranbleiben.
- **Aura gibt’s fürs Dranbleiben**, nicht für richtige Antworten: pro Lerntag, extra fürs Üben auf eine Klassenarbeit und fürs erreichte Wochenziel (Werte im Reiter *Aura*). Wochenenden und Ferien unterbrechen die Serie nicht. Mehrere Einheiten am Tag sind erlaubt, die Aura pro Lerntag gibt es einmal pro Tag. Gesammelte Aura löst das Kind auf seiner Wunschliste ein – auch für Taschengeld.
- Die Erklärungen kommen von einer KI. Sie kann sich irren – dann nachfragen oder euch fragen.

## 4. Elternbereich im Überblick

- **Übersicht** pro Kind: groß der **Aura-Stand** (✨-Badge wie beim Kind), daneben „+X Aura diese Woche“ (nur Verdientes: Lerntage, anders gelernt, Klassenarbeit, Wochenziel, Blitzrunde) und die Aura, die für offene Einlösungen reserviert ist. Darunter der Balken **Aura-Form**, die **Serie** und die Einheiten dieser Woche. Das siehst du immer, auch wenn Aura Farming für das Kind aus ist. Dann steht für Eltern, die das Kind verwalten, zusätzlich „Aura Farming ist aus – … sieht das nicht“ mit Link zu den Einstellungen. Solange es aus ist, wird keine neue Aura gebucht; angezeigt wird ehrlich, was schon da ist (bei einem Kind, das nie Aura Farming hatte, also 0). Darunter **„Hier hängt’s gerade“**: die Themen, bei denen das Kind in den letzten 14 Tagen die ausführliche Hilfe gebraucht hat – mit Fach, Thema, wie oft, wann zuletzt und ob es am Ende verstanden wurde („am Ende verstanden ✓“ oder „noch nicht verstanden – am besten mit dir anschauen“), mit Link zur Einheit. Außerdem in der Übersicht: Status der nächtlichen Sicherung und ein Hinweis, falls die KI Anzeichen von Belastung bemerkt hat.
- **Übersicht** zeigt pro Kind außerdem die nächsten Klassenarbeiten (mit beste.schule).
- **Reaktionen:** Unter *Einheiten* bei jeder abgeschlossenen Einheit ganz unten „Deine Reaktion“: ein Symbol (💪 ⭐ 🎉 👏 ❤️ 🤓) und optional ein Satz. Das Kind sieht beim nächsten Öffnen oben „… findet deine Mathematik-Einheit 💪“, danach dauerhaft in „Mein Heft“. Jedes Elternteil kann reagieren und seine Reaktion ändern.
- **Einheiten:** jede Einheit mit „hing bei“, Erklärung, Aufgaben mit Antworten, Korrektur und Musterlösung, allen Fotos (antippen = groß) und der Zusammenfassung. Jede Aufgabe ist markiert: **richtig**, **mit Tipp**, **mit Erklärung** oder **Lösung angesehen** (mit Grund: per Knopf, nach 3 falschen Versuchen oder nach drei Erklärungen). Darunter alle Versuche, die Tipps und der Lösungsweg. Bei Aufgaben mit ausführlicher Hilfe stehen alle Erklärungen darunter (aufklappen); ältere Einheiten zeigen auch noch ihre Prüfaufgaben.
- **Einstellungen → Optionen pro Kind → „Aura Farming (Aura und Wunschliste)“** (der einzige Schalter pro Kind): Das Kind bekommt Aura ✨ fürs Dranbleiben (pro Lerntag, extra fürs Üben auf eine Klassenarbeit und fürs Wochenziel) und sieht unter „Aura Farming“ seine Wunschliste. Standard: aus.
- **Wunschvorschläge** (seit 11.12.2026): Kinder mit Aura Farming können auf ihrer Wunschliste „Wunsch vorschlagen“ (Titel, optional Emoji, Notiz/Link und ein Aura-Vorschlag). Offene Vorschläge stehen oben in der **Übersicht** und im Reiter **Wünsche**: **Freigeben** (du legst den Preis fest, der Vorschlag des Kindes ist vorausgefüllt, Titel und Emoji kannst du ändern) oder **Ablehnen** (optional mit einem Satz ans Kind). Entscheiden kann nur, wer das Kind verwaltet. Freigegeben wird daraus ein ganz normaler Wunsch; das Kind sieht beim nächsten Öffnen „Dein Wunsch ‚…‘ ist jetzt auf der Liste – 300 Aura“. Abgelehnte sieht das Kind mit deiner Nachricht und kann sie ausblenden. Höchstens 5 offene Vorschläge pro Kind. Wer unter „Meine E-Mails“ E-Mails für das Kind eingeschaltet hat, bekommt bei neuen Vorschlägen höchstens eine kurze E-Mail pro Tag.
- **Wünsche** (eigener Reiter): pro Kind Wünsche mit Preis in Aura anlegen („kostet 200 Aura“), ändern, ausblenden. **Taschengeld legst du genauso als Wunsch an**, z. B. „5 € Taschengeld“ für 500 Aura. Löst ein Kind einen Wunsch ein, erscheint er oben in der **Übersicht** unter „Wünsche zum Einlösen“: **Bestätigen** (die App fragt „Erfüllt (bei Geld: ausgezahlt)?“ – also erst bar zahlen bzw. den Wunsch erfüllen, dann bestätigen) oder **Ablehnen** (optional mit einem Satz ans Kind; beim Ablehnen bekommt das Kind die Aura zurück). Das sieht nur, wer das Kind verwaltet.
- **Aura** (eigener Reiter, seit 9.12.2026):
  - **Aura-Regeln:** alle Aura-Beträge an einer Stelle, je mit kurzer Erklärung und Beispiel – pro Lerntag (Einheit), für „anders gelernt“, Bonus fürs Üben auf eine Arbeit, Wochenziel (Lerntage pro Woche und Aura dafür), Blitzrunde pro richtiger Antwort. Oben steht, wie viel Aura es ungefähr pro Woche bei 5 Lerntagen gibt; die Zahl rechnet beim Tippen mit. Die Regeln gelten für die ganze Familie, alle Kinder gleich. Ändern darf jedes Elternteil, das mindestens ein Kind verwaltet. Änderungen gelten ab sofort, schon gebuchte Aura bleibt, wie sie ist.
  - **Aura nachtragen:** Kind (nur Kinder, die du verwaltest und bei denen Aura Farming an ist), Datum (heute oder früher, beliebig weit zurück), Betrag (1–500) und Grund (Pflicht, das Kind sieht ihn). Mit dem Häkchen „Diesen Tag auch als Lerntag zählen“ zählt der Tag für Serie, Aura-Form, Wochenziel und Teamziel (als „anders gelernt – von Eltern nachgetragen“); zählt er schon, wird nichts doppelt gezählt. Das Kind sieht den Nachtrag beim nächsten Öffnen als kleinen Hinweis und dauerhaft im Aura-Verlauf auf seiner Seite „Aura Farming“, z. B. „+30 Aura – von Papa nachgetragen: Nachhilfe“.
  - **Letzte Nachträge** stehen hier und in der Übersicht. **Zurücknehmen** (nur wer das Kind verwaltet) bucht die Aura per Gegenbuchung wieder ab; hat der Nachtrag den Tag als Lerntag gezählt, zählt er danach nicht mehr. Nichts wird gelöscht, die Zeile bleibt durchgestrichen sichtbar.
- **Einstellungen → Für die ganze Familie:** das Teamziel und KI-Anfragen pro Tag (Pflichtfotos vom Rechenweg gibt es seit 7.12.2026 nicht mehr). Ändern kann sie nur das Hauptkonto. Die Aura-Beträge stehen seit 9.12.2026 im Reiter *Aura*.
- **KI-Verbrauch** (seit 5.12.2026, nur das Hauptkonto sieht ihn): Karte „KI-Verbrauch im …“ in der **Übersicht** mit den geschätzten Kosten des laufenden Monats als Balken gegen das Monatsbudget, Kosten pro Kind, Durchschnitt pro abgeschlossener Einheit und der Zahl der KI-Aufrufe heute. Ab 80 % des Budgets erscheint oben in der Übersicht ein Hinweis. Das ist eine **Schätzung aus der App** (Token-Zahlen × hinterlegte Preise). Verbindlich ist die Anthropic Console unter *Usage* (https://platform.claude.com/spending/api-usage).
- **Einstellungen → KI-Kosten** (nur Hauptkonto): Monatsbudget in US-Dollar (Standard 20 $) und die Preise pro Modell in US-Dollar pro Million Tokens, wie auf der Anthropic-Preisseite (https://platform.claude.com/docs/en/about-claude/pricing). Vorbelegt mit dem Stand vom 5.12.2026: Claude Sonnet 5.5 2 $ / 10 $, Claude Haiku 5.5 0,10 $ / 0,50 $ (bei Prompts über 100.000 Tokens 0,50 $ / 2,50 $). **Wenn Anthropic die Preise ändert oder du in Supabase ein anderes Modell einstellst** (`MODEL_MAIN`, `MODEL_QUICK`), trag hier die Preise nach. Für Modelle ohne Preis rechnet die App nichts aus, sondern zeigt einen Hinweis, dass die Summe unvollständig ist.

## 5. Was im Hintergrund läuft

- **Sicherung:** jede Nacht um ca. 3 Uhr in das private GitHub-Repo `lernkonto-backup` (Datenbank + alle Fotos), danach automatische Test-Wiederherstellung. Ergebnis siehst du in der Übersicht.
- **Größe der Sicherung:** steht in der Übersicht unter „Sicherung“. Ab 1 GB erscheint eine Warnung (GitHub empfiehlt Repos unter 1 GB, ab 5 GB wird es kritisch). Die Sicherung läuft dann trotzdem weiter. Was dann zu tun ist: die Fotos in ein zweites Sicherungsziel auslagern, etwa ein zweites privates Repo pro Schuljahr oder einen Speicher mit S3-Schnittstelle. Grobe Rechnung: ~0,5 MB pro Foto, bei zwei Kindern und 5 Einheiten pro Woche mit je 3 Fotos ca. 0,8 GB pro Schuljahr.
- **Kosten:** Supabase und GitHub kostenlos; Anthropic ca. 5–6 Cent pro Einheit (bei 2 Kindern und 5 Einheiten/Woche ca. 2–3 € im Monat). Dein Ausgabenlimit in der Anthropic Console begrenzt das.
- **Supabase-Free-Plan:** Ein Projekt pausiert nach 7 Tagen ohne Nutzung. Bei täglicher Nutzung und dem nächtlichen Backup passiert das nicht.
- **Passwörter nach einer Wiederherstellung:** Die Sicherung enthält seit dem 1.12.2026 keine Passwort-Hashes mehr (Sicherheitsreview). Nach einer Wiederherstellung sind alle Konten, Daten und Fotos da, aber niemand kann sich anmelden, bis neue Passwörter gesetzt sind: dein eigenes über *Passwort vergessen*/Supabase-Dashboard (*Authentication → Users → … → Send password recovery* oder neues Passwort setzen), die der Kinder danach im Elternbereich unter *Konten → Ändern*. Ältere Stände im Backup-Repo (bis 30.11.2026) enthalten noch Hashes, aber nur von gelöschten Testkonten.

## 6. Sicherheitseinstellungen

- **Schutz vor geleakten Passwörtern** (Supabase *Authentication → Sign In / Providers → Email → Prevent use of leaked passwords*): prüft neue Passwörter gegen HaveIBeenPwned. Gibt es bei Supabase erst ab dem **Pro-Plan**; im Free-Plan ist der Schalter gesperrt. **Vorgemerkt: beim Wechsel auf Pro sofort einschalten.** Bis dahin prüft die App nur die Mindestlänge (8 Zeichen) – vergib für dich und die Kinder Passwörter, die du nirgends sonst benutzt.
- **Neue Registrierungen aus** (*Authentication → Sign In / Providers → Allow new users to sign up* aus), falls noch nicht geschehen. Konten legst du ohnehin im Elternbereich an.

## 7. Deploy-Zugang für Supabase (für Änderungen an Datenbank und Server)

Mein direkter Zugang ist seit dem Go-live abgeschaltet. Änderungen gehen über GitHub. **Eingerichtet am 1.12.2026**; die Schritte stehen hier für den Fall, dass der Token abläuft und erneuert werden muss:

1. Supabase-Dashboard → oben rechts Avatar → *Account preferences* → **Access Tokens** → *Generate new token* (Name `github-deploy`, Resource access: *Project* → lernkonto). Berechtigungen, alles andere *No access*: Project settings *Read only*; Database *Read and write*; Database config *Read only*; Migrations *Read and write*; Connection pooling *Read only*; Edge Functions *Read and write*; API keys *Read only*. → kopieren.
2. github.com/halloekes/lernkonto → *Settings* → *Secrets and variables* → *Actions* → *New repository secret*: Name `SUPABASE_ACCESS_TOKEN`, Wert einfügen, *Add secret*.
3. Dasselbe mit Name `SUPABASE_DB_PASSWORD` und dem Datenbank-Passwort des Projekts (Supabase → *Project Settings* → *Database*; falls unbekannt: *Reset database password*, neues Passwort direkt in das GitHub-Secret einfügen).

Vor jedem Deploy laufen automatisch alle Tests gegen eine leere lokale Datenbank auf GitHub (nie gegen eure echten Daten).

## 8. beste.schule (Phase 2, live seit 1.12.2026)

- **Verbinden:** Elternbereich → *Konten* → *Schulzugang (beste.schule)* → „Mit beste.schule verbinden“ → Token aus dem Passwort-Manager einfügen → *Prüfen* → die gefundenen Kinder den App-Kindern zuordnen → *Verbinden*. Der Token wird verschlüsselt gespeichert und nie wieder angezeigt.
- **Token erstellen/erneuern:** in beste.schule unter *Benutzerkonto → API → Personal Access Token*, nur **Lesezugriff auf die API** (`api:read`). Läuft er ab, steht beim Kind „Fehler … Token abgelaufen“ – dann „Token erneuern“.
- **Was die Kinder sehen:** auf der Startseite ihre Fächer des Tages (vor 15 Uhr die des letzten Schultags), ausgefallene durchgestrichen; bei einer Klassenarbeit oder einem Test in den nächsten Tagen (Einstellung „Prüfungsmodus ab … Tage“) eine Karte mit **Dafür üben**. Im Prüfungsmodus greift die KI auf frühere Einheiten im selben Fach zurück.
- **Was im Unterricht dran war:** Die Lehrkräfte tragen zu den meisten Stunden einen Stundenbericht ins Klassenbuch ein. Die App zeigt ihn unter dem Fach, trägt ihn bei „Worum ging es im Unterricht?“ schon ein und gibt ihn der KI mit. Beim Üben für eine Arbeit bekommt die KI die Stundenberichte der letzten 6 Wochen in diesem Fach.
- **Mein Heft:** Link unten auf der Startseite. Alle eigenen Einheiten nach Fach und Datum zum Nachlesen, ohne Geldbeträge.
- **Vorlesen:** Knopf 🔊 unter jeder Erklärung und bei jeder Aufgabe (Sprachausgabe des Handys, kostenlos).
- **Abgleich:** werktags um 6:00 und 14:30 Uhr automatisch, sonst *Jetzt abgleichen*. Noten und Fehlzeiten werden nie abgerufen.
- **Fällt beste.schule aus**, wählen die Kinder ihr Fach wie bisher selbst; der Fehler steht im Elternbereich beim Kind.
- **Nach einer Wiederherstellung** den Token neu eintragen (er ist bewusst nicht in der Sicherung).

## 9. Technisches (für später)

- Code: github.com/halloekes/lernkonto · Entscheidungen: `docs/DECISIONS.md` · Wiederherstellung: `docs/WIEDERHERSTELLUNG.md`
- Abnahmetests: `supabase/tests/rls_test.sql` (RLS/Grants/Storage), `supabase/functions/_shared/*_test.ts` (Serie, Aura-Form, Aura, JPEG-Metadaten), `scripts/integration-test.ts` (Uploads, Metadaten, Backup gegen lokale Supabase; läuft vor jedem Deploy), `scripts/browser-metadata-check.js` (Neukodierung im Browser), `scripts/e2e.ts` (50 Prüfungen Ende-zu-Ende).

## 10. Spielelemente (seit 1.12.2026)

- **Begrüßung** mit Spitznamen und einem Satz, der zur Lage passt (Serie, Wochenziel, Arbeit heute, schon geschafft).
- **Heute-Zeile** auf der Startseite sagt klar, was fehlt: „Heute: noch keine Einheit“ (Schultag), „Heute: Einheit angefangen – mach sie fertig, dann zählt der Tag“ (mit Link zur offenen Einheit), „Heute schulfrei – Lernen zählt als Extra-Tag“ (Wochenende, Feiertag, Ferien) oder „Heute: geschafft ✓“. In der Elternübersicht steht dasselbe kurz neben dem Namen („heute noch keine Einheit“, „heute angefangen, noch nicht fertig“, „heute schulfrei“, „heute geschafft ✓“). Die Texte stehen in `src/lib/wording.ts`.
- **Wochenleiste** Mo–Fr mit Haken für jeden Lerntag und darunter das **Wochenziel** („Noch 2 Lerntage bis zum Wochenziel“, mit Aura Farming samt der Aura, die es dafür gibt).
- **Stufen** nach Anzahl geschaffter Einheiten: 🌰 Samenkorn → 🌱 Keimling → … → 🚀 Rakete.
- **Sticker** für Dranbleiben (Einheiten, Serien), Vielfalt (Fächer), Üben für Arbeiten, Nachfragen und Lernen am Wochenende.
- **Konfetti** und „Neuer Sticker!“ nach jeder Einheit, dazu der Hinweis, wie lang die Serie morgen wäre.
- **Blitzrunde** (seit 3.12.2026): nach jeder Einheit und einmal am Tag auf der Startseite. 5 schnelle Multiple-Choice-Fragen aus den eigenen alten Aufgaben, vor allem aus denen mit Fehlern. Kein Timer: Die Runde endet, wenn alle 5 Fragen beantwortet sind. Am Ende Ergebnis und persönlicher Rekord, gezählt nur nach richtigen Antworten („4 von 5“), nicht nach Zeit. Mit eingeschaltetem Aura Farming gibt es pro richtiger Antwort Aura, höchstens einmal am Tag (Wert im Reiter *Aura*). Das ist die einzige Stelle, an der richtige Antworten etwas bringen – bewusst klein.
- **Teamziel** (seit 3.12.2026, Standard aus): unter *Einstellungen → Für die ganze Familie → Teamziel* einschalten, Einheiten pro Woche und eine gemeinsame Belohnung (z. B. „Pizzaabend“) eintragen. Jedes Kind zählt höchstens einmal pro Tag; die Kinder sehen nur den gemeinsamen Stand. Nur das Hauptkonto kann es einstellen.
- **Mein Look** (seit 3.12.2026): Jedes Kind wählt unter „🎨 Mein Look“ (unten auf der Startseite) ein Farbschema und ein Symbol. Karopapier und Ozean gibt es sofort, Wald, Sonnenuntergang, Nacht und Neon schalten die Stufen frei. Der Elternbereich bleibt im Standard-Look.
- **Anders gelernt** (seit 7.12.2026): Unter den Fächern steht unauffällig „Ich hab heute anders gelernt“. Das Kind wählt Nachhilfe, mit Mama oder Papa gelernt, selbst für eine Arbeit gelernt oder Sonstiges und schreibt einen kurzen Satz, was es gemacht hat. Das Feld wächst mit, Diktat geht auch. Der Satz braucht mindestens 3 Wörter, eine KI prüft ihn nicht.
  - **Wirkung:** Der Tag zählt sofort als Lerntag, wie eine abgeschlossene Einheit: für Serie, Aura-Form, Wochenziel und Teamziel. Mit Aura Farming gibt es dieselbe Aura wie für eine Einheit. Den Betrag kannst du im Reiter *Aura* unter „Aura für ‚anders gelernt‘“ ändern; leer heißt: wie eine Einheit.
  - **Gut sichtbar** (seit 9.12.2026): Solange heute noch kein Lerntag zählt, steht direkt in der Aura-Farming-Karte unter „Heute: …“ der Link „Nachhilfe gehabt oder anders gelernt? Eintragen“. War gestern ein Schultag ohne Lerntag, zusätzlich „Gestern Nachhilfe oder anders gelernt? Heute kannst du’s noch nachtragen.“ Beide öffnen das Formular; der Knopf unten bleibt.
  - **Grenzen:** Ein Eintrag pro Tag. Hat das Kind schon eine Einheit geschafft, wird nichts doppelt gebucht. Nachtragen geht nur für gestern, damit ein vergessener Nachhilfetag die Serie nicht reißt.
  - **Für Eltern:** Die Einträge stehen in der Übersicht beim Kind (z. B. „Nachhilfe – ‚Brüche multiplizieren geübt‘“) und in der Einheiten-Liste. Wer das Kind verwaltet, kann einen Eintrag **zurücknehmen**. Dann zählt der Tag nicht mehr, und die Aura dafür wird per Gegenbuchung wieder abgezogen. Der Eintrag bleibt durchgestrichen sichtbar, nichts wird gelöscht.
- **Aura-Form** (seit 5.12.2026, nur mit eingeschaltetem Aura Farming): ein Balken direkt unter dem Aura-Stand auf der Startseite, 0–100 %, mit einem Spruch je Stufe (0–24 % „Aura im Keller“, 25–49 % „Aura lädt …“, 50–79 % „Solide Aura“, 80–100 % „Max Aura ✨“). Er zeigt, wie sehr das Kind **gerade** dranbleibt: Grundlage sind die Lerntage der letzten 10 Schultage, jüngere zählen stärker. Gezählt wird erst ab dem Tag der ersten Einheit: Ein neues Kind, das an 2 von 3 Schultagen gelernt hat, steht bei rund zwei Dritteln, nicht im Keller; wer am ersten Tag gleich eine Einheit schafft, startet mit 100 %. Ohne abgeschlossene Einheit: 0 %. Wochenenden, Feiertage und Ferien zählen nicht mit (wie bei der Serie); wer dort trotzdem lernt, dem zählt der Tag mit. An freien Tagen ohne Lernen sinkt nichts: keine Aura weg, die Serie reißt nicht, die Aura-Form bleibt stehen (ein eigener Test prüft das). Nach einer Pause sinkt die Form schrittweise, jeder Lerntag hebt sie spürbar; über Ferien bleibt sie stehen. **Die Aura-Form ist reine Anzeige: Sie zieht nie Aura ab** und ändert nichts an Aura-Stand oder Wünschen. Die Sprüche stehen in `src/lib/wording.ts` und lassen sich dort ändern. Im Elternbereich steht die Aura-Form pro Kind in der Übersicht, dort immer (siehe Abschnitt 4).
- **Taschengeld läuft über die Wunschliste:** Leg es als Wunsch an, z. B. „5 € Taschengeld – 500 Aura“. Das Kind sammelt Aura fürs Dranbleiben und löst sie selbst ein, wenn es so weit ist; du zahlst bar aus und bestätigst dann die Einlösung in der Übersicht.
- Nichts davon hängt an richtigen Antworten, und die Kinder sehen nur ihren eigenen Stand.

- **Aufgaben** (seit 7.12.2026): Es erscheint immer nur die aktuelle Aufgabe. Oben steht der Fortschritt („Aufgabe 2 von 4“ mit Balken), erledigte Aufgaben bleiben eingeklappt darüber (✓, „mit Tipp“, „mit Erklärung“ oder „Lösung angesehen“). Wie viele Aufgaben es pro Einheit gibt, stellst du unter *Einstellungen → Für die ganze Familie → Aufgaben pro Einheit* ein (3 bis 10, Standard 4 wie bisher; im Prüfungsmodus und bei wiederholten Schwachstellen 2 mehr, höchstens 10).
  - **Ablauf pro Aufgabe:** Das Kind schreibt die Antwort und tippt **„Prüfen“**. Die Rückmeldung zu genau dieser Aufgabe kommt sofort (ein schneller KI-Aufruf pro Aufgabe).
    - Richtig: kurzes, wechselndes Lob, dann „Weiter“.
    - Falsch (seit 10.12.2026): nur eine kurze Meldung, keine Erklärung, kein Lösungsweg, keine neue Aufgabe. Darunter drei Knöpfe, nach jedem falschen Versuch, solange noch Versuche übrig sind:
      - **„Tipp bitte“:** genau ein kurzer Hinweis (1–2 Sätze) zu genau dieser Aufgabe, der den nächsten Schritt anstößt, ohne Ergebnis. Danach steht dieselbe Aufgabe wieder bereit (Antwortfeld leer, Notizblock bleibt). Ein zweiter Tipp darf konkreter sein. Der Server prüft jeden Tipp: Steht das Ergebnis darin, wird er verworfen und ein Ersatz-Tipp genommen.
      - **„Nochmal versuchen“:** Antwortfeld wieder frei.
      - **„Keine Ahnung – zeig mir den Lösungsweg“:** der Lösungsweg Schritt für Schritt in kurzen, nummerierten Zeilen (höchstens 6) mit dem Ergebnis am Ende, dann „Weiter“ und „Versteh ich trotzdem nicht“ (führt zur ausführlichen Erklärung).
    - **Grenzen:** höchstens 3 Versuche und 2 Tipps pro Aufgabe („Tipp zeigen“ vor dem ersten Versuch zählt mit, ein Tipp pro falschem Versuch). Nach dem 3. falschen Versuch kommt der Lösungsweg automatisch.
    - „Versteh ich nicht“ gibt es weiter an jeder Aufgabe; nach der Erklärung geht es mit **derselben** Aufgabe weiter (ist sie schon gelöst oder aufgedeckt, mit der nächsten).
    - **Zählt als geschafft:** sobald die Aufgabe richtig gelöst ist (mit Tipp bzw. Erklärung entsprechend markiert). „Lösung angesehen“ zählt für den Abschluss der Einheit, aber nicht als richtig gelöst. Aura gibt es wie bisher für die abgeschlossene Einheit.
  - **Lösung:** Die Musterlösung kommt erst vom Server, wenn das Kind den Lösungsweg per Knopf holt oder der letzte Versuch vorbei ist.
  - **Zwischenstand:** Der Stand wird nach jeder Aufgabe gespeichert. Wer die App schließt, macht bei der nächsten offenen Aufgabe weiter.
  - „Tipp zeigen“ (vor dem ersten Versuch) und Vorlesen gibt es weiter pro Aufgabe; Antworten haben weiterhin kein Mikrofon.
  - **Rechenweg-Foto:** nirgends mehr Pflicht. Pro Aufgabe gibt es freiwillig „Rechenweg zeigen (Foto)“, wenn das Kind eine Rückmeldung zum Weg möchte.
  - **Foto-Grenzen:** Sie zählen getrennt pro Zweck: bis 20 Stoff-Fotos pro Einheit, bis 4 Rechenweg-Fotos pro Aufgabe und Versuch. Die Meldung nennt die tatsächliche Zahl. Das behebt „Mehr als 4 Fotos gehen hier nicht“: Wenn die Korrektur nach dem Hochladen scheiterte, lud der nächste Versuch dieselben Fotos noch einmal hoch und zählte doppelt. Jetzt wird jedes Foto nur einmal hochgeladen.
- **Notizblock** (seit 7.12.2026): Unter jeder Aufgabe öffnet „Notizblock“ eine weiße Fläche mit Karo-Raster für Nebenrechnungen mit Finger oder Stift (auch Apple Pencil). Beim Zeichnen scrollt die Seite nicht.
  - **Werkzeuge:** Stift, Radierer, Rückgängig, Alles löschen. Die Höhe lässt sich unten am Griff aufziehen; „Vollbild“ hilft auf dem iPhone.
  - **Speichern:** Was darauf steht, bleibt pro Aufgabe im Gerät erhalten, solange die Einheit läuft, auch nach dem Neuladen.
  - **Beim Prüfen** geht der Notizblock, falls etwas darauf steht, als Bild mit. Er wird wie die Fotos behandelt: JPEG ohne Metadaten, im privaten Speicher, bleibt dauerhaft erhalten. Die KI bezieht den Weg in ihre Rückmeldung ein („Dein Ansatz ist richtig, nur beim Kürzen …“), bewertet aber nur das Ergebnis.
  - **Für Eltern und Kind:** Im Elternbereich steht der Notizblock bei der jeweiligen Aufgabe der Einheit, im Heft des Kindes unter „Mein Notizblock“.
- **Ausführliche Hilfe** (seit 6.12.2026, alle Fächer, seit 10.12.2026 nur auf Wunsch): siehe Abschnitt 3 „Wenn’s hakt“. Ablauf: Erklärung → „Jetzt hab ich’s 💡“ → zurück zur selben Aufgabe (Prüfaufgaben gibt es nicht mehr). „Erklär’s mir bitte nochmal ausführlicher“: neue Erklärung mit anderen Worten, anderem Zugang (Alltagsvergleich, kleinere Schritte) und anderem Beispiel; die KI bekommt die vorherigen Erklärungen mit, damit sie sich nicht wiederholt. Nach der dritten Erklärung ohne Erfolg: „Das schauen wir uns am besten mit Mama oder Papa an – ich hab’s für sie markiert.“ Dann wird der Lösungsweg gezeigt („Lösung angesehen“), und das Thema steht in deiner Übersicht unter „Hier hängt’s gerade“. Steckt ein Kind in einem Fach bei einem Thema in mindestens zwei Einheiten fest, startet die nächste Einheit in diesem Fach gleich mit einer ausführlichen Erklärung dazu und bringt 6 statt 4 Übungsaufgaben. Die festen Texte stehen in `src/lib/wording.ts`.

## 11. Datenschutz

- **Diktieren** (seit 3.12.2026): In den freien Textfeldern der Kinderansicht („Wo hängst du?“, „Worum ging es im Unterricht?“, „Welche Themen kommen dran?“, Nachfrage zur Erklärung, Zusammenfassung) gibt es einen Mikrofon-Knopf. Die Spracherkennung läuft über den Dienst des Handys bzw. Browsers (Apple bei iPhone/Safari, Google bei Android/Chrome). Sigma Brain bekommt und speichert keine Audiodaten, nur den erkannten Text, den das Kind danach noch ändern kann. Bei den Antworten zu Übungsaufgaben gibt es kein Mikrofon. Erkannte Wortstücke werden mit Leerzeichen verbunden (auch auf dem iPhone). Alle mehrzeiligen Felder wachsen mit dem Text mit, bis ca. 40 % der Bildschirmhöhe; darüber scrollt das Feld selbst, und die Zeile mit dem Cursor bleibt sichtbar, auch bei offener Tastatur.
- **Wenn das Mikrofon nicht geht:** In der App auf dem iPhone-Home-Bildschirm erlaubt Apple die Spracherkennung im Browser meist nicht, und ohne Mikrofonfreigabe geht sie auch nicht. Das Kind sieht dann „Tipp aufs Mikrofon deiner Tastatur, um zu diktieren“. Das Diktieren der Tastatur funktioniert immer und läuft ebenfalls über Apple bzw. Google. Hat das Kind die Freigabe einmal abgelehnt, fragt die App nicht erneut. Freigeben geht dann in den Einstellungen des Handys (iPhone: *Einstellungen → Safari → Mikrofon*; Android: in Chrome auf das Schloss neben der Adresse → *Berechtigungen → Mikrofon*).
- **E-Mail an die Eltern** (seit 6.12.2026): Die Mails gehen über den Dienst Brevo an die Elternkonten, die sie für sich eingeschaltet haben, und an die weiteren Adressen pro Kind. Darin stehen nur Name des Kindes, Fach, Thema und der Link zur Einheit – bei Anzeichen von Belastung bewusst nichts von dem, was das Kind geschrieben hat. Die Adressen liegen nur in der Datenbank (nicht im Code), das Kind sieht sie nicht.

## 12. E-Mail-Benachrichtigung (seit 6.12.2026)

Du bekommst **sofort eine E-Mail**,
- wenn ein Kind nach drei Erklärungen nicht weiterkommt und die App es an euch weitergibt („Biologie: Plusrechnen – bitte gemeinsam anschauen“, mit Link zur Einheit),
- wenn die KI in einer Einheit Anzeichen von Belastung bemerkt (pro Einheit höchstens eine Mail).

**Einrichten (einmalig, das machst du):**
1. Kostenloses Konto bei **Brevo** anlegen: https://www.brevo.com
2. **Absender bestätigen:** In Brevo unter *Senders* (https://account.brevo.com/senders) eine eigene Adresse als Absender hinzufügen und mit dem Code aus der Bestätigungsmail freischalten. Brevo setzt bei Gmail-Adressen als technischen Absender eine eigene Adresse ein; „Sigma Brain“ steht trotzdem als Name drin.
3. **API-Schlüssel erzeugen:** In Brevo oben rechts im Profil-Menü → *SMTP & API* → Reiter *API Keys* → neuen Schlüssel erzeugen. Den Schlüssel nirgends hinkopieren außer in Schritt 4.
4. **In Supabase eintragen:** Dashboard → Projekt → *Edge Functions* → *Secrets* (https://supabase.com/dashboard/project/vtbwmvtkukbbenntnklz/functions/secrets) zwei Einträge anlegen:
   - `BREVO_API_KEY` = der Schlüssel aus Schritt 3
   - `NOTIFY_FROM_EMAIL` = die in Schritt 2 bestätigte Absender-Adresse
5. **Wer bekommt die E-Mails:** Jedes Elternkonto entscheidet selbst in der App unter *Einstellungen → Meine E-Mails*: pro Kind ein Schalter „E-Mails zu …“ (Standard: aus). Die Mail geht an die Adresse, mit der sich das Elternkonto anmeldet. Für Personen ohne eigenes Elternkonto gibt es unter *Einstellungen → Optionen pro Kind → „Weitere E-Mail-Adressen“* ein Feld (mit Komma getrennt, höchstens 5; ändern kann das, wer das Kind verwaltet).
6. Die erste Mail landet eventuell im Spam-Ordner – dann einmal „Kein Spam“ wählen.

Ohne Schritt 4 oder ohne Empfänger geht keine Mail raus; die App läuft ganz normal weiter, alles steht weiter in der Übersicht unter „Hier hängt’s gerade“. Jeder Versuch steht (ohne Adressen) in der Tabelle `notification_log`, mit Fehlertext, falls etwas nicht geklappt hat.

## 13. App-Updates (seit 11.12.2026)

- Die App auf dem Startbildschirm hält sich selbst aktuell: Sie prüft beim Öffnen, bei jeder Rückkehr in den Vordergrund und stündlich, ob es eine neue Version gibt, und lädt dann neu.
- Läuft trotzdem noch eine alte Version (z. B. eine App, die tagelang im Hintergrund offen war), merkt das der Server und sagt: „Es gibt eine neue Version der App – sie lädt gleich neu.“ Falls sie nicht von selbst neu lädt: App einmal ganz schließen (vom Bildschirmrand hochwischen und wegschieben) und wieder öffnen.
- Hängt ein Kind auf der Zusammenfassung, obwohl noch eine Aufgabe offen ist, sagt die App jetzt „Aufgabe N ist noch offen – ich bring dich hin“ und springt zu dieser Aufgabe.
