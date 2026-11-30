-- Ersteinrichtung per Einmal-Code und Backup-Export (nur service_role).

create table private.backup_tokens (
  token_sha256 text primary key,
  created_at timestamptz not null default now(),
  active boolean not null default true
);
alter table private.backup_tokens enable row level security;

-- Einmal-Code einlösen: true genau einmal pro Code.
create function public.claim_setup_code(p_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_found text;
begin
  update private.setup_codes
     set used_at = now()
   where code_sha256 = p_hash and used_at is null
  returning code_sha256 into v_found;
  return v_found is not null;
end $$;
revoke all on function public.claim_setup_code(text) from public, anon, authenticated;
grant execute on function public.claim_setup_code(text) to service_role;

create function public.check_backup_token(p_hash text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.backup_tokens where token_sha256 = p_hash and active)
$$;
revoke all on function public.check_backup_token(text) from public, anon, authenticated;
grant execute on function public.check_backup_token(text) to service_role;

-- Vollständiger logischer Export aller Nutzerdaten. Schema = Migrationen im Repo; hier nur Daten.
create function public.backup_dump() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := jsonb_build_object('exported_at', now(), 'format', 1);
  counts jsonb := '{}'::jsonb;
  t text;
  tables text[] := array[
    'families', 'profiles', 'family_settings', 'school_holidays', 'school_links', 'lessons',
    'school_events', 'sessions', 'session_messages', 'session_photos', 'session_tasks',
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

  -- Anmeldedaten (inkl. Passwort-Hash), damit eine Wiederherstellung die Logins erhält
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', u.id, 'email', u.email, 'encrypted_password', u.encrypted_password,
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
