-- „Anders gelernt“ (docs/DECISIONS.md 104 ff.): Lernen außerhalb der App (Nachhilfe, mit Eltern, für eine
-- Arbeit) zählt als Lerntag – für Serie, Aura-Form, Wochenziel und Teamziel wie eine abgeschlossene Einheit.
-- Höchstens ein Eintrag pro Kind und Tag, nur für heute oder gestern. Angelegt wird nur über die Edge Function
-- (service_role, Verdienstlogik serverseitig); das Kind kann nichts direkt schreiben, ändern oder löschen.
-- Eltern, die das Kind verwalten, nehmen einen Eintrag zurück: Status 'revoked' plus Gegenbuchung im
-- star_ledger. Nichts wird gelöscht.

-- ---------------------------------------------------------------------------
-- Tabelle
-- ---------------------------------------------------------------------------
create table public.other_learning (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  date date not null,
  kind text not null check (kind in ('tutoring', 'parents', 'exam', 'other')),
  note text not null check (char_length(btrim(note)) between 1 and 300),
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  revoked_by uuid null references public.profiles (id),
  revoked_at timestamptz null,
  -- höchstens ein Eintrag pro Tag (auch ein zurückgenommener bleibt der Eintrag dieses Tages)
  unique (child_id, date)
);
create index other_learning_child_idx on public.other_learning (child_id, date);

alter table public.other_learning enable row level security;
create policy other_learning_select on public.other_learning for select to authenticated
  using (private.is_parent_of(child_id) or child_id = (select auth.uid()));
-- Lesen über die Data API; Schreiben nur service_role (Edge Function) und revoke_other_learning
grant select on public.other_learning to authenticated;
grant select, insert, update on public.other_learning to service_role;

-- ---------------------------------------------------------------------------
-- Aura: neue Buchungsarten 'other' (Lerntag außerhalb der App) und 'other_revoke' (Gegenbuchung)
-- ---------------------------------------------------------------------------
alter table public.star_ledger drop constraint star_ledger_kind_check;
alter table public.star_ledger add constraint star_ledger_kind_check
  check (kind in ('unit', 'exam_bonus', 'week_goal', 'blitz', 'redeem', 'redeem_cancel', 'correction', 'other', 'other_revoke'));
alter table public.star_ledger add column other_learning_id uuid null references public.other_learning (id);
-- eine Tagesbuchung pro Tag: Einheit ODER anders gelernt, nie beides
create unique index star_ledger_one_day on public.star_ledger (child_id, date) where kind in ('unit', 'other');
-- jede Rücknahme höchstens einmal
create unique index star_ledger_once_per_other_revoke on public.star_ledger (other_learning_id) where kind = 'other_revoke';

-- Betrag für „anders gelernt“; null = wie eine Einheit (stars_per_unit)
alter table public.family_settings
  add column stars_other int null check (stars_other is null or stars_other between 0 and 1000);
grant update (stars_other) on public.family_settings to authenticated;

-- ---------------------------------------------------------------------------
-- Anlegen (nur service_role): prüft „ein Eintrag pro Tag“ und „Tag schon durch Einheit gezählt“ unter Sperre,
-- legt den Eintrag an und bucht Aura (Tag, ggf. Wochenziel). Gibt {id, other?, week_goal?} zurück.
-- ---------------------------------------------------------------------------
create function public.book_other_learning(p_child uuid, p_date date, p_kind text, p_note text,
                                           p_stars int, p_week_start date, p_week int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  r jsonb;
  n int;
begin
  perform pg_advisory_xact_lock(hashtextextended('stars:' || p_child::text, 0));
  if exists (select 1 from public.other_learning where child_id = p_child and date = p_date) then
    raise exception 'already logged' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.sessions where child_id = p_child and date = p_date and status = 'completed') then
    raise exception 'day already counted' using errcode = 'P0003';
  end if;
  insert into public.other_learning (child_id, date, kind, note) values (p_child, p_date, p_kind, btrim(p_note))
  returning id into v_id;
  r := jsonb_build_object('id', v_id);
  if p_stars > 0 then
    insert into public.star_ledger (child_id, date, stars, kind, other_learning_id) values (p_child, p_date, p_stars, 'other', v_id)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then r := r || jsonb_build_object('other', p_stars); end if;
  end if;
  if p_week > 0 then
    insert into public.star_ledger (child_id, date, stars, kind, other_learning_id) values (p_child, p_week_start, p_week, 'week_goal', v_id)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then r := r || jsonb_build_object('week_goal', p_week); end if;
  end if;
  return r;
end $$;
revoke all on function public.book_other_learning(uuid, date, text, text, int, date, int) from public, anon, authenticated;
grant execute on function public.book_other_learning(uuid, date, text, text, int, date, int) to service_role;

-- ---------------------------------------------------------------------------
-- Zurücknehmen (Eltern, die das Kind verwalten): Status 'revoked', Gegenbuchung über alles, was dieser
-- Eintrag gebracht hat (Tag und ggf. Wochenziel). Idempotent.
-- ---------------------------------------------------------------------------
create function public.revoke_other_learning(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.other_learning;
  v_sum int;
begin
  select * into v from public.other_learning where id = p_id;
  if v.id is null or not private.manages_child(v.child_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('stars:' || v.child_id::text, 0));
  select * into v from public.other_learning where id = p_id for update;
  if v.status = 'revoked' then
    return 'revoked';
  end if;
  update public.other_learning set status = 'revoked', revoked_by = (select auth.uid()), revoked_at = now() where id = p_id;
  select coalesce(sum(stars), 0) into v_sum from public.star_ledger
   where other_learning_id = p_id and kind in ('other', 'week_goal');
  if v_sum <> 0 then
    insert into public.star_ledger (child_id, date, stars, kind, other_learning_id, created_by)
    values (v.child_id, v.date, -v_sum, 'other_revoke', p_id, (select auth.uid()))
    on conflict do nothing;
  end if;
  return 'revoked';
end $$;
revoke all on function public.revoke_other_learning(uuid) from public, anon;
grant execute on function public.revoke_other_learning(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Sicherung: other_learning gehört dazu (vor star_ledger wegen Fremdschlüssel)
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
    'ledger', 'wishes', 'wish_redemptions', 'other_learning', 'star_ledger', 'blitz_runs', 'task_help', 'notify_recipients', 'notify_optin', 'notification_log', 'ai_calls', 'backup_runs'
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
