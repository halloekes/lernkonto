# Lernkonto – Spezifikation

Stand: November 2026. Grundlage ist ein in claude.ai getesteter Prototyp (Ablauf: Stoff → Erklärung → Aufgaben → Zusammenfassung → Gutschrift).

## 1. Problem und Ziel

Die Kinder arbeiten den Unterrichtsstoff nicht laufend nach. Gelernt wird erst, wenn eine Klassenarbeit angekündigt ist; dann ist der Rückstand so groß, dass die Eltern erklären müssen. Ziel: eine tägliche Routine von 10–15 Minuten, die die Kinder allein schaffen, mit Taschengeld als Anreiz, und die vor Klassenarbeiten von selbst in einen Vorbereitungsmodus wechselt.

Erfolg nach 4 Wochen Livebetrieb:
- Beide Kinder schaffen an mindestens 3 von 5 Schultagen eine Einheit, ohne erinnert zu werden.
- Vor jeder Klassenarbeit gab es mindestens 3 Vorbereitungseinheiten im Fach.
- Eltern müssen nicht mehr inhaltlich erklären.

## 2. Nutzer

- **Kinder:** Schulkinder ab Klasse 5 (Klassenstufe pro Kind im Profil). Die Schulen nutzen beste.schule, optional VP24 (stundenplan24.de). Nutzung vor allem am Handy, auch außerhalb des eigenen WLANs.
- **Eltern:** zwei Elternkonten, gleiche Rechte.

Namen, Klassen und Schulzugänge sind Daten, nicht Code. Nichts Familienspezifisches hart kodieren.

## 3. Architektur

| Teil | Wahl | Begründung |
|---|---|---|
| Frontend | Vite + React + TypeScript, PWA (vite-plugin-pwa), gehostet auf GitHub Pages | statisch reicht, alle Geheimnisse liegen im Backend |
| Auth | Supabase Auth, E-Mail + Passwort | Eltern legen Kinderkonten an; für Kinder ohne eigene Mail Gmail-Plus-Adressen der Eltern (`name+kind@gmail.com`) |
| Datenbank | Supabase Postgres mit RLS | |
| Server-Logik | Supabase Edge Functions (Deno) | KI-Aufrufe, Verdienstlogik, Schul-Sync |
| Zeitpläne | pg_cron + pg_net | täglicher Schul-Sync, Erinnerungen |
| Geheimnisse | Supabase Vault | beste.schule-Tokens, VP24-Zugang |
| Fotos | Supabase Storage, privater Bucket `photos` | dauerhaft, nie gelöscht |
| Backup | GitHub Action, nachts | Datenbank-Dump und Fotos gemeinsam in ein zweites Ziel (siehe 4.1) |
| KI | Anthropic Messages API | Modell per Env: `MODEL_MAIN` (Erklären, Aufgaben, Korrektur), `MODEL_QUICK` (Zusammenfassung prüfen) |

Supabase-Region: EU (Frankfurt).

Vor Livegang prüfen: Anthropics Nutzungsrichtlinien für Anwendungen, die von Minderjährigen genutzt werden, und die dort geforderten Schutzmaßnahmen umsetzen. Die Prompt-Regeln in Abschnitt 7 sind ein Teil davon.

## 4. Datenmodell

Alle Tabellen mit RLS. `family_id` überall, wo Daten einer Familie gehören.

