# Übergabe Sigma Brain – Phase 1

Die App heißt seit dem 5.12.2026 **Sigma Brain** (vorher „Lernkonto“), die Sterne heißen **Aura**, das ganze Belohnungssystem **Aura Farming**. Geändert sind nur sichtbare Texte und das App-Symbol; Adresse, Repo und Datenbank heißen weiter „lernkonto“. Die sichtbaren Namen stehen zentral in `src/lib/wording.ts` (Server-Meldungen: `supabase/functions/_shared/wording.ts`).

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
- **Wer verwaltet welches Kind:** Unter *Konten → Elternkonten* steht bei jedem Elternkonto pro Kind ein Häkchen „verwaltet“. Nur wer das Häkchen hat, kann bei diesem Kind Optionen schalten, Klasse/Name/Spitzname ändern, das Passwort setzen und auszahlen. Die Häkchen setzt nur das **Hauptkonto** (das zuerst angelegte Elternkonto). Ein neu angelegtes Elternkonto verwaltet zunächst kein Kind – danach die passenden Häkchen setzen. Die bisherigen Elternkonten verwalten nach dem Update alle Kinder.
- Passwort vergessen? Unter Konten beim Kind auf **Ändern** → neues Passwort eintragen (nur bei Kindern, die du verwaltest).
- **Eigenes Passwort ändern:** Jedes Elternteil unter *Konten → Mein Passwort ändern* (bisheriges Passwort, neues mit mindestens 8 Zeichen, zweimal).
- **Spitzname:** beim Kind auf **Ändern** → „Spitzname“ (z. B. „Kiki“ für Kim). Damit begrüßt die App das Kind.

## 3. Was du den Kindern sagen musst

- **Adresse:** halloekes.github.io/lernkonto – am besten als App auf den Home-Bildschirm legen:
  - **iPhone (Safari):** Seite öffnen → Teilen-Symbol (Quadrat mit Pfeil) → „Zum Home-Bildschirm“ → „Hinzufügen“.
  - **Android (Chrome):** Seite öffnen → Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.
  - **Schon auf dem Home-Bildschirm (noch als „Lernkonto“)?** Name und Symbol aktualisieren sich dort nicht von selbst. Einmal das alte Symbol löschen (lange drücken → „App entfernen“ bzw. „Deinstallieren“ – dabei gehen keine Daten verloren, alles liegt auf dem Server) und die Seite wie oben neu hinzufügen. Danach heißt sie „Sigma Brain“ mit dem neuen Gehirn-Symbol (Quelldateien in `design/icons/`). Angemeldet ist man danach eventuell neu.
- **Login:** die E-Mail und das Passwort, die du beim Anlegen vergeben hast. Das Handy merkt sich die Anmeldung.
- **Ablauf, jeden Tag 10–15 Minuten:** Fach antippen → aufschreiben, wo es hakt → Fotos vom Heft/Buch/Tafel (mindestens eins, so viele wie nötig) → Erklärung lesen (bis zu 5 Nachfragen) → 4 Aufgaben lösen (in Mathe mit Foto vom Rechenweg) → 1–2 Sätze Zusammenfassung → fertig (Geld wird nur gutgeschrieben, wenn Taschengeld für das Kind eingeschaltet ist).
- **Geld gibt’s fürs Dranbleiben**, nicht für richtige Antworten: 1,00 € pro Tag, alle 5 Schultage in Folge 2,00 € Bonus, höchstens 7,00 € pro Woche (Mo–So). Wochenenden und Ferien unterbrechen die Serie nicht. Mehrere Einheiten am Tag sind erlaubt, Geld gibt es einmal pro Tag.
- Die Erklärungen kommen von einer KI. Sie kann sich irren – dann nachfragen oder euch fragen.

## 4. Elternbereich im Überblick

