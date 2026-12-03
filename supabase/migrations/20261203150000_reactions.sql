-- Reaktionen der Eltern auf abgeschlossene Einheiten (docs/SPEC-belohnungen.md, Abschnitt 4).
-- Jedes Elternteil der Familie darf reagieren (nicht nur verwaltende), eine Reaktion pro Elternteil und
-- Einheit, änderbar. Der Text geht nie an die KI. Kein Löschen.

create table public.reactions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id),
  child_id uuid not null references public.profiles (id),
  parent_id uuid not null references public.profiles (id),
  emoji text not null check (emoji in ('💪', '⭐', '🎉', '👏', '❤️', '🤓')),
  message text null check (message is null or char_length(message) <= 140),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  seen_at timestamptz null,
  unique (session_id, parent_id)
);
create index reactions_child_unseen_idx on public.reactions (child_id) where seen_at is null;
alter table public.reactions enable row level security;

-- child_id kommt immer aus der Einheit; eine geänderte Reaktion sieht das Kind wieder als neu
create function private.reactions_prepare() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select child_id into new.child_id from public.sessions where id = new.session_id;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    if new.emoji is distinct from old.emoji or new.message is distinct from old.message then
      new.seen_at := null;
    end if;
  end if;
  new.message := nullif(btrim(new.message), '');
  return new;
end $$;
revoke all on function private.reactions_prepare() from public, anon, authenticated;
create trigger reactions_prepare before insert or update on public.reactions
  for each row execute function private.reactions_prepare();

create function private.session_completed(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sessions where id = p_session and status = 'completed')
$$;
revoke all on function private.session_completed(uuid) from public, anon;
grant execute on function private.session_completed(uuid) to authenticated, service_role;

create policy reactions_select on public.reactions for select to authenticated
  using (private.can_read_child(child_id));
create policy reactions_insert on public.reactions for insert to authenticated
  with check (
    parent_id = (select auth.uid())
    and private.can_read_session(session_id)
    and (select private.is_parent())
    and private.session_completed(session_id)
  );
create policy reactions_update on public.reactions for update to authenticated
  using (parent_id = (select auth.uid()))
  with check (parent_id = (select auth.uid()));
grant select on public.reactions to authenticated;
grant insert (session_id, child_id, parent_id, emoji, message) on public.reactions to authenticated;
grant update (emoji, message) on public.reactions to authenticated;
grant select, update on public.reactions to service_role;

-- Kind: Reaktionen mit Namen des Elternteils (Kinder dürfen Elternprofile sonst nicht lesen)
create function public.my_reactions(p_session uuid default null)
returns table (id uuid, session_id uuid, subject text, emoji text, message text, parent_name text, updated_at timestamptz, seen_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.session_id, s.subject, r.emoji, r.message, p.display_name, r.updated_at, r.seen_at
    from public.reactions r
    join public.sessions s on s.id = r.session_id
    join public.profiles p on p.id = r.parent_id
   where r.child_id = (select auth.uid())
     and (p_session is null or r.session_id = p_session)
   order by r.updated_at desc
$$;

-- Kind: angesehene Reaktionen als gesehen markieren (nur eigene)
create function public.mark_reactions_seen(p_ids uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  update public.reactions set seen_at = now()
   where id = any (p_ids) and child_id = (select auth.uid()) and seen_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.my_reactions(uuid) from public, anon;
revoke all on function public.mark_reactions_seen(uuid[]) from public, anon;
grant execute on function public.my_reactions(uuid) to authenticated;
grant execute on function public.mark_reactions_seen(uuid[]) to authenticated;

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
    'ledger', 'wishes', 'wish_redemptions', 'star_ledger', 'ai_calls', 'backup_runs'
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