```
families(id, name, created_at)

profiles(
  id uuid pk = auth.users.id,
  family_id, role text check (role in ('parent','child')),
  display_name, grade int null,          -- nur bei child
  created_at
)

family_settings(
  family_id pk,
  cents_per_day int default 100,
  streak_days int default 5,
  streak_bonus_cents int default 200,
  weekly_cap_cents int default 700,
  exam_lead_days int default 10,         -- ab wann Prüfungsmodus
  photo_required_subjects text[] default '{Mathematik}',
  reminder_time time default '18:30',
  daily_ai_call_limit int default 40     -- pro Kind und Tag
)

school_links(
  id, child_id, provider text check (provider in ('beste_schule','vp24')),
  vault_secret_id uuid,                  -- Verweis auf Vault, nie Klartext
  external_student_id text null,         -- beste.schule: Schüler-ID im Konto
  class_label text null,                 -- VP24: z. B. "8b"
  status text, last_sync_at, last_error text null
)

lessons(                                  -- Cache, vom Sync befüllt
  id, child_id, date, period int, subject text, subject_short text,
  cancelled bool, note text null, source text, unique(child_id,date,period,source)
)

school_events(                            -- Klassenarbeiten, Tests, Hausaufgaben
  id, child_id, kind text check (kind in ('exam','homework')),
  subject text, date date, title text null, external_id text,
  source text, unique(child_id, source, external_id)
)

sessions(
  id, child_id, date, created_at,
  subject text, mode text check (mode in ('daily','exam_prep')),
  exam_event_id null,
  notes text, struggle text,
  status text check (status in ('started','tasks_done','completed','abandoned')),
  flagged bool default false,            -- KI hat Belastung o. Ä. erkannt (Abschnitt 7)
  follow_ups int default 0, hints_used int default 0,
  first_correct int null, task_count int null,
  reflection text null
)

session_messages(id, session_id, role, content, created_at)   -- Erklärung + Nachfragen

session_photos(
  id, session_id, child_id, family_id,
  kind text check (kind in ('material','solution')),   -- Stoff oder Lösungsweg
  round int null,                        -- bei 'solution': Abgaberunde 1 oder 2
  storage_path text unique,              -- photos/{family_id}/{child_id}/{yyyy}/{mm}/{session_id}/{kind}-{n}.jpg
  width int, height int, bytes int, sha256 text,
  subject text, created_at
)

session_tasks(
  id, session_id, idx int, question text, hint text,
  solution text,                          -- nie per RLS für child lesbar
  answer_1 text, correct_1 bool, comment_1 text,
  answer_2 text null, correct_2 bool null, comment_2 text null
)

ledger(                                   -- append-only
  id, child_id, date, cents int, kind text check (kind in ('day','streak_bonus','payout','correction')),
  session_id null, created_by uuid, created_at,
  unique(child_id, date, kind) where kind in ('day','streak_bonus')
)

ai_calls(id, child_id, session_id, purpose, model, input_tokens, output_tokens, created_at)
```

Kontostand = `sum(ledger.cents)` (View `balances`). Serie = View oder Funktion, die aus `ledger` (kind='day') rückwärts zählt.

RLS-Grundsätze:
- child: liest eigene `profiles`, `lessons`, `school_events`, `sessions`, `session_messages`, `ledger`; liest `session_tasks` ohne Spalte `solution` (über View `session_tasks_public`). Schreibt direkt **nichts** außer über Edge Functions.
- parent: liest alles der eigenen Familie, schreibt `family_settings`, `profiles` der Kinder, `ledger` nur mit kind='payout'/'correction'.
- `school_links` ist für child unsichtbar.
- Storage-Bucket `photos` privat. Policies: child liest und lädt nur unter `photos/{family_id}/{eigene child_id}/…` hoch; parent liest alles unter `photos/{family_id}/…`. Niemand hat Update- oder Delete-Rechte auf Objekte, auch die Eltern nicht (nur Service-Role).

### 4.1 Datenhaltung und Backup

