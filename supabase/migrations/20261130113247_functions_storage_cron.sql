-- RPC-Funktionen, Storage-Bucket mit Policies, Cron-Job.

-- ---------------------------------------------------------------------------
-- Einheit abschließen + Gutschrift buchen (nur service_role / Edge Function `complete`).
-- Die Beträge berechnet die Edge Function (getestete TS-Logik, SPEC 5.3);
-- diese Funktion bucht sie transaktional und idempotent über den Unique-Index.
-- ---------------------------------------------------------------------------
create function public.complete_session_and_book(
  p_session uuid,
  p_reflection text,
  p_date date,
  p_day_cents int,
  p_bonus_cents int
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_child uuid;
  v_day_id uuid;
  v_bonus_id uuid;
begin
  select child_id into v_child from public.sessions where id = p_session for update;
  if v_child is null then
    raise exception 'session not found';
  end if;

  -- pro Kind serialisieren, damit parallele Requests nicht doppelt buchen
  perform pg_advisory_xact_lock(hashtextextended(v_child::text, 0));

  update public.sessions
     set status = 'completed', reflection = p_reflection
   where id = p_session;

  insert into public.ledger (child_id, date, cents, kind, session_id, created_by)
  values (v_child, p_date, greatest(p_day_cents, 0), 'day', p_session, null)
  on conflict (child_id, date, kind) where kind in ('day', 'streak_bonus') do nothing
  returning id into v_day_id;

  if v_day_id is not null and p_bonus_cents > 0 then
    insert into public.ledger (child_id, date, cents, kind, session_id, created_by)
    values (v_child, p_date, p_bonus_cents, 'streak_bonus', p_session, null)
    on conflict (child_id, date, kind) where kind in ('day', 'streak_bonus') do nothing
    returning id into v_bonus_id;
  end if;

  return jsonb_build_object(
    'day_booked', v_day_id is not null,
    'bonus_booked', v_bonus_id is not null
  );
end $$;
revoke all on function public.complete_session_and_book(uuid, text, date, int, int) from public, anon, authenticated;
grant execute on function public.complete_session_and_book(uuid, text, date, int, int) to service_role;

-- ---------------------------------------------------------------------------
-- Auszahlen: bucht den aktuellen Kontostand als payout (nur Eltern der Familie).
-- ---------------------------------------------------------------------------
create function public.pay_out(p_child uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_balance int;
begin
  if not private.is_parent_of(p_child) then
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
revoke all on function public.pay_out(uuid) from public, anon;
grant execute on function public.pay_out(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Aufgaben inkl. Musterlösung – nur für Eltern der Familie.
-- ---------------------------------------------------------------------------
create function public.parent_session_tasks(p_session uuid)
returns setof public.session_tasks
language sql stable security definer set search_path = '' as $$
  select t.*
  from public.session_tasks t
  join public.sessions s on s.id = t.session_id
  where t.session_id = p_session
    and private.is_parent_of(s.child_id)
  order by t.idx
$$;
revoke all on function public.parent_session_tasks(uuid) from public, anon;
grant execute on function public.parent_session_tasks(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: privater Bucket `photos`
-- Pfad: {family_id}/{child_id}/{yyyy}/{mm}/{session_id}/{kind}-{n}.jpg
-- Kein UPDATE, kein DELETE für irgendwen außer service_role.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

create policy photos_select on storage.objects for select to authenticated
  using (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = (select private.my_family_id())::text
    and (
      (select private.is_parent())
      or (storage.foldername(name))[2] = (select auth.uid())::text
    )
  );

create policy photos_insert_child on storage.objects for insert to authenticated
  with check (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = (select private.my_family_id())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and not (select private.is_parent())
  );

-- ---------------------------------------------------------------------------
-- Offene Einheiten vom Vortag stündlich auf `abandoned` setzen (SPEC 5.2)
-- ---------------------------------------------------------------------------
create extension if not exists pg_cron;

create function private.abandon_stale_sessions() returns void
language sql security definer set search_path = '' as $$
  update public.sessions
     set status = 'abandoned'
   where status in ('started', 'tasks_done')
     and date < (now() at time zone 'Europe/Berlin')::date
$$;
revoke all on function private.abandon_stale_sessions() from public, anon, authenticated;

select cron.schedule('abandon-stale-sessions', '7 * * * *', 'select private.abandon_stale_sessions()');
