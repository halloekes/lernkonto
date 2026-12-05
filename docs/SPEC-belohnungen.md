# Erweiterung: Belohnungen, Reaktionen, Blitzrunde, Teamziel, Gestaltung

Ablage im Repo: `docs/SPEC-belohnungen.md`. Gilt zusätzlich zu SPEC.md und CLAUDE.md.

Wichtig: Das Repo ist öffentlich. In Code, Doku, Tests, Seeds und Commit-Nachrichten keine echten Namen, Spitznamen, Klassen oder Familiendetails. Beispiele immer neutral („Kind A“, „Elternteil B“). Wer welches Kind verwaltet, wird ausschließlich in der App eingestellt.

## 0. Grundsätze

- Jede Belohnungsart ist eine Option, die man **pro Kind** ein- und ausschaltet. Ist eine Option aus, zeigt die Kinderansicht davon **nichts** an: keine Beträge, keine Sterne, keine leeren Platzhalter, keine Hinweise auf „bald“.
- Ausgangszustand nach dem Deploy: Geld **aus**, Sterne **aus**, Teamziel **aus** für alle Kinder. Reaktionen, Blitzrunde und Gestaltung sind an.
- Belohnt wird das Dranbleiben, nie die Richtigkeit. Ausnahme ist die Blitzrunde, dort gibt es kleine Bonussterne pro richtiger Antwort.
- Alles Buchende (Geld, Sterne) passiert ausschließlich serverseitig, transaktional und idempotent.
- Keine Ranglisten, keine Zufallsbelohnungen, keine Push-Nachrichten mit schlechtem Gewissen.

## 1. Rechte: wer verwaltet welches Kind

Neu: Ein Elternteil kann alle Kinder der Familie **sehen** (wie bisher), aber nur die Kinder **verwalten**, die ihm zugeordnet sind.

```
child_managers(child_id, parent_id, created_at, primary key(child_id, parent_id))
profiles: neue Spalte is_owner boolean default false   -- genau ein Elternteil pro Familie, gesetzt für das bestehende Erst-Konto
```

- **Verwalten** heißt für dieses Kind: Optionen ein/aus (Geld, Sterne), Wunschliste bearbeiten, Wunsch-Einlösungen bestätigen oder ablehnen, Auszahlen, Klasse ändern, Kinderpasswort setzen.
- **Zuordnung pflegen** darf nur das Elternteil mit `is_owner`. Im Elternbereich unter „Konten“ pro Elternteil Häkchen je Kind: „verwaltet“.
- Migration: Alle bestehenden Elternkonten verwalten zunächst alle Kinder. Der Owner nimmt die Einschränkung danach selbst in der App vor.
- Eine Hilfsfunktion `private.manages_child(child_id)` für RLS und Edge Functions. Alle bisherigen Verwaltungsaktionen (`pay_out`, `family_admin set_password`, Klasse ändern, Einstellungen) prüfen künftig diese Funktion statt nur „ist Elternteil“.
- Familienweite Einstellungen (Beträge, Sternwerte, Teamziel) darf nur der Owner ändern.
- Tests: Ein Elternteil, das Kind A nicht verwaltet, kann dessen Wunschliste, Optionen und Auszahlungen nicht ändern, sieht Kind A aber weiterhin.

## 2. Optionen pro Kind

```
child_settings(
  child_id primary key,
  money_enabled boolean default false,
  stars_enabled boolean default false,
  updated_by uuid, updated_at
)
```

- Falls schon ein familienweites `money_enabled` existiert: in `child_settings` überführen und das alte Feld entfernen.
- Die `today`-Antwort und das Ergebnis von `complete` enthalten nur die Teile, die für das Kind eingeschaltet sind. Die Kinderansicht entscheidet nicht selbst, was sie zeigt, sondern rendert, was kommt.
- Geld aus: `complete` bucht nichts ins Ledger; Kontostand und Auszahlen im Elternbereich für dieses Kind ausgeblendet mit Hinweis „Taschengeld ist für dieses Kind ausgeschaltet“.
- Einschalten wirkt nur nach vorn, nichts wird rückwirkend gutgeschrieben.

