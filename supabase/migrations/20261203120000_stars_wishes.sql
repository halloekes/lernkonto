-- Sterne und Wunschliste (docs/SPEC-belohnungen.md, Abschnitt 3).
-- Belohnt wird Dranbleiben, nie Richtigkeit. Alle Buchungen serverseitig, transaktional, idempotent.
-- Kein Löschen: Wünsche werden inaktiv, Einlösungen bekommen einen Status, Sterne eine Gegenbuchung.

-- ---------------------------------------------------------------------------
-- Familienweite Sternwerte (ändert nur das Hauptkonto, Policy aus Schritt 1)
-- ---------------------------------------------------------------------------
alter table public.family_settings
  add column stars_per_unit int not null default 10 check (stars_per_unit between 0 and 1000),
  add column stars_exam_bonus int not null default 5 check (stars_exam_bonus between 0 and 1000),
  add column stars_week_goal int not null default 20 check (stars_week_goal between 0 and 1000),
  add column stars_blitz_per_correct int not null default 2 check (stars_blitz_per_correct between 0 and 100),
  add column week_goal_days int not null default 5 check (week_goal_days between 1 and 7);
grant update (stars_per_unit, stars_exam_bonus, stars_week_goal, stars_blitz_per_correct, week_goal_days)
  on public.family_settings to authenticated;

-- ---------------------------------------------------------------------------
-- Wünsche
-- ---------------------------------------------------------------------------
create table public.wishes (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  title text not null check (char_length(btrim(title)) between 1 and 60),
  emoji text null check (emoji is null or char_length(emoji) between 1 and 16),
  stars int not null check (stars between 1 and 10000),
  active boolean not null default true,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index wishes_child_idx on public.wishes (child_id, active);
alter table public.wishes enable row level security;
create trigger wishes_touch before update on public.wishes
  for each row execute function private.touch_updated_at();

-- Kind sieht seine Wünsche nur, wenn Sterne für es an sind
create function private.stars_on(p_child uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select stars_enabled from public.child_settings where child_id = p_child), false)
$$;
revoke all on function private.stars_on(uuid) from public, anon;
grant execute on function private.stars_on(uuid) to authenticated, service_role;

create policy wishes_select on public.wishes for select to authenticated
  using (private.is_parent_of(child_id) or (child_id = (select auth.uid()) and private.stars_on(child_id)));
create policy wishes_insert on public.wishes for insert to authenticated
  with check (private.manages_child(child_id) and created_by = (select auth.uid()));
create policy wishes_update on public.wishes for update to authenticated
  using (private.manages_child(child_id))
  with check (private.manages_child(child_id));
grant select on public.wishes to authenticated;
grant insert (child_id, title, emoji, stars, created_by) on public.wishes to authenticated;
grant update (title, emoji, stars, active) on public.wishes to authenticated;
grant select, insert, update on public.wishes to service_role;

-- ---------------------------------------------------------------------------
-- Einlösungen
-- ---------------------------------------------------------------------------
create table public.wish_redemptions (
  id uuid primary key default gen_random_uuid(),
  wish_id uuid not null references public.wishes (id),
  child_id uuid not null references public.profiles (id),
  stars int not null check (stars > 0),
  status text not null default 'requested' check (status in ('requested', 'approved', 'declined', 'cancelled')),
  requested_at timestamptz not null default now(),
  decided_by uuid null references public.profiles (id),
  decided_at timestamptz null,
  note text null check (note is null or char_length(note) <= 140)
);
create index wish_redemptions_child_idx on public.wish_redemptions (child_id, status);
-- höchstens eine offene Einlösung pro Wunsch
create unique index wish_redemptions_one_open on public.wish_redemptions (wish_id) where status = 'requested';
alter table public.wish_redemptions enable row level security;
create policy wish_redemptions_select on public.wish_redemptions for select to authenticated
  using (private.is_parent_of(child_id) or (child_id = (select auth.uid()) and private.stars_on(child_id)));
grant select on public.wish_redemptions to authenticated;
grant select, insert, update on public.wish_redemptions to service_role;