- Es wird nichts gelöscht: keine Delete-Policies auf Tabellen mit Nutzerdaten, keine Löschknöpfe in der UI. Abgebrochene Einheiten bleiben als `abandoned` erhalten.
- Fotos werden clientseitig auf max. 2000 px lange Kante verkleinert, als JPEG (Qualität ~0,85) gespeichert, EXIF vollständig entfernt. Das ist die dauerhafte Fassung; das Original vom Handy wird nicht hochgeladen. Größenordnung: ~300–600 KB pro Foto.
- Upload direkt in Storage über eine von der Edge Function `upload_url` ausgestellte signierte Upload-URL; danach legt die Funktion die Zeile in `session_photos` an (Hash, Maße, Größe). Die KI-Funktionen lesen die Fotos aus Storage, nicht aus dem Request.
- Supabase-Backups enthalten nur die Datenbank, nicht die Storage-Dateien. Deshalb eigener Backup-Job: GitHub Action, täglich 03:00, `supabase db dump` plus Sync des Buckets über die S3-kompatible Storage-Schnittstelle (z. B. rclone) in ein zweites Ziel (Cloudflare R2 oder Backblaze B2, versioniert, Objekt-Lock für 30 Tage). Ergebnis als Status im Elternbereich. Einmal pro Quartal Test-Wiederherstellung in ein leeres Projekt.
- Export für Eltern (Phase 3): ZIP pro Kind mit allen Fotos, geordnet nach Fach und Datum, plus JSON aller Einheiten.

## 5. Abläufe

### 5.1 Heute-Screen (Kind)

Zeigt:
1. Kontostand, Serie, „heute geschafft“ ja/nein.
2. Falls eine Klassenarbeit innerhalb `exam_lead_days` liegt: oben eine Karte „Mathe-Arbeit am Do, 4.12. Noch 6 Tage.“ mit Knopf „Dafür üben“ (startet `exam_prep`).
3. Die heutigen Fächer aus `lessons` (ausgefallene durchgestrichen) als Auswahl: „Was nimmst du dir vor?“. Nach 15 Uhr gilt der heutige Tag, davor der letzte Schultag.
4. Fallback ohne Schuldaten: Fachliste zur freien Wahl.

### 5.2 Lerneinheit

1. **Stoff:** Fach (vorausgewählt), mindestens 1 Foto (technische Obergrenze 20, DECISIONS 43), optional „Worum ging es?“, Pflicht „Wo hängst du?“. Fotos werden sofort hochgeladen und gespeichert (4.1), noch bevor die Erklärung startet. Im Prüfungsmodus zusätzlich: „Welche Themen kommen dran?“
2. **Erklärung:** Edge Function `explain` streamt die Antwort (SSE). Bis zu 5 Nachfragen. Bilder nur im ersten Aufruf; danach trägt die gespeicherte Erklärung den Kontext.
3. **Aufgaben:** Edge Function `generate_tasks` erzeugt 4 Aufgaben (Prüfungsmodus: 6, breiter gestreut). Speichert sie inkl. Lösung serverseitig, liefert nur Frage und Tipp.
4. **Abgabe:** Antworten tippen. In Fächern aus `photo_required_subjects` ist ein Foto des handschriftlichen Rechenwegs Pflicht; es wird als `kind='solution'` mit Runde gespeichert. Edge Function `grade` korrigiert. Runde 1: bei Fehler nur Hinweis. Runde 2 (nur falsche): Lösung plus kurzer Weg.
5. **Zusammenfassung:** ein bis zwei Sätze in eigenen Worten. Edge Function `complete` prüft sie mit `MODEL_QUICK` auf ernsthaften Versuch. Bei Ja: Verdienstlogik (5.3), Status `completed`.

Abbruch ist jederzeit möglich; offene Einheiten vom Vortag werden auf `abandoned` gesetzt, Fotos und Texte bleiben erhalten.

### 5.2a Mein Heft (Kind)

Archiv der eigenen Einheiten nach Fach und Datum: Fotos, Erklärung, Aufgaben mit Korrektur. Ein Kind kann eine alte Erklärung nachlesen, ohne die KI erneut zu fragen. Keine Geldbeträge und keine Statistik in dieser Ansicht.

### 5.2b Gedächtnis für den Prüfungsmodus