- **Übersicht:** Kontostand, Serie, Einheiten dieser Woche, ausgezahlt gesamt; **Auszahlen** (bucht den ganzen Kontostand als ausgezahlt, mit Bestätigung; danach steht der Zähler beim Kind auf 0,00 €. Erst bar oder per Überweisung zahlen, dann hier drücken); Status der nächtlichen Sicherung; Hinweis, falls die KI Anzeichen von Belastung bemerkt hat.
- **Übersicht** zeigt pro Kind außerdem die nächsten Klassenarbeiten (mit beste.schule).
- **Reaktionen:** Unter *Einheiten* bei jeder abgeschlossenen Einheit ganz unten „Deine Reaktion“: ein Symbol (💪 ⭐ 🎉 👏 ❤️ 🤓) und optional ein Satz. Das Kind sieht beim nächsten Öffnen oben „… findet deine Mathematik-Einheit 💪“, danach dauerhaft in „Mein Heft“. Jedes Elternteil kann reagieren und seine Reaktion ändern.
- **Einheiten:** jede Einheit mit „hing bei“, Erklärung, Aufgaben mit Antworten, Korrektur und Musterlösung, allen Fotos (antippen = groß) und der Zusammenfassung.
- **Einstellungen → Optionen pro Kind:** Schalter „Taschengeld anzeigen und verbuchen“, für jedes Kind einzeln. **Nach dem Update ist er für alle Kinder aus.** Aus heißt: Das Kind sieht keinen Euro-Betrag, es wird nichts gebucht; Serie, Wochenziel, Stufen und Sticker laufen weiter. Beim Einschalten wird nichts rückwirkend gutgeschrieben. Im Elternbereich steht beim Kind dann „Taschengeld ist für dieses Kind ausgeschaltet“, Kontostand und Auszahlen sind ausgeblendet.
- **Einstellungen → Optionen pro Kind → „Aura Farming (Aura und Wunschliste)“:** Das Kind bekommt Aura ✨ fürs Dranbleiben (pro Lerntag, extra fürs Üben auf eine Klassenarbeit und fürs Wochenziel) und sieht unter „Aura Farming“ seine Wunschliste. Standard: aus.
- **Wünsche** (eigener Reiter): pro Kind Wünsche mit Preis in Aura anlegen („kostet 200 Aura“), ändern, ausblenden. Löst ein Kind einen Wunsch ein, erscheint er oben in der **Übersicht** unter „Wünsche zum Einlösen“: **Bestätigen** oder **Ablehnen** (optional mit einem Satz ans Kind; beim Ablehnen bekommt das Kind die Aura zurück). Das sieht nur, wer das Kind verwaltet.
- **Einstellungen → Für die ganze Familie:** Betrag pro Tag, Bonus, Wochenlimit, Pflichtfoto-Fächer, KI-Anfragen pro Tag. Dazu die Aura-Werte und das Wochenziel (Lerntage pro Woche). Ändern kann sie nur das Hauptkonto.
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
- Abnahmetests: `supabase/tests/rls_test.sql` (RLS/Grants/Storage), `supabase/functions/_shared/*_test.ts` (Verdienstlogik, JPEG-Metadaten), `scripts/integration-test.ts` (Uploads, Metadaten, Backup gegen lokale Supabase; läuft vor jedem Deploy), `scripts/browser-metadata-check.js` (Neukodierung im Browser), `scripts/e2e.ts` (50 Prüfungen Ende-zu-Ende).

## 10. Spielelemente (seit 1.12.2026)

