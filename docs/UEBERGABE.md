# Übergabe Lernkonto – Phase 1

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
- **Zweites Elternkonto anlegen:** genauso, mit der Adresse des anderen Elternteils. Beide Elternkonten haben die gleichen Rechte.
- Passwort vergessen? Unter Konten beim Kind auf **Ändern** → neues Passwort eintragen.

## 3. Was du den Kindern sagen musst

- **Adresse:** halloekes.github.io/lernkonto – am besten als App auf den Home-Bildschirm legen:
  - **iPhone (Safari):** Seite öffnen → Teilen-Symbol (Quadrat mit Pfeil) → „Zum Home-Bildschirm“ → „Hinzufügen“.
  - **Android (Chrome):** Seite öffnen → Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.
- **Login:** die E-Mail und das Passwort, die du beim Anlegen vergeben hast. Das Handy merkt sich die Anmeldung.
- **Ablauf, jeden Tag 10–15 Minuten:** Fach antippen → aufschreiben, wo es hakt → 1–5 Fotos vom Heft/Buch/Tafel → Erklärung lesen (bis zu 5 Nachfragen) → 4 Aufgaben lösen (in Mathe mit Foto vom Rechenweg) → 1–2 Sätze Zusammenfassung → Geld wird gutgeschrieben.
- **Geld gibt’s fürs Dranbleiben**, nicht für richtige Antworten: 1,00 € pro Tag, alle 5 Schultage in Folge 2,00 € Bonus, höchstens 7,00 € pro Woche (Mo–So). Wochenenden und Ferien unterbrechen die Serie nicht. Mehrere Einheiten am Tag sind erlaubt, Geld gibt es einmal pro Tag.
- Die Erklärungen kommen von einer KI. Sie kann sich irren – dann nachfragen oder euch fragen.

## 4. Elternbereich im Überblick

- **Übersicht:** Kontostand, Serie, Einheiten dieser Woche, ausgezahlt gesamt; **Auszahlen** (bucht den ganzen Kontostand als ausgezahlt, mit Bestätigung); Status der nächtlichen Sicherung; Hinweis, falls die KI Anzeichen von Belastung bemerkt hat.
- **Einheiten:** jede Einheit mit „hing bei“, Erklärung, Aufgaben mit Antworten, Korrektur und Musterlösung, allen Fotos (antippen = groß) und der Zusammenfassung.
- **Einstellungen:** Betrag pro Tag, Bonus, Wochenlimit, Pflichtfoto-Fächer, KI-Anfragen pro Tag.

## 5. Was im Hintergrund läuft

- **Sicherung:** jede Nacht um ca. 3 Uhr in das private GitHub-Repo `lernkonto-backup` (Datenbank + alle Fotos), danach automatische Test-Wiederherstellung. Ergebnis siehst du in der Übersicht.
- **Kosten:** Supabase und GitHub kostenlos; Anthropic ca. 5–6 Cent pro Einheit (bei 2 Kindern und 5 Einheiten/Woche ca. 2–3 € im Monat). Dein Ausgabenlimit in der Anthropic Console begrenzt das.
- **Supabase-Free-Plan:** Ein Projekt pausiert nach 7 Tagen ohne Nutzung. Bei täglicher Nutzung und dem nächtlichen Backup passiert das nicht.

## 6. Was in Phase 2 (beste.schule) von dir gebraucht wird

1. **beste.schule-Token:** pro beste.schule-Konto im Benutzerkonto unter *API → Personal Access Token* einen Token erstellen. Ich sage dir dann, wo du ihn sicher einträgst (nicht in den Chat).
2. **Deploy-Zugang für Supabase** (weil mein direkter Zugang jetzt abgeschaltet ist):
   - Supabase-Dashboard → oben rechts Avatar → *Account preferences* → **Access Tokens** → *Generate new token* → kopieren.
   - github.com/halloekes/lernkonto → *Settings* → *Secrets and variables* → *Actions* → *New repository secret*: Name `SUPABASE_ACCESS_TOKEN`, Wert einfügen.
   - Dasselbe mit Name `SUPABASE_DB_PASSWORD` und dem Datenbank-Passwort des Projekts (Supabase → *Project Settings* → *Database*; falls unbekannt: *Reset database password*).
3. Eine kurze Bestätigung, ob beide Kinder Stundenplan, Vertretungen und Klassenarbeiten in beste.schule sehen.

## 7. Technisches (für später)

- Code: github.com/halloekes/lernkonto · Entscheidungen: `docs/DECISIONS.md` · Wiederherstellung: `docs/WIEDERHERSTELLUNG.md`
- Abnahmetests: `supabase/tests/rls_test.sql` (50 Prüfungen RLS/Grants/Storage), `supabase/functions/_shared/*_test.ts` (Verdienstlogik u. a.), `scripts/e2e.ts` (50 Prüfungen Ende-zu-Ende).