`generate_tasks` und `explain` im Modus `exam_prep` bekommen zusätzlich Material aus früheren Einheiten desselben Fachs: die Texte (`struggle`, Erklärungen, falsch gelöste Aufgaben) der letzten 8 Wochen und bis zu 6 Stoff-Fotos, bevorzugt aus Einheiten mit Fehlern. Daraus entstehen Wiederholungsaufgaben genau zu den Stellen, an denen das Kind schon einmal gehangen hat.

### 5.3 Verdienstlogik (Edge Function `complete`, transaktional)

- Bereits eine `day`-Buchung heute → nichts gutschreiben, Einheit trotzdem `completed`.
- Sonst:
  - Serie = Anzahl aufeinanderfolgender Schultage mit `day`-Buchung bis gestern + 1. Wochenenden, Feiertage und Ferien (Bundesland aus `family_settings.school_state`) unterbrechen nicht. Erledigt an einem schulfreien Tag zählt mit.
  - `day` = min(`cents_per_day`, Restbudget der Woche Mo–So bis `weekly_cap_cents`).
  - Wenn Serie % `streak_days` == 0: `streak_bonus` = min(`streak_bonus_cents`, Restbudget).
- Idempotent über den Unique-Index. Doppelte Requests dürfen nie doppelt buchen.

Schulfreie Tage: zuerst aus beste.schule, falls dort verfügbar; sonst Tabelle `school_holidays(state, date)` mit Ferien und Feiertagen des eingestellten Bundeslands, jährlich gepflegt.

### 5.4 Elternbereich

- Pro Kind: Kontostand, ausgezahlt gesamt, Serie, Einheiten diese Woche, nächste Klassenarbeiten.
- Liste der Einheiten mit Fach, „hing bei“, Ergebnis erster Versuch, Tipps, Nachfragen, Zusammenfassung, Aufgaben mit Antworten, dazu alle Fotos (Stoff und Lösungswege) als Vorschaubilder mit Vollansicht.
- Backup-Status (letzter erfolgreicher Lauf, Anzahl gesicherter Fotos).
- „Auszahlen“: bucht `payout` über den aktuellen Kontostand (Bestätigungsschritt).
- Einstellungen aus `family_settings`. Kinder anlegen (Name, Klasse, Login). Schulzugang pro Kind hinterlegen und Verbindung testen.
- Sync-Status je Schnittstelle mit letztem Fehler.

### 5.5 Erinnerungen (Phase 3)

Web-Push zur `reminder_time`, nur an Schultagen und nur, wenn heute noch keine Einheit abgeschlossen ist. Hinweis in der App: Auf iOS funktioniert Push nur, wenn die PWA zum Home-Bildschirm hinzugefügt wurde.

## 6. Schul-Schnittstellen

### 6.1 beste.schule (primär)

- Dokumentierte REST-API, Authentifizierung per Personal Access Token als `Authorization: Bearer <token>`. Token erstellt man im beste.schule-Benutzerkonto unter API → Personal Access Token. Der Token handelt wie das Konto selbst: nur serverseitig, verschlüsselt, nur lesende Aufrufe.
- Ein Konto kann mehrere Kinder enthalten. Dann ein Token, getrennte `school_links` pro Kind mit `external_student_id`.
- Benötigt: Stundenplan inkl. Vertretungen/Ausfall, Klassenarbeiten, Hausaufgaben, schulfreie Tage falls vorhanden. **Nicht** abrufen: Noten, Fehlzeiten.
- **Vorgehen:** Endpunkte nicht raten. Zuerst `scripts/discover-beste-schule.ts`: ruft die in der offiziellen Doku (beste.schule/documentation) genannten Routen mit einem Token aus `.env` ab und speichert die Rohantworten. Danach anonymisieren (Namen, Freitexte ersetzen) und als Fixtures nach `supabase/functions/_shared/fixtures/beste-schule/` legen. Parser gegen diese Fixtures entwickeln und testen.
- Referenzen aus der Community, um Routen und Eigenheiten zu verstehen (Code nicht ungeprüft übernehmen): `github.com/mhaack/better-student-app` (hat ein Discover-Skript), `github.com/RF1705/beste-schule` (Home-Assistant-Integration, Stundenplan, Hausaufgaben, Klassenarbeiten, mehrere Kinder pro Konto).
- Sync: Edge Function `sync_school`, per pg_cron werktags 06:00 und 14:30, plus manuell aus dem Elternbereich. Zeitraum: heute bis +21 Tage für Termine, letzter Schultag bis +7 Tage für Stunden.