## 3. Sterne und Wunschliste

### Sterne

```
family_settings: stars_per_unit int default 10,
                 stars_exam_bonus int default 5,
                 stars_week_goal int default 20,
                 stars_blitz_per_correct int default 2,
                 week_goal_days int default 5
star_ledger(id, child_id, date, stars int, kind text check (kind in
  ('unit','exam_bonus','week_goal','blitz','redeem','redeem_cancel','correction')),
  session_id null, wish_id null, created_by, created_at)
  unique(child_id, date, kind) where kind in ('unit','exam_bonus','week_goal')
```

- Gutschrift in `complete`, nur wenn `stars_enabled`: einmal pro Tag `unit`, bei Prüfungsvorbereitung zusätzlich `exam_bonus`, beim Erreichen des Wochenziels (Lerntage dieser Woche = `week_goal_days`) einmalig `week_goal`.
- Stand = Summe `star_ledger`. Reservierte Sterne offener Wünsche werden als „reserviert“ angezeigt.
- Der bisherige Bonus-Pfad heißt bei Sternen „Wochenziel“ und zeigt die Sterne statt Euro. Sind Geld und Sterne an, werden beide gezeigt.

### Wunschliste

```
wishes(id, child_id, title text, emoji text null, stars int check (stars > 0),
       active boolean default true, created_by, created_at, updated_at)
wish_redemptions(id, wish_id, child_id, stars int,
       status text check (status in ('requested','approved','declined','cancelled')),
       requested_at, decided_by null, decided_at null, note text null)
```

- Wünsche legen nur Eltern an, die das Kind verwalten. Titel max. 60 Zeichen, Sternepreis 1–10.000. Löschen gibt es nicht, nur `active=false`.
- Kind sieht aktive Wünsche mit Fortschritt („noch 35 Sterne“) und kann einlösen, wenn genug Sterne frei sind. Dabei wird sofort eine `redeem`-Buchung angelegt (Sterne reserviert).
- Verwaltende Eltern sehen offene Einlösungen oben im Elternbereich: „Bestätigen“ (Status `approved`) oder „Ablehnen“ mit optionalem Satz (Status `declined`, Gegenbuchung `redeem_cancel`). Das Kind kann eine offene Einlösung selbst zurückziehen (`cancelled`, Gegenbuchung).
- Kind sieht seine Einlösungen mit Status und ggf. dem Satz der Eltern.
- Alles nur sichtbar, wenn `stars_enabled` für dieses Kind an ist.

## 4. Reaktionen der Eltern

```
reactions(id, session_id, child_id, parent_id, emoji text, message text null check (char_length(message) <= 140),
          created_at, seen_at null)
```

- Im Elternbereich unter „Einheiten“ an jeder abgeschlossenen Einheit: feste Auswahl 💪 ⭐ 🎉 👏 ❤️ 🤓 plus optional ein Satz. Ein Elternteil kann pro Einheit eine Reaktion geben und sie ändern. Jedes Elternteil, das das Kind sehen kann, darf reagieren (nicht nur verwaltende).
- Kind: Beim nächsten Öffnen oben auf der Startseite eine Karte „Papa findet deine Mathe-Einheit 💪“ mit dem Satz, Name des Elternteils aus dessen `display_name`. Nach dem Ansehen `seen_at` setzen. In „Mein Heft“ an der Einheit dauerhaft sichtbar.
- Text der Eltern wird angezeigt, nicht an die KI gegeben.

## 5. Blitzrunde

