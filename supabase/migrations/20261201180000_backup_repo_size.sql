-- Größe des Sicherungs-Repos (Bytes, laut GitHub) je Lauf. Anzeige im Elternbereich, Warnung ab 1 GB.
-- Lesen über den bestehenden Tabellen-Grant select an authenticated und die Policy backup_runs_select.
alter table public.backup_runs
  add column repo_bytes bigint null check (repo_bytes is null or repo_bytes >= 0);
