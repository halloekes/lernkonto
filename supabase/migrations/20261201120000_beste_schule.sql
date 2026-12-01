-- Phase 2: beste.schule (SPEC 6.1)
--  * Tokens verschlüsselt in Supabase Vault; school_links verweist nur auf die Secret-ID.
--    Lesen/Schreiben der Tokens nur über SECURITY-DEFINER-Funktionen, ausführbar nur von service_role.
--  * Schulfreie Tage pro Kind aus beste.schule (zusätzlich zu school_holidays je Bundesland).
--  * Klassenarbeiten/Hausaufgaben, die beim Abgleich nicht mehr auftauchen, werden inaktiv (nie gelöscht).
--  * Abgleich werktags 06:00 und 14:30 Uhr (Europe/Berlin) per pg_cron + pg_net.

create extension if not exists supabase_vault with schema vault;
create extension if not exists pg_net;

-- ---------------------------------------------------------------------------
-- Tabellen
-- ---------------------------------------------------------------------------
create unique index if not exists school_links_child_provider_key on public.school_links (child_id, provider);

alter table public.school_events add column active boolean not null default true;
alter table public.school_events add column seen_at timestamptz null;
alter table public.school_events add column subject_short text null;
create index if not exists school_events_child_date_idx on public.school_events (child_id, date);
create index if not exists lessons_child_date_idx on public.lessons (child_id, date);

create table public.school_free_days (
  child_id uuid not null references public.profiles (id),
  date date not null,
  source text not null,
  created_at timestamptz not null default now(),
  primary key (child_id, date, source)
);
alter table public.school_free_days enable row level security;
create policy school_free_days_select on public.school_free_days for select to authenticated
  using (private.can_read_child(child_id));
grant select on public.school_free_days to authenticated;
grant select, insert, update on public.school_free_days to service_role;

-- ---------------------------------------------------------------------------
-- Tokens im Vault (nur service_role)
-- ---------------------------------------------------------------------------
create function public.school_secret_store(p_token text) returns uuid
language sql security definer set search_path = '' as $$
  select vault.create_secret(p_token, 'beste_schule_' || gen_random_uuid()::text, 'beste.schule Personal Access Token')
$$;
revoke all on function public.school_secret_store(text) from public, anon, authenticated;
grant execute on function public.school_secret_store(text) to service_role;

create function public.school_secret_read(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where id = p_id
$$;
revoke all on function public.school_secret_read(uuid) from public, anon, authenticated;
grant execute on function public.school_secret_read(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Zeitgesteuerter Abgleich: Cron ruft die Edge Function mit einem eigenen Token (im Vault) auf.
-- ---------------------------------------------------------------------------
select vault.create_secret(gen_random_uuid()::text || gen_random_uuid()::text, 'school_sync_cron_token',
                           'Token, mit dem pg_cron den Schul-Abgleich auslöst');

create function public.check_school_cron_token(p_token text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'school_sync_cron_token' and decrypted_secret = p_token)
$$;
revoke all on function public.check_school_cron_token(text) from public, anon, authenticated;
grant execute on function public.check_school_cron_token(text) to service_role;

create function private.trigger_school_sync() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_token text;
  v_hour int := extract(hour from (now() at time zone 'Europe/Berlin'));
begin
  -- Cron läuft in UTC zweimal (Sommer-/Winterzeit); nur der Lauf um 6 bzw. 14 Uhr Berliner Zeit zählt.
  if v_hour not in (6, 14) then return; end if;
  select decrypted_secret into v_token from vault.decrypted_secrets where name = 'school_sync_cron_token';
  if v_token is null then return; end if;
  perform net.http_post(
    url := 'https://vtbwmvtkukbbenntnklz.supabase.co/functions/v1/api/sync_school',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-token', v_token),
    body := '{"action":"cron"}'::jsonb,
    timeout_milliseconds := 60000
  );
end $$;
revoke all on function private.trigger_school_sync() from public, anon, authenticated;

select cron.schedule('school-sync-morning', '0 4,5 * * 1-5', 'select private.trigger_school_sync()');
select cron.schedule('school-sync-afternoon', '30 12,13 * * 1-5', 'select private.trigger_school_sync()');

-- ---------------------------------------------------------------------------
-- Backup: neue Tabelle mit sichern (Tokens im Vault bewusst nicht – nach einer Wiederherstellung neu eintragen)
-- ---------------------------------------------------------------------------
create or replace function public.backup_dump() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := jsonb_build_object('exported_at', now(), 'format', 2);
  counts jsonb := '{}'::jsonb;
  t text;
  tables text[] := array[
    'families', 'profiles', 'family_settings', 'school_holidays', 'school_links', 'lessons',
    'school_events', 'school_free_days', 'sessions', 'session_messages', 'session_photos', 'session_tasks',
    'ledger', 'ai_calls', 'backup_runs'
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

-- Stunden, die beim Abgleich nicht mehr auftauchen (Planänderung), werden inaktiv statt gelöscht.
alter table public.lessons add column active boolean not null default true;
