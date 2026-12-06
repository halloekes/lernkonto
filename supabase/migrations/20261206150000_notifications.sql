-- E-Mail-Benachrichtigung der Eltern (docs/DECISIONS.md 94 ff.): sofort, wenn ein Kind nach drei Erklärungen
-- an die Eltern weitergegeben wird oder die KI Anzeichen von Belastung bemerkt.
-- Empfänger pro Kind tragen Eltern in der App ein (nie im Repo). Versand nur über die Edge Function (Brevo-API).

create function private.valid_email_list(p text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(array_length(p, 1), 0) <= 5
     and not exists (select 1 from unnest(p) e where e !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$' or char_length(e) > 254)
$$;
revoke all on function private.valid_email_list(text[]) from public, anon;
grant execute on function private.valid_email_list(text[]) to authenticated, service_role;

-- Empfänger pro Kind: lesen alle Eltern der Familie, ändern nur, wer das Kind verwaltet. Das Kind liest nichts.
create table public.notify_recipients (
  child_id uuid primary key references public.profiles (id),
  emails text[] not null default '{}' check (private.valid_email_list(emails)),
  updated_by uuid null references public.profiles (id) default auth.uid(),
  updated_at timestamptz not null default now()
);
create trigger notify_recipients_touch before update on public.notify_recipients
  for each row execute function private.touch_updated_at();
alter table public.notify_recipients enable row level security;
create policy notify_recipients_select on public.notify_recipients for select to authenticated
  using (private.is_parent_of(child_id));
create policy notify_recipients_insert on public.notify_recipients for insert to authenticated
  with check (private.manages_child(child_id));
create policy notify_recipients_update on public.notify_recipients for update to authenticated
  using (private.manages_child(child_id))
  with check (private.manages_child(child_id));
grant select on public.notify_recipients to authenticated;
grant insert (child_id, emails) on public.notify_recipients to authenticated;
grant update (emails) on public.notify_recipients to authenticated;
grant select, insert, update on public.notify_recipients to service_role;

-- Protokoll jeder Benachrichtigung (ohne Adressen): verhindert Doppelversand, zeigt Fehler. Nichts wird gelöscht.
create table public.notification_log (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  session_id uuid null references public.sessions (id),
  kind text not null check (kind in ('parents', 'sorge')),
  dedupe_key text not null unique,
  topic text not null default '',
  recipients int not null default 0,
  ok boolean null,
  error text null check (error is null or char_length(error) <= 300),
  created_at timestamptz not null default now(),
  sent_at timestamptz null
);
create index notification_log_child_idx on public.notification_log (child_id, created_at);
alter table public.notification_log enable row level security;
create policy notification_log_select on public.notification_log for select to authenticated
  using (private.is_parent_of(child_id));
grant select on public.notification_log to authenticated;
grant select, insert, update on public.notification_log to service_role;

-- Sicherung: neue Tabellen gehören dazu
create or replace function public.backup_dump() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := jsonb_build_object('exported_at', now(), 'format', 2);
  counts jsonb := '{}'::jsonb;
  t text;
  tables text[] := array[
    'families', 'profiles', 'child_managers', 'child_settings', 'family_settings', 'school_holidays', 'school_links', 'lessons',
    'school_events', 'school_free_days', 'sessions', 'session_messages', 'session_photos', 'session_tasks', 'reactions',
    'ledger', 'wishes', 'wish_redemptions', 'star_ledger', 'blitz_runs', 'task_help', 'notify_recipients', 'notification_log', 'ai_calls', 'backup_runs'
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