- **Begrüßung** mit Spitznamen und einem Satz, der zur Lage passt (Serie, Bonus-Tag, Arbeit heute, schon geschafft).
- **Wochenleiste** Mo–Fr mit Haken für jeden Lerntag, **Weg zum Serienbonus** (fünf Felder, das letzte ist das Geschenk). Ist Taschengeld für das Kind aus, wird daraus das **Wochenziel** („Noch 2 Lerntage bis zum Wochenziel“, ohne Betrag).
- **Stufen** nach Anzahl geschaffter Einheiten: 🌰 Samenkorn → 🌱 Keimling → … → 🚀 Rakete.
- **Sticker** für Dranbleiben (Einheiten, Serien), Vielfalt (Fächer), Üben für Arbeiten, Nachfragen und Lernen am Wochenende.
- **Konfetti** und „Neuer Sticker!“ nach jeder Einheit, dazu der Hinweis, wie lang die Serie morgen wäre.
- **Blitzrunde** (seit 3.12.2026): nach jeder Einheit und einmal am Tag auf der Startseite. 5 schnelle Multiple-Choice-Fragen aus den eigenen alten Aufgaben, vor allem aus denen mit Fehlern. Kein Timer: Die Runde endet, wenn alle 5 Fragen beantwortet sind. Am Ende Ergebnis und persönlicher Rekord, gezählt nur nach richtigen Antworten („4 von 5“), nicht nach Zeit. Mit eingeschaltetem Aura Farming gibt es pro richtiger Antwort Aura, höchstens einmal am Tag (Wert unter *Einstellungen*). Das ist die einzige Stelle, an der richtige Antworten etwas bringen – bewusst klein.
- **Teamziel** (seit 3.12.2026, Standard aus): unter *Einstellungen → Für die ganze Familie → Teamziel* einschalten, Einheiten pro Woche und eine gemeinsame Belohnung (z. B. „Pizzaabend“) eintragen. Jedes Kind zählt höchstens einmal pro Tag; die Kinder sehen nur den gemeinsamen Stand. Nur das Hauptkonto kann es einstellen.
- **Mein Look** (seit 3.12.2026): Jedes Kind wählt unter „🎨 Mein Look“ (unten auf der Startseite) ein Farbschema und ein Symbol. Karopapier und Ozean gibt es sofort, Wald, Sonnenuntergang, Nacht und Neon schalten die Stufen frei. Der Elternbereich bleibt im Standard-Look.
- **Aura-Form** (seit 5.12.2026, nur mit eingeschaltetem Aura Farming): ein Balken direkt unter dem Aura-Stand auf der Startseite, 0–100 %, mit einem Spruch je Stufe (0–24 % „Aura im Keller“, 25–49 % „Aura lädt …“, 50–79 % „Solide Aura“, 80–100 % „Max Aura ✨“). Er zeigt, wie sehr das Kind **gerade** dranbleibt: Grundlage sind die Lerntage der letzten 10 Schultage, jüngere zählen stärker. Wochenenden, Feiertage und Ferien zählen nicht mit (wie bei der Serie); wer dort trotzdem lernt, dem zählt der Tag mit. Nach einer Pause sinkt die Form schrittweise, jeder Lerntag hebt sie spürbar; über Ferien bleibt sie stehen. **Die Aura-Form ist reine Anzeige: Sie zieht nie Aura ab** und ändert nichts an Aura-Stand, Wünschen oder Taschengeld. Die Sprüche stehen in `src/lib/wording.ts` und lassen sich dort ändern. Im Elternbereich steht die Aura-Form pro Kind in der Übersicht neben der Serie.
- **Tipp Taschengeld über die Wunschliste:** Statt den täglichen Taschengeld-Schalter zu nutzen, kannst du Taschengeld als Wunsch anlegen, z. B. „5 € Taschengeld – 500 Aura“. Dann sammelt das Kind Aura fürs Dranbleiben und löst sie selbst ein, wenn es so weit ist; du bestätigst die Einlösung in der Übersicht und zahlst bar aus.
- Nichts davon hängt an richtigen Antworten, und die Kinder sehen nur ihren eigenen Stand.

## 11. Datenschutz

- **Diktieren** (seit 3.12.2026): In den freien Textfeldern der Kinderansicht („Wo hängst du?“, „Worum ging es im Unterricht?“, „Welche Themen kommen dran?“, Nachfrage zur Erklärung, Zusammenfassung) gibt es einen Mikrofon-Knopf. Die Spracherkennung läuft über den Dienst des Handys bzw. Browsers (Apple bei iPhone/Safari, Google bei Android/Chrome). Sigma Brain bekommt und speichert keine Audiodaten, nur den erkannten Text, den das Kind danach noch ändern kann. Bei den Antworten zu Übungsaufgaben gibt es kein Mikrofon.
- **Wenn das Mikrofon nicht geht:** In der App auf dem iPhone-Home-Bildschirm erlaubt Apple die Spracherkennung im Browser meist nicht, und ohne Mikrofonfreigabe geht sie auch nicht. Das Kind sieht dann „Tipp aufs Mikrofon deiner Tastatur, um zu diktieren“. Das Diktieren der Tastatur funktioniert immer und läuft ebenfalls über Apple bzw. Google. Hat das Kind die Freigabe einmal abgelehnt, fragt die App nicht erneut. Freigeben geht dann in den Einstellungen des Handys (iPhone: *Einstellungen → Safari → Mikrofon*; Android: in Chrome auf das Schloss neben der Adresse → *Berechtigungen → Mikrofon*).