- Angebot nach jeder abgeschlossenen Einheit, freiwillig: „Blitzrunde? 5 schnelle Fragen aus deinen alten Aufgaben.“ Zusätzlich auf der Startseite einmal pro Tag startbar, sobald genug Material da ist.
- Material: frühere Aufgaben des Kindes aus `session_tasks`, bevorzugt solche mit Fehler im ersten Versuch, sonst beliebige, aus den letzten 8 Wochen. Unter 5 verfügbaren Aufgaben: Blitzrunde nicht anbieten.
- Edge Function `blitz_start`: wählt 5 Aufgaben, erzeugt mit `MODEL_QUICK` pro Aufgabe eine Multiple-Choice-Fassung (die Musterlösung als richtige Antwort plus drei plausible falsche, kurz). Antwort an den Client inkl. richtiger Option, da hier nichts Wertvolles hängt.
- Client: kein Timer, kein Zeitdruck. Eine Frage nach der anderen, sofortiges Feedback grün/rot; die Runde endet, wenn alle 5 Fragen beantwortet sind. Am Ende Ergebnis und persönlicher Rekord, gezählt nur nach richtigen Antworten („4 von 5“, „Neuer Rekord: 4 von 5!“), keine Zeit. Kein Vergleich mit anderen. (Geändert am 5.12.2026: vorher 60-Sekunden-Timer.)
- Edge Function `blitz_finish`: speichert das Ergebnis, bucht bei `stars_enabled` `stars_blitz_per_correct` je richtige Antwort, höchstens einmal pro Tag.

```
blitz_runs(id, child_id, date, started_at, finished_at, correct int, total int, task_ids uuid[])
```

- Ziel ist Wiederholen eigener Fehler. Das darf man im Text ruhig sagen: „Fragen aus deinen alten Aufgaben.“

## 6. Teamziel

- Familienweite Option `team_goal_enabled` (Standard aus), `team_goal_units` (Standard 8 pro Woche), `team_goal_reward` (Freitext, max. 80 Zeichen, z. B. „Pizzaabend“). Nur der Owner stellt das ein.
- Zählt abgeschlossene Einheiten aller aktiven Kinder Mo–So, höchstens eine Einheit pro Kind und Tag.
- Kinderansicht: Karte „Teamziel: 5 von 8 – zusammen schafft ihr …“ mit gemeinsamer Fortschrittsleiste. Keine Aufschlüsselung, wer wie viel beigetragen hat.
- Erreicht: Konfetti beim Kind, das den letzten Schritt macht; Hinweis an beide beim nächsten Öffnen; im Elternbereich „Teamziel erreicht“.

## 7. Gestaltung (für alle Kinder)

- Pro Kind wählbar: Farbschema und Profil-Emoji. Gespeichert in `profiles.theme` und `profiles.avatar`.
- Mindestens sechs Schemata, darunter das bisherige Karopapier. Mischung aus verspielt und erwachsen, z. B. Karopapier, Nacht, Ozean, Wald, Sonnenuntergang, Neon (dunkel). Alle mit ausreichendem Kontrast (WCAG AA für Text), Rotstift-Kommentare bleiben gut lesbar.
- Freischalten über die Stufen: zwei Schemata sind von Anfang an da, die übrigen kommen mit steigender Stufe. Das funktioniert unabhängig davon, ob Sterne an sind.
- Auswahl unter einem neuen Menüpunkt „Mein Look“ in der Kinderansicht mit Vorschau.

## 8. Reihenfolge und Abnahme

1. Rechte (Abschnitt 1) und Optionen pro Kind (2), inklusive Migration und RLS-Tests.
2. Sterne und Wunschliste (3).
3. Reaktionen (4).
4. Blitzrunde (5).
5. Teamziel (6) und Gestaltung (7).

Nach jedem Schritt: Tests grün, Deploy, mit dem Testkind durchklicken, `docs/UEBERGABE.md` ergänzen. Abnahme insgesamt:
- Mit allen Optionen aus sieht die Kinderansicht keinen Euro und keinen Stern.
- Optionen lassen sich pro Kind unabhängig schalten.
- Ein Elternteil ohne Verwaltungsrecht für ein Kind kann dessen Wunschliste, Optionen und Auszahlungen nicht ändern (Test auf API-Ebene, nicht nur UI).
- Sterne werden nie doppelt gebucht, Einlösungen sind konsistent (reserviert, bestätigt, abgelehnt, zurückgezogen).