### 6.2 VP24 / stundenplan24.de (Phase 4, nur falls nötig)

- Keine offizielle API. Zugang über Schulnummer und Schülerpasswort (schulweit, in der Schule erfragt). Die Daten sind XML-Dateien pro Tag.
- Nur einbauen, wenn beste.schule Vertretungen oder Ausfälle nicht zuverlässig liefert.
- Referenz für Abruf und Format: Python-Paket `vpmobil` (github.com/Annhilati/vpmobil-py), inoffiziell und nicht mit Indiware verbunden. Logik in TypeScript nachbauen, nicht das Paket einbinden.
- Muss ohne Absturz scheitern können; bei Fehler `school_links.status='error'` und Fallback auf beste.schule bzw. manuelle Wahl.

## 7. KI

Alle Aufrufe in Edge Functions, mit `ai_calls`-Protokoll und Tageslimit pro Kind (`daily_ai_call_limit`). Bei Überschreitung freundliche Meldung, keine stillen Fehler.

Gemeinsame Regeln für alle Prompts (System-Prompt):
- Du bist Nachhilfelehrer für ein Kind der Klasse {grade} in {Bundesland}. Nur Schulstoff. Bei anderen Themen freundlich zum Stoff zurückführen.
- Du-Form, altersgerecht, kurz. Kein LaTeX: Brüche 3/4, Mal ·, Geteilt :, Hochzahlen ² ³.
- Aufgaben auf den Fotos nicht lösen (können Hausaufgaben sein); eigene Beispiele verwenden.
- Bei Anzeichen von Belastung, Mobbing oder Gefahr nicht weiterüben, sondern das Kind ermutigen, jederzeit mit Mama oder Papa darüber zu reden (keine Telefonnummern oder Beratungsstellen); Einheit für die Eltern markieren (`sessions.flagged=true`, Spalte ergänzen).

| Funktion | Modell | Ausgabe | Kernanweisung |
|---|---|---|---|
| `explain` | MAIN | Text, gestreamt | Nur den Punkt erklären, an dem das Kind hängt. Ein Satz Überblick, Schritt für Schritt mit eigenem durchgerechnetem Beispiel, ein typischer Fehler, eine Kontrollfrage ohne Antwort. Max. ~250 Wörter. Wenn Fotos unbrauchbar: sagen und um besseres bitten. |
| `explain` (Nachfrage) | MAIN | Text, gestreamt | Max. ~150 Wörter. |
| `generate_tasks` | MAIN | JSON `[{frage, tipp, loesung}]` per Tool-Use/Structured Output | Gleiche Art wie der Stoff, Schwerpunkt Schwachstelle, leicht → mittel, eindeutig, kurz eintippbar, keine Zeichenaufgaben, nicht identisch mit Fotos oder Beispiel. Prüfungsmodus: 6 Aufgaben über die genannten Themen. |
| `grade` | MAIN | JSON `[{nr, richtig, kommentar}]` | Gleichwertige Schreibweisen und Tippfehler sind richtig. Runde 1: Fehler benennen, Lösung nicht verraten. Runde 2: Lösung und Weg in einem Satz. Lob kurz und ehrlich. Foto des Rechenwegs auswerten, falls vorhanden. |
| `complete` (Prüfung) | QUICK | JSON `{ok, kommentar}` | Ernsthafter eigener Versuch mit Themenbezug? „weiß nicht“, Unsinn, kopierte Aufgabentexte = nein. |

