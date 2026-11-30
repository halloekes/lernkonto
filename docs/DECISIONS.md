# Entscheidungen

Wo SPEC.md etwas offenlässt, steht hier die gewählte Lösung mit Begründung. Neueste unten.

## 2026-11-30 – Aufbau Phase 1

1. **Werkzeuge ohne Admin-Rechte.** Node, Deno, Supabase-CLI und GitHub-CLI liegen in `~/.local`. Git kommt aus den Command Line Tools (`/Library/Developer/CommandLineTools`), weil das Xcode-Git eine Lizenzbestätigung mit Admin-Passwort verlangt.
2. **`node_modules` außerhalb von OneDrive.** Das Projekt liegt in OneDrive; `node_modules` ist ein Symlink nach `~/.cache/lernkonto/node_modules`, damit nicht zehntausende Dateien synchronisiert werden.
3. **Repo öffentlich.** GitHub Pages braucht bei privaten Repos ein Bezahl-Abo. Im Code liegen keine Geheimnisse und keine Familiendaten (SPEC 2). Der Supabase-Publishable-Key im Frontend ist per Definition öffentlich; geschützt wird über RLS.
4. **Backup-Ziel: privates GitHub-Repo `lernkonto-backup` statt R2/B2.** Der Elternteil will kein weiteres Konto anlegen. Versionierung übernimmt die Git-Historie (Branch-Schutz gegen Force-Push und Löschen statt Objekt-Lock). Größenabschätzung: ~0,5 MB/Foto, 2 Kinder, ~1–2 Fotos/Tag → ~0,5–1 GB/Jahr; bei >3 GB neu bewerten (z. B. Git LFS oder Speicherdienst).
5. **Backup ohne Datenbank-Passwort.** Statt `pg_dump` (bräuchte DB-Passwort als GitHub-Secret) exportiert die Edge Function `backup_export` alle Tabellen als JSON und liefert kurzlebige signierte URLs für neue Fotos. Sie ist mit einem eigenen Backup-Token geschützt, dessen Hash in der Datenbank liegt; das Token selbst nur als GitHub-Secret. Schema = Migrationen im Repo. Test-Wiederherstellung: GitHub Action startet ein leeres lokales Supabase (`supabase start`), spielt die Migrationen ein, lädt das JSON und vergleicht Zeilenzahlen und Foto-Hashes.
6. **Zusätzliche Grants entzogen.** Supabase vergibt per Default TRUNCATE/REFERENCES/TRIGGER an `anon` und `authenticated` – auch bei abgeschalteten Auto-Grants. TRUNCATE umgeht RLS; alles entzogen (auch für künftige Tabellen). `service_role` hat weder DELETE noch TRUNCATE auf `public`.
7. **Musterlösung per Spalten-Grant geschützt.** `authenticated` hat auf `session_tasks` SELECT nur auf die Spalten ohne `solution`; die View `session_tasks_public` (security_invoker) zeigt dieselben Spalten. Eltern bekommen Lösungen über die RPC `parent_session_tasks` (prüft Elternrolle).
8. **Kinder lesen `family_settings`.** Nicht in SPEC 4 aufgeführt, aber der Client braucht `photo_required_subjects` und `exam_lead_days`. Enthält nichts Schützenswertes.
9. **Verdienstlogik: Berechnung in TypeScript, Buchung in SQL.** Die reine Funktion `_shared/earnings.ts` (vollständig mit Deno getestet) berechnet Serie, Tagesbetrag und Bonus. `complete_session_and_book` (nur `service_role`) bucht in einer Transaktion mit Advisory-Lock pro Kind und `on conflict do nothing` auf dem Unique-Index → doppelte Requests buchen nie doppelt. Der Tagesbetrag wird auch bei 0 Cent (Wochenlimit erreicht) gebucht, damit die Serie weiterläuft.
10. **Serie zählt rückwärts:** Tage mit `day`-Buchung zählen; schulfreie Tage (Wochenende, Einträge in `school_holidays`) ohne Buchung werden übersprungen; ein Schultag ohne Buchung beendet die Serie. Wochenlimit gilt Mo–So für `day` + `streak_bonus`.
11. **Offene Einheiten vom Vortag** setzt ein pg_cron-Job stündlich auf `abandoned`.
12. **RLS-Tests** laufen als SQL-Skript (`supabase/tests/rls_test.sql`) in einer Transaktion gegen das Projekt und rollen immer zurück (pgTAP wäre eine zusätzliche Extension im Produktivprojekt).
