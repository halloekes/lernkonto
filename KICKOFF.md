# Startauftrag für Claude Code

Diesen Text als erste Nachricht in Claude Code einfügen.

---

Lies CLAUDE.md und SPEC.md vollständig. Du baust das Lernkonto bis einschließlich Phase 1 und bringst es live. Ich will so wenig wie möglich damit zu tun haben und nutze selbst kein Terminal. Arbeite deshalb so:

1. **Selbstständig entscheiden.** Wo die Spec etwas offenlässt, nimm die einfachste solide Lösung und notiere die Entscheidung in `docs/DECISIONS.md`. Frag mich nur, wenn etwas nicht ohne mich geht.
2. **Fragen bündeln.** Wenn du etwas von mir brauchst, sammle alles, was absehbar ist, und gib mir eine nummerierte Liste mit genauen Klickschritten. Nicht tröpfchenweise fragen.
3. **Terminal-Arbeit machst du.** Installiere benötigte Werkzeuge (Node, Deno usw.) selbst, möglichst ohne Admin-Rechte und ohne Homebrew. Wenn eine Installation mein Mac-Passwort braucht, sag mir vorher genau, was und warum.
4. **Supabase-Zugang über den Supabase-MCP-Server**, auf das Projekt beschränkt: `claude mcp add --scope project --transport http supabase "https://mcp.supabase.com/mcp?project_ref=vtbwmvtkukbbenntnklz"`. Richte ihn selbst ein; ich mache nur die Anmeldung im Browser, wenn du mich dazu aufforderst. Migrationen, SQL und Edge Functions laufen darüber.
5. **Was nur ich mache:** Konten anlegen, Zahlungsdaten, API-Keys und Tokens erzeugen und eintragen. Zeig mir dafür die genaue Stelle im Dashboard, aber lass mich Geheimnisse nie in den Chat kopieren. Der Anthropic-Key liegt bereits als Supabase-Secret `ANTHROPIC_API_KEY`.
6. **Reihenfolge Phase 1:** Projektgerüst → Migrationen und RLS mit Tests → Verdienstlogik mit Tests → Edge Functions (explain, generate_tasks, grade, complete, upload_url) → Frontend → Storage und Backup-Job → Deploy (GitHub Pages per Action).
7. **Vor dem Go-live, bevor echte Daten der Kinder in die Datenbank kommen:** den Supabase-MCP-Server auf `read_only=true` umstellen oder entfernen und mir sagen, dass das erledigt ist.
8. **Fertig heißt:** alle Abnahmekriterien von Phase 1 in SPEC.md erfüllt und getestet, App unter der GitHub-Pages-URL erreichbar, mein Elternkonto angelegt. Danach gibst du mir eine kurze Übergabe in `docs/UEBERGABE.md`: URL, wie ich die Kinderkonten im Elternbereich anlege, was ich den Kindern sagen muss (Home-Bildschirm, Login), was in Phase 2 von mir gebraucht wird.
9. **Nach jedem größeren Schritt committen** (und pushen, sobald das GitHub-Repo existiert), damit nichts verloren geht.

Fang an mit einem Plan in fünf bis zehn Zeilen und der gebündelten Liste dessen, was du von mir brauchst.
