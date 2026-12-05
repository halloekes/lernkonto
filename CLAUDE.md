# Lernkonto – Projektregeln

Familien-App: Kinder arbeiten täglich 10–15 Minuten Schulstoff nach (Foto hochladen, KI erklärt, KI stellt Übungsaufgaben) und sammeln dafür Aura („Aura Farming“), die sie auf ihrer Wunschliste einlösen. Taschengeld ist seit dem 5.12.2026 ein normaler Wunsch auf der Wunschliste, kein eigenes Konto mehr. Eltern sehen Fortschritt und bestätigen Einlösungen. Die vollständige Spezifikation steht in `SPEC.md`. Lies sie vor jeder größeren Änderung.

## Nicht verhandelbar

- **Aura gibt es fürs Dranbleiben, nicht für richtige Antworten** (einzige, bewusst kleine Ausnahme: Blitzrunde). Die Belohnungslogik läuft ausschließlich serverseitig (Edge Function bzw. SQL-Funktionen), nie im Client. Die alten Geld-Tabellen und -Spalten (`ledger`, `balances`, Geld-Felder in `family_settings`, `money_enabled`) bleiben unverändert erhalten, werden aber nicht mehr gelesen oder beschrieben (siehe `docs/DECISIONS.md` 83).
- **Musterlösungen verlassen den Server erst nach dem letzten Versuch.** Der Client bekommt Aufgabe und Tipp, nie die Lösung vorab.
- **Keine Noten in der Kinder-Ansicht.** Noten aus beste.schule werden gar nicht abgerufen (v1).
- **Geheimnisse nur serverseitig:** Anthropic-API-Key, beste.schule-Tokens, VP24-Zugangsdaten. Tokens verschlüsselt (Supabase Vault). Nie im Browser, nie in Logs, nie im Repo.
- **Nichts geht verloren.** Alle Daten und alle hochgeladenen Fotos (Stoff und Lösungswege) bleiben dauerhaft erhalten. Es gibt kein Löschen in der App, nur Status-Felder. Fotos liegen in einem privaten Storage-Bucket, sind nur für das Kind selbst und die Eltern lesbar und werden nur über kurzlebige signierte URLs ausgeliefert. EXIF-Daten (v. a. GPS) werden vor dem Upload entfernt.
- **Backups schließen Storage ein.** Supabase-Datenbank-Backups enthalten keine Storage-Dateien. Der nächtliche Backup-Job sichert Datenbank und Fotos gemeinsam in ein zweites Ziel (siehe SPEC 4.1).
- **Row Level Security auf jeder Tabelle.** Kinder sehen nur ihre eigenen Daten, Eltern die ihrer Familie. Jede neue Tabelle bekommt RLS-Policies und einen Test dafür.
- **Explizite Grants.** Das Supabase-Projekt ist so angelegt: Data API an, RLS auf neuen Tabellen automatisch an, automatische API-Grants für neue Tabellen **aus**. Jede Tabelle und View, die das Frontend über die Data API lesen oder schreiben soll, braucht deshalb in ihrer Migration ausdrückliche `GRANT`s an `authenticated` (nie an `anon`, außer begründet in `docs/DECISIONS.md`). Fehlt der Grant, kommt „permission denied“; das ist Absicht, nicht mit pauschalen Grants auf das ganze Schema lösen.
- **Externe Schnittstellen nie raten.** Response-Formate von beste.schule und VP24 erst real abrufen, anonymisiert als Fixture ablegen, dann dagegen entwickeln.
- **Jede Schul-Schnittstelle ist optional.** Fällt sie aus, läuft die App mit manueller Fachwahl weiter.

## Zugang zu Supabase

- Projekt-ID `vtbwmvtkukbbenntnklz`, Region Frankfurt. Zugriff während des Aufbaus über den Supabase-MCP-Server, auf dieses Projekt beschränkt.
- Supabase empfiehlt MCP nur für Projekte ohne echte Nutzerdaten. Deshalb vor dem ersten echten Kinderkonto MCP auf `read_only=true` umstellen oder entfernen. Danach Schemaänderungen nur noch über Migrationen im Repo und einen Deploy-Workflow.

## Konventionen

- UI-Sprache Deutsch, Du-Form, typografische Anführungszeichen („…“) und Apostroph (’) in sichtbaren Texten.
- TypeScript strict. Frontend: Vite + React + vite-plugin-pwa. Backend: Supabase (Postgres, Auth, Edge Functions in Deno, pg_cron).
- Geldbeträge (Altdaten) immer als Integer in Cent; Aura als ganze Zahlen.
- Datumslogik in Zeitzone Europe/Berlin; Kalendertage als `date`, nicht als Timestamp.
- Modellnamen kommen aus Umgebungsvariablen, nie hart im Code.
- Tests: Vitest fürs Frontend, Deno-Tests für Edge Functions, pgTAP oder SQL-Tests für RLS. Serie, Aura-Form und Aura-Gutschriften haben vollständige Unit-Tests (Serien über Wochenenden und Ferien, Wochenziel, Idempotenz).
- Kleine, nachvollziehbare Commits. Migrationen nur über `supabase/migrations`.

## Deployen

- Auf einem eigenen Branch arbeiten, Tests lokal und den GitHub-Testlauf (`supabase-deploy.yml` per `workflow_dispatch` auf dem Branch) laufen lassen.
- **Sind alle Tests grün, direkt nach `main` mergen und deployen, ohne auf ein Okay zu warten.** Ausnahme nur, wenn die jeweilige Anfrage ausdrücklich etwas anderes sagt (z. B. „nicht deployen“). Danach den Deploy (Supabase und GitHub Pages) abwarten und kurz live prüfen.
