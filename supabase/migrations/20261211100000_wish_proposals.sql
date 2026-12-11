-- Kinder schlagen eigene Wünsche vor (docs/DECISIONS.md 120 ff.), nur mit Aura Farming.
-- Vorschlag anlegen: nur über die Edge Function (service_role, propose_wish), damit die Eltern-E-Mail dazukommt;
-- höchstens 5 offene Vorschläge pro Kind. Den Preis legen Eltern, die das Kind verwalten, beim Freigeben fest
-- (approve_wish_proposal) – daraus wird ein normaler Wunsch in `wishes`. Ablehnen mit optionaler Nachricht. Kinder
-- blenden abgelehnte Vorschläge aus (hidden), nichts wird gelöscht.

create table public.wish_proposals (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  title text not null check (char_length(btrim(title)) between 1 and 60),
  emoji text null check (emoji is null or char_length(emoji) between 1 and 16),
  -- kurze Notiz oder Link des Kindes
  note text null check (note is null or char_length(note) <= 300),
  -- Aura-Vorschlag des Kindes (nur ein Vorschlag; den Preis legen die Eltern fest)
  suggested_stars int null check (suggested_stars is null or suggested_stars between 1 and 10000),
  status text not null default 'open' check (status in ('open', 'approved', 'declined')),
  decided_by uuid null references public.profiles (id),
  decided_at timestamptz null,
  decline_message text null check (decline_message is null or char_length(decline_message) <= 200),
  -- der daraus entstandene Wunsch (bei Freigabe)
  wish_id uuid null references public.wishes (id),
  -- Kind hat den Hinweis zur Entscheidung gesehen bzw. den abgelehnten Vorschlag ausgeblendet
  seen_at timestamptz null,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  constraint proposal_decided check ((status = 'open') = (decided_at is null)),
  constraint proposal_approved check (status <> 'approved' or wish_id is not null)
);
create index wish_proposals_child_idx on public.wish_proposals (child_id, status);

alter table public.wish_proposals enable row level security;
create policy wish_proposals_select on public.wish_proposals for select to authenticated
  using (private.is_parent_of(child_id) or child_id = (select auth.uid()));
-- Lesen über die Data API; Schreiben nur über die Funktionen unten
grant select on public.wish_proposals to authenticated;
grant select, insert, update on public.wish_proposals to service_role;

-- ---------------------------------------------------------------------------
-- Vorschlagen (nur service_role; die Edge Function prüft Kind, Aura Farming und Eingaben)
-- ---------------------------------------------------------------------------
create function public.propose_wish(p_child uuid, p_title text, p_emoji text, p_note text, p_stars int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  n int;
begin
  perform pg_advisory_xact_lock(hashtextextended('proposals:' || p_child::text, 0));
  select count(*) into n from public.wish_proposals where child_id = p_child and status = 'open';
  if n >= 5 then
    raise exception 'too many open proposals' using errcode = 'P0005';
  end if;
  insert into public.wish_proposals (child_id, title, emoji, note, suggested_stars)
  values (p_child, btrim(p_title), nullif(btrim(coalesce(p_emoji, '')), ''), nullif(btrim(coalesce(p_note, '')), ''), p_stars)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.propose_wish(uuid, text, text, text, int) from public, anon, authenticated;
grant execute on function public.propose_wish(uuid, text, text, text, int) to service_role;

-- ---------------------------------------------------------------------------
-- Freigeben (Eltern, die das Kind verwalten): Preis festlegen, Titel/Emoji ggf. anpassen → normaler Wunsch
-- ---------------------------------------------------------------------------
create function public.approve_wish_proposal(p_id uuid, p_stars int, p_title text, p_emoji text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v public.wish_proposals;
  v_wish uuid;
begin
  select * into v from public.wish_proposals where id = p_id for update;
  if v.id is null or not private.manages_child(v.child_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v.status = 'approved' then
    return v.wish_id;
  end if;
  if v.status <> 'open' then
    raise exception 'already decided' using errcode = 'P0006';
  end if;
  insert into public.wishes (child_id, title, emoji, stars, created_by)
  values (v.child_id, btrim(coalesce(nullif(btrim(p_title), ''), v.title)), nullif(btrim(coalesce(p_emoji, '')), ''), p_stars, (select auth.uid()))
  returning id into v_wish;
  update public.wish_proposals
     set status = 'approved', wish_id = v_wish, decided_by = (select auth.uid()), decided_at = now()
   where id = p_id;
  return v_wish;
end $$;
revoke all on function public.approve_wish_proposal(uuid, int, text, text) from public, anon;
grant execute on function public.approve_wish_proposal(uuid, int, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Ablehnen (Eltern, die das Kind verwalten), optional mit kurzer Nachricht ans Kind
-- ---------------------------------------------------------------------------
create function public.decline_wish_proposal(p_id uuid, p_message text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.wish_proposals;
begin
  select * into v from public.wish_proposals where id = p_id for update;
  if v.id is null or not private.manages_child(v.child_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v.status = 'declined' then
    return 'declined';
  end if;
  if v.status <> 'open' then
    raise exception 'already decided' using errcode = 'P0006';
  end if;
  update public.wish_proposals
     set status = 'declined', decline_message = nullif(btrim(coalesce(p_message, '')), ''),
         decided_by = (select auth.uid()), decided_at = now()
   where id = p_id;
  return 'declined';
end $$;
revoke all on function public.decline_wish_proposal(uuid, text) from public, anon;
grant execute on function public.decline_wish_proposal(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Kind: abgelehnten Vorschlag ausblenden; Hinweise zu Entscheidungen als gesehen markieren (nur eigene)
-- ---------------------------------------------------------------------------
create function public.hide_wish_proposal(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.wish_proposals set hidden = true, seen_at = coalesce(seen_at, now())
   where id = p_id and child_id = (select auth.uid()) and status = 'declined'
$$;
revoke all on function public.hide_wish_proposal(uuid) from public, anon;
grant execute on function public.hide_wish_proposal(uuid) to authenticated;

create function public.mark_proposals_seen() returns void
language sql security definer set search_path = '' as $$
  update public.wish_proposals set seen_at = now()
   where child_id = (select auth.uid()) and status = 'approved' and seen_at is null
$$;
revoke all on function public.mark_proposals_seen() from public, anon;
grant execute on function public.mark_proposals_seen() to authenticated;

-- ---------------------------------------------------------------------------
-- E-Mail an die Eltern bei neuen Vorschlägen (höchstens eine pro Tag und Kind)
-- ---------------------------------------------------------------------------
alter table public.notification_log drop constraint notification_log_kind_check;
alter table public.notification_log add constraint notification_log_kind_check check (kind in ('parents', 'sorge', 'wish'));

-- ---------------------------------------------------------------------------
-- Sicherung: wish_proposals gehört dazu (nach wishes wegen Fremdschlüssel)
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
    'ledger', 'wishes', 'wish_redemptions', 'wish_proposals', 'other_learning', 'star_ledger', 'blitz_runs', 'task_help', 'notify_recipients', 'notify_optin', 'notification_log', 'ai_calls', 'backup_runs'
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
