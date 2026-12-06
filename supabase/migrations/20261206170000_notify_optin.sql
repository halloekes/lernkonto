-- Jedes Elternkonto entscheidet selbst, ob es die E-Mails zu einem Kind bekommt (docs/DECISIONS.md 98).
-- Empfänger einer Benachrichtigung = Login-Adressen der Eltern mit „an“ plus die weiteren Adressen aus
-- notify_recipients (für Personen ohne eigenes Elternkonto). Standard: aus.

create table public.notify_optin (
  parent_id uuid not null references public.profiles (id),
  child_id uuid not null references public.profiles (id),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (parent_id, child_id)
);
create trigger notify_optin_touch before update on public.notify_optin
  for each row execute function private.touch_updated_at();
alter table public.notify_optin enable row level security;
-- nur die eigene Einstellung, nur für Kinder der eigenen Familie
create policy notify_optin_select on public.notify_optin for select to authenticated
  using (parent_id = (select auth.uid()) and private.is_parent_of(child_id));
create policy notify_optin_insert on public.notify_optin for insert to authenticated
  with check (parent_id = (select auth.uid()) and private.is_parent_of(child_id));
create policy notify_optin_update on public.notify_optin for update to authenticated
  using (parent_id = (select auth.uid()) and private.is_parent_of(child_id))
  with check (parent_id = (select auth.uid()) and private.is_parent_of(child_id));
grant select on public.notify_optin to authenticated;
grant insert (parent_id, child_id, enabled) on public.notify_optin to authenticated;
grant update (enabled) on public.notify_optin to authenticated;
grant select, insert, update on public.notify_optin to service_role;

-- Sicherung: notify_optin gehört dazu
create or replace function public.backup_dump() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := jsonb_build_object('exported_at', now(), 'format', 2);
  counts jsonb := '{}'::jsonb;
  t text;
  tables text[] := array[
    'families', 'profiles', 'child_managers', 'child_settings', 'family_settings', 'school_holidays', 'school_links', 'lessons',
    'school_events', 'school_free_days', 'sessions', 'session_messages', 'session_photos', 'session_tasks', 'reactions',
    'ledger', 'wishes', 'wish_redemptions', 'star_ledger', 'blitz_runs', 'task_help', 'notify_recipients', 'notify_optin', 'notification_log', 'ai_calls', 'backup_runs'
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
