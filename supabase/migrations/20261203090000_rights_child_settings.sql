-- Rechte pro Kind und Optionen pro Kind (docs/SPEC-belohnungen.md, Abschnitte 1 und 2).
-- Alle Elternkonten sehen weiterhin alle Kinder der Familie, verwalten aber nur die ihnen zugeordneten.
-- Kein Löschen (CLAUDE.md): eine Zuordnung wird über active=false entzogen.

-- ---------------------------------------------------------------------------
-- Owner: genau ein Elternteil pro Familie (das zuerst angelegte Konto)
-- ---------------------------------------------------------------------------
alter table public.profiles add column is_owner boolean not null default false;
alter table public.profiles add constraint profiles_owner_is_parent check (not is_owner or role = 'parent');
update public.profiles set is_owner = true
 where id in (select distinct on (family_id) id from public.profiles where role = 'parent' order by family_id, created_at, id);
create unique index profiles_one_owner_per_family on public.profiles (family_id) where is_owner;

-- ---------------------------------------------------------------------------
-- Wer verwaltet welches Kind
-- ---------------------------------------------------------------------------
create table public.child_managers (
  child_id uuid not null references public.profiles (id),
  parent_id uuid not null references public.profiles (id),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (child_id, parent_id)
);
create index child_managers_parent_idx on public.child_managers (parent_id);
alter table public.child_managers enable row level security;
create trigger child_managers_touch before update on public.child_managers
  for each row execute function private.touch_updated_at();

-- Ausgangszustand: alle bestehenden Elternkonten verwalten alle Kinder ihrer Familie
insert into public.child_managers (child_id, parent_id)
select c.id, p.id
  from public.profiles c
  join public.profiles p on p.family_id = c.family_id and p.role = 'parent'
 where c.role = 'child';

create function private.manages_child(p_child uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.child_managers m
      join public.profiles c on c.id = m.child_id and c.role = 'child'
      join public.profiles me on me.id = m.parent_id and me.family_id = c.family_id and me.role = 'parent' and me.active
     where m.child_id = p_child and m.parent_id = (select auth.uid()) and m.active
  )
$$;

create function private.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
     where id = (select auth.uid()) and role = 'parent' and active and is_owner
  )
$$;

revoke all on function private.manages_child(uuid) from public, anon;
revoke all on function private.is_owner() from public, anon;
grant execute on function private.manages_child(uuid) to authenticated, service_role;
grant execute on function private.is_owner() to authenticated, service_role;

-- Lesen: alle Eltern der Familie. Schreiben nur über die Edge Function (Owner wird dort geprüft).
create policy child_managers_select on public.child_managers for select to authenticated
  using (private.is_parent_of(child_id));
grant select on public.child_managers to authenticated;

-- ---------------------------------------------------------------------------
-- Optionen pro Kind (Standard: alles aus)
-- ---------------------------------------------------------------------------
create table public.child_settings (
  child_id uuid primary key references public.profiles (id),
  money_enabled boolean not null default false,
  stars_enabled boolean not null default false,
  updated_by uuid null references public.profiles (id),
  updated_at timestamptz not null default now()
);
alter table public.child_settings enable row level security;
insert into public.child_settings (child_id) select id from public.profiles where role = 'child';

create function private.child_settings_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  return new;
end $$;
revoke all on function private.child_settings_stamp() from public, anon, authenticated;
create trigger child_settings_stamp before update on public.child_settings
  for each row execute function private.child_settings_stamp();

create policy child_settings_select on public.child_settings for select to authenticated
  using (private.can_read_child(child_id));
create policy child_settings_update on public.child_settings for update to authenticated
  using (private.manages_child(child_id))
  with check (private.manages_child(child_id));
grant select on public.child_settings to authenticated;
grant update (money_enabled, stars_enabled) on public.child_settings to authenticated;

-- Neues Kind: Optionen (alles aus) und Verwaltung durch alle Elternkonten der Familie.
-- Neues Elternkonto: verwaltet zunächst kein Kind, der Owner ordnet zu.
create function private.on_profile_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'child' then
    insert into public.child_settings (child_id) values (new.id) on conflict do nothing;
    insert into public.child_managers (child_id, parent_id)
    select new.id, p.id from public.profiles p where p.family_id = new.family_id and p.role = 'parent' and p.active
    on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function private.on_profile_created() from public, anon, authenticated;
create trigger profiles_created after insert on public.profiles
  for each row execute function private.on_profile_created();

-- ---------------------------------------------------------------------------
-- Bisherige Verwaltungsaktionen prüfen jetzt „verwaltet dieses Kind“
-- ---------------------------------------------------------------------------
drop policy profiles_update_children on public.profiles;
create policy profiles_update_children on public.profiles for update to authenticated
  using (role = 'child' and private.manages_child(id))
  with check (role = 'child' and private.manages_child(id));

-- familienweite Einstellungen (Beträge usw.) nur der Owner
drop policy family_settings_update on public.family_settings;
create policy family_settings_update on public.family_settings for update to authenticated
  using ((select private.is_owner()) and family_id = (select private.my_family_id()))
  with check ((select private.is_owner()) and family_id = (select private.my_family_id()));

drop policy ledger_insert_parent on public.ledger;
create policy ledger_insert_parent on public.ledger for insert to authenticated
  with check (
    private.manages_child(child_id)
    and kind in ('payout', 'correction')
    and created_by = (select auth.uid())
    and session_id is null
  );

create or replace function public.pay_out(p_child uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_balance int;
begin
  if not private.manages_child(p_child) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_child::text, 0));
  select coalesce(sum(cents), 0) into v_balance from public.ledger where child_id = p_child;
  if v_balance <= 0 then
    return 0;
  end if;
  insert into public.ledger (child_id, date, cents, kind, created_by, note)
  values (p_child, (now() at time zone 'Europe/Berlin')::date, -v_balance, 'payout', auth.uid(), 'Auszahlung');
  return v_balance;
end $$;

-- Lerntage ohne Ledger (Serie bei ausgeschaltetem Taschengeld) schnell laden
create index if not exists sessions_child_status_date_idx on public.sessions (child_id, status, date);

-- ---------------------------------------------------------------------------
-- Edge Functions (service_role) brauchen ausdrückliche Grants (automatische Grants sind aus)
-- ---------------------------------------------------------------------------
grant select, insert, update on public.child_managers to service_role;
grant select, insert, update on public.child_settings to service_role;

-- ---------------------------------------------------------------------------
-- Sicherung: neue Tabellen gehören in den nächtlichen Dump (Reihenfolge wie beim Wiederherstellen)
-- ---------------------------------------------------------------------------
create or replace function public.backup_dump() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := jsonb_build_object('exported_at', now(), 'format', 2);
  counts jsonb := '{}'::jsonb;
  t text;
  tables text[] := array[
    'families', 'profiles', 'child_managers', 'child_settings', 'family_settings', 'school_holidays', 'school_links', 'lessons',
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