-- ---------------------------------------------------------------------------
-- Sterne-Buchungen
-- ---------------------------------------------------------------------------
create table public.star_ledger (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  date date not null,
  stars int not null,
  kind text not null check (kind in ('unit', 'exam_bonus', 'week_goal', 'blitz', 'redeem', 'redeem_cancel', 'correction')),
  session_id uuid null references public.sessions (id),
  wish_id uuid null references public.wishes (id),
  redemption_id uuid null references public.wish_redemptions (id),
  created_by uuid null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index star_ledger_child_idx on public.star_ledger (child_id, date);
-- einmal pro Tag (week_goal: date = Montag der Woche, also einmal pro Woche; blitz: einmal pro Tag)
create unique index star_ledger_once_per_day on public.star_ledger (child_id, date, kind)
  where kind in ('unit', 'exam_bonus', 'week_goal', 'blitz');
-- jede Einlösung genau einmal reserviert und höchstens einmal zurückgebucht
create unique index star_ledger_once_per_redemption on public.star_ledger (redemption_id, kind)
  where kind in ('redeem', 'redeem_cancel');
alter table public.star_ledger enable row level security;
create policy star_ledger_select on public.star_ledger for select to authenticated
  using (private.is_parent_of(child_id) or (child_id = (select auth.uid()) and private.stars_on(child_id)));
grant select on public.star_ledger to authenticated;
grant select, insert on public.star_ledger to service_role;

create view public.star_balances with (security_invoker = true) as
  select child_id, coalesce(sum(stars), 0)::int as stars
    from public.star_ledger group by child_id;
grant select on public.star_balances to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Einlösen, entscheiden, zurückziehen: nur über diese Funktionen (Sperre pro Kind, Prüfung, Buchung)
-- ---------------------------------------------------------------------------
create function public.redeem_wish(p_wish uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_wish public.wishes;
  v_balance int;
  v_id uuid;
begin
  select * into v_wish from public.wishes where id = p_wish;
  if v_wish.id is null or v_wish.child_id <> (select auth.uid()) or not v_wish.active then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not private.stars_on(v_wish.child_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('stars:' || v_wish.child_id::text, 0));
  if exists (select 1 from public.wish_redemptions where wish_id = p_wish and status = 'requested') then
    raise exception 'already requested' using errcode = 'P0002';
  end if;
  select coalesce(sum(stars), 0) into v_balance from public.star_ledger where child_id = v_wish.child_id;
  if v_balance < v_wish.stars then
    raise exception 'not enough stars' using errcode = 'P0001';
  end if;
  insert into public.wish_redemptions (wish_id, child_id, stars) values (p_wish, v_wish.child_id, v_wish.stars)
  returning id into v_id;
  insert into public.star_ledger (child_id, date, stars, kind, wish_id, redemption_id, created_by)
  values (v_wish.child_id, (now() at time zone 'Europe/Berlin')::date, -v_wish.stars, 'redeem', p_wish, v_id, v_wish.child_id);
  return v_id;
end $$;

-- Eltern, die das Kind verwalten: bestätigen (Sterne bleiben verbraucht) oder ablehnen (Gegenbuchung).
create function public.decide_redemption(p_redemption uuid, p_approve boolean, p_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.wish_redemptions;
begin
  select * into v from public.wish_redemptions where id = p_redemption;
  if v.id is null or not private.manages_child(v.child_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_note is not null and char_length(p_note) > 140 then
    raise exception 'note too long' using errcode = '22001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('stars:' || v.child_id::text, 0));
  select * into v from public.wish_redemptions where id = p_redemption for update;
  if v.status <> 'requested' then
    return v.status; -- schon entschieden oder zurückgezogen: nichts tun (idempotent)
  end if;
  update public.wish_redemptions
     set status = case when p_approve then 'approved' else 'declined' end,
         decided_by = (select auth.uid()), decided_at = now(), note = nullif(btrim(p_note), '')
   where id = p_redemption;
  if not p_approve then
    insert into public.star_ledger (child_id, date, stars, kind, wish_id, redemption_id, created_by)
    values (v.child_id, (now() at time zone 'Europe/Berlin')::date, v.stars, 'redeem_cancel', v.wish_id, v.id, (select auth.uid()))
    on conflict do nothing;
  end if;
  return case when p_approve then 'approved' else 'declined' end;
end $$;

-- Kind zieht eine offene Einlösung selbst zurück (Gegenbuchung).
create function public.cancel_redemption(p_redemption uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.wish_redemptions;
begin
  select * into v from public.wish_redemptions where id = p_redemption;
  if v.id is null or v.child_id <> (select auth.uid()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('stars:' || v.child_id::text, 0));
  select * into v from public.wish_redemptions where id = p_redemption for update;
  if v.status <> 'requested' then
    return v.status;
  end if;
  update public.wish_redemptions set status = 'cancelled', decided_at = now() where id = p_redemption;
  insert into public.star_ledger (child_id, date, stars, kind, wish_id, redemption_id, created_by)
  values (v.child_id, (now() at time zone 'Europe/Berlin')::date, v.stars, 'redeem_cancel', v.wish_id, v.id, v.child_id)
  on conflict do nothing;
  return 'cancelled';
end $$;

revoke all on function public.redeem_wish(uuid) from public, anon;
revoke all on function public.decide_redemption(uuid, boolean, text) from public, anon;
revoke all on function public.cancel_redemption(uuid) from public, anon;
grant execute on function public.redeem_wish(uuid) to authenticated;
grant execute on function public.decide_redemption(uuid, boolean, text) to authenticated;
grant execute on function public.cancel_redemption(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Sicherung: neue Tabellen in den Dump (Reihenfolge nach Fremdschlüsseln)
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

-- ---------------------------------------------------------------------------
-- Sterne für eine abgeschlossene Einheit buchen (nur Edge Function). Jede Art höchstens einmal pro Tag,
-- das Wochenziel einmal pro Woche (Datum = Montag). Gibt zurück, was wirklich neu gebucht wurde.
-- ---------------------------------------------------------------------------
create function public.book_stars(p_child uuid, p_session uuid, p_date date, p_week_start date,
                                  p_unit int, p_exam int, p_week int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := '{}'::jsonb;
  n int;
begin
  perform pg_advisory_xact_lock(hashtextextended('stars:' || p_child::text, 0));
  if p_unit > 0 then
    insert into public.star_ledger (child_id, date, stars, kind, session_id) values (p_child, p_date, p_unit, 'unit', p_session)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then r := r || jsonb_build_object('unit', p_unit); end if;
  end if;
  if p_exam > 0 then
    insert into public.star_ledger (child_id, date, stars, kind, session_id) values (p_child, p_date, p_exam, 'exam_bonus', p_session)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then r := r || jsonb_build_object('exam_bonus', p_exam); end if;
  end if;
  if p_week > 0 then
    insert into public.star_ledger (child_id, date, stars, kind, session_id) values (p_child, p_week_start, p_week, 'week_goal', p_session)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then r := r || jsonb_build_object('week_goal', p_week); end if;
  end if;
  return r;
end $$;
revoke all on function public.book_stars(uuid, uuid, date, date, int, int, int) from public, anon, authenticated;
grant execute on function public.book_stars(uuid, uuid, date, date, int, int, int) to service_role;
