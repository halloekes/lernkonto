# Wiederherstellung aus der Sicherung

Die Sicherung liegt im privaten Repo `halloekes/lernkonto-backup`:

- `db/dump.json` – alle Tabellen als JSON (inkl. Konten, aber seit 1.12.2026 ohne Passwort-Hashes), täglich überschrieben. Jede frühere Version steht in der Git-Historie.
- `photos/…` – alle Fotos im selben Pfad wie im Storage-Bucket `photos`, nur hinzugefügt, nie gelöscht.
- `db/last-run.json` – Zahlen des letzten Laufs.

Jede Nacht wird die Sicherung automatisch in eine leere lokale Supabase-Datenbank eingespielt und geprüft (Zeilenzahlen, Prüfsumme jedes Fotos). Ergebnis: Elternbereich → Übersicht → „Sicherung“.

## Ernstfall: neues Supabase-Projekt

1. Neues Supabase-Projekt anlegen (Region Frankfurt), Einstellungen wie in CLAUDE.md (Data API an, automatische Grants aus).
2. Migrationen einspielen: `supabase link --project-ref <neu>` und `supabase db push` im Repo `lernkonto`.
3. Daten einspielen: `RESTORE_DB_URL=<Verbindungs-URI des neuen Projekts> deno run --node-modules-dir=none -A scripts/restore-test.ts <pfad-zum-backup-repo>` – das Skript schreibt alle Zeilen und prüft danach Zählungen und Foto-Prüfsummen.
4. Fotos hochladen: Inhalt von `photos/` in den Bucket `photos` kopieren (z. B. mit `rclone` über die S3-Schnittstelle des neuen Projekts), Pfade unverändert.
5. Edge Function `api` deployen (`supabase functions deploy api --no-verify-jwt`), Secrets `ANTHROPIC_API_KEY`, `MODEL_MAIN`, `MODEL_QUICK` setzen.
6. Im Frontend `.env.production` auf die neue Projekt-URL und den neuen Publishable Key ändern, pushen.
7. Neues Backup-Token erzeugen (Hash in `private.backup_tokens`, Token als Secret `BACKUP_TOKEN` im Backup-Repo) und `LERNKONTO_API` im Backup-Workflow anpassen.
8. **Passwörter neu setzen:** Die Sicherung enthält keine Passwort-Hashes (seit 1.12.2026). Die Konten sind nach Schritt 3 vorhanden, aber ohne Passwort. Elternkonto: im Supabase-Dashboard unter *Authentication → Users* ein neues Passwort setzen. Kinder: danach im Elternbereich unter *Konten → Ändern*.
9. **beste.schule-Token neu eintragen:** Tokens liegen im Supabase Vault und sind nicht in der Sicherung. Im Elternbereich unter *Konten → Schulzugang* neu verbinden.

Einmal im Quartal: Schritte 1–4 testweise in einem leeren Projekt durchspielen (SPEC 4.1). Die nächtliche lokale Test-Wiederherstellung deckt Schritt 2–3 bereits automatisch ab.
