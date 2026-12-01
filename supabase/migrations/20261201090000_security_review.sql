-- Sicherheitsreview 2026-12-01
-- 1. Kinder schreiben nicht mehr direkt in den Storage. Uploads laufen nur über signierte
--    Upload-URLs, die die Edge Function `upload_url` (service_role) ausstellt.
-- 2. Der Backup-Export enthält keine Passwort-Hashes mehr. Nach einer Wiederherstellung
--    setzen die Eltern die Passwörter neu (docs/UEBERGABE.md, docs/WIEDERHERSTELLUNG.md).

drop policy if exists photos_insert_child on storage.objects;

create or replace function public.backup_dump() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := jsonb_build_object('exported_at', now(), 'format', 2);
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