JSON-Ausgaben über Tool-Use mit Schema erzwingen, nicht über Textparsing. Bei ungültiger Antwort einmal automatisch wiederholen, dann Fehler an den Client.

Bilder: Die KI bekommt die gespeicherte 2000-px-Fassung aus Storage (4.1). Keine Bilddaten in `session_messages` oder `ai_calls`, dort nur Verweise auf `session_photos.id`.

## 8. Oberfläche

Mobile first. Gestaltung aus dem Prototyp übernehmen: Karopapier-Hintergrund, Heftseite mit rotem Rand, Korrekturen als roter Handschrift-Kommentar am Rand (✓ / f), Kontostand mit Textmarker-Gelb. Hell- und Dunkelmodus. Schrift: Atkinson Hyperlegible, für Randkommentare Caveat. Die Kinder-Ansicht soll für eine 8.-Klässlerin nicht kindisch wirken: wenig Deko, keine Maskottchen.

Zugänglichkeit: sichtbarer Fokus, Tastaturbedienung, `prefers-reduced-motion`, ausreichende Kontraste.

## 9. Phasen

**Phase 1 – Kernschleife (Ziel: von beiden Kindern nutzbar)**
- Supabase-Projekt, Migrationen, RLS, Seeds nur für lokale Entwicklung.
- Auth, Familie, Eltern legen Kinder an.
- Storage-Bucket mit Policies, Foto-Upload (4.1), Backup-Job inklusive Fotos.
- Lerneinheit komplett (5.2) mit manueller Fachwahl.
- Verdienstlogik mit Tests (5.3), Elternbereich (5.4) ohne Schuldaten.
- Deploy: Frontend auf GitHub Pages via GitHub Action, Edge Functions via Supabase CLI.
- Abnahme: Ein Kind schafft eine Einheit auf dem Handy in unter 15 Minuten; Gutschrift erscheint; zweite Einheit am selben Tag bucht nichts; Kind kann `solution` über keine API lesen (Test); Kind kann keine Fotos der Schwester lesen und niemand kann Fotos löschen (Test); der Backup-Job hat Datenbank und Fotos gesichert und eine Test-Wiederherstellung ist gelaufen.

**Phase 2 – beste.schule**
- Discover-Skript, Fixtures, Parser mit Tests, `sync_school`, Cron.
- Heute-Screen mit Fächern und Ausfällen, Klassenarbeits-Karte, Prüfungsmodus mit Gedächtnis (5.2b).
- „Mein Heft“ (5.2a).
- Schulfreie Tage für die Serie.
- Abnahme: Für beide Kinder erscheinen die echten Fächer des Tages und die nächsten Arbeiten; bei Ausfall der Schnittstelle läuft die App mit manueller Wahl.

**Phase 3 – Routine**
- Web-Push-Erinnerung, Wochenübersicht für Eltern (Sonntagabend, Push oder E-Mail).

**Phase 4 – VP24 (nur falls nötig)**

## 10. Bewusst nicht in v1

Noten, Ranglisten oder Vergleiche zwischen den Kindern, freier KI-Chat, Lehrer- oder Schulzugänge, Mehrfamilienbetrieb, Löschfunktionen.

## 11. Vorbereitung durch die Eltern

- Supabase-Projekt (Region Frankfurt) und Zugang für die Supabase CLI.
- Anthropic-API-Key mit Ausgabenlimit in der Console.
- Zweites Speicherziel für Backups (Cloudflare R2 oder Backblaze B2) mit Zugangsschlüssel für die GitHub Action.
- GitHub-Repo `lernkonto`, GitHub Pages aktiviert.
- beste.schule: pro Konto einen Personal Access Token erstellen; zunächst nur lokal in `.env` für das Discover-Skript.
- VP24-Zugangsdaten erst in Phase 4.
