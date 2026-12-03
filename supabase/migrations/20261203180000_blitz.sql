-- Blitzrunde (docs/SPEC-belohnungen.md, Abschnitt 5): 60 Sekunden, 5 Multiple-Choice-Fragen aus eigenen
-- früheren Aufgaben (bevorzugt mit Fehler im ersten Versuch). Hier geht es ums Wiederholen eigener Fehler;
-- deshalb gibt es kleine Bonussterne pro richtiger Antwort (höchstens einmal pro Tag, nur mit Sternen an).

create table public.blitz_runs (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  date date not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz null,
  correct int null check (correct is null or correct >= 0),
  total int not null check (total between 1 and 10),
  task_ids uuid[] not null,
  -- Fragen mit Antwortmöglichkeiten und Index der richtigen; der Server zählt die richtigen Antworten selbst
  questions jsonb not null,
  answers jsonb null
);
create index blitz_runs_child_idx on public.blitz_runs (child_id, date);
alter table public.blitz_runs enable row level security;
create policy blitz_runs_select on public.blitz_runs for select to authenticated
  using (private.can_read_child(child_id));
grant select (id, child_id, date, started_at, finished_at, correct, total) on public.blitz_runs to authenticated;
grant select, insert, update on public.blitz_runs to service_role;

-- Bonussterne der Blitzrunde: einmal pro Tag (eindeutiger Index aus Schritt 2 deckt 'blitz' ab)
create function public.book_blitz_stars(p_child uuid, p_date date, p_stars int) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  if p_stars <= 0 then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('stars:' || p_child::text, 0));
  insert into public.star_ledger (child_id, date, stars, kind) values (p_child, p_date, p_stars, 'blitz')
  on conflict do nothing;
  get diagnostics n = row_count;
  return case when n > 0 then p_stars else 0 end;
end $$;
revoke all on function public.book_blitz_stars(uuid, date, int) from public, anon, authenticated;
grant execute on function public.book_blitz_stars(uuid, date, int) to service_role;

-- ---------------------------------------------------------------------------
-- Sicherung
-- ---------------------------------------------------------------------------
create or replace function public.backup_dump() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := jsonb_build_object('exported_at', now(), 'format', 2);
  counts jsonb := '{}'::jsonb;
  t text;
  tables text[] := array[
    'families', 'profiles', 'child_managers', 'child_settings', 'family_settings', 'school_holidays', 'school_links', 'lessons',
    'school_events', 'school_free_days', 'sessions', 'session_messages', 'session_photos', 'session_tasks', 'reactions',
    'ledger', 'wishes', 'wish_redemptions', 'star_ledger', 'blitz_runs', 'ai_calls', 'backup_runs'
  ];
  rows jsonb;
begin
  for t in select unnest(tables) loop
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), ''[]''::jsonb) from public.%I x', t)
      into rows;
    result := result || jsonb_build_object(t, rows);
    counts := counts || jsonb_build_object(t, jsonb_array_length(rows));
  end loop;

  -- Anmeldedaten ohne Passwort-Hash: nach einer Wiederherstellung werden Passwörter neu gesetzt
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', u.id, 'email', u.email,
           'email_confirmed_at', u.email_confirmed_at, 'created_at', u.created_at,
           'raw_app_meta_data', u.raw_app_meta_data, 'raw_user_meta_data', u.raw_user_meta_data)
           order by u.created_at), '[]'::jsonb)
    into rows
    from auth.users u;
  result := result || jsonb_build_object('auth_users', rows);
  counts := counts || jsonb_build_object('auth_users', jsonb_array_length(rows));

  -- Liste aller Foto-Objekte (die Dateien selbst holt der Job über signierte URLs)
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', o.name, 'size', (o.metadata ->> 'size')::bigint, 'created_at', o.created_at)
           order by o.name), '[]'::jsonb)
    into rows
    from storage.objects o
   where o.bucket_id = 'photos';
  result := result || jsonb_build_object('storage_objects', rows);
  counts := counts || jsonb_build_object('storage_objects', jsonb_array_length(rows));

  return result || jsonb_build_object('counts', counts);
end $$;
revoke all on function public.backup_dump() from public, anon, authenticated;
grant execute on function public.backup_dump() to service_role;
