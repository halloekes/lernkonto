-- Aura-Regeln und Aura nachtragen (docs/DECISIONS.md 112 ff.).
-- 1. Aura-Beträge ändern dürfen alle Eltern, die mindestens ein Kind verwalten – nur über set_aura_rules
--    (vorher: nur das Hauptkonto direkt per Spalten-Grant). Gilt ab sofort, nichts rückwirkend.
-- 2. Eltern tragen Aura von Hand nach: star_ledger-Art 'manual' mit Datum, Grund, wer. Optional zählt der Tag
--    als Lerntag – als „anders gelernt“-Eintrag der Art 'parent_added'. Gebucht wird nur über die Edge Function
--    (service_role, Rechte- und Datumsprüfung), zurückgenommen nur per Gegenbuchung 'manual_revoke'.

-- ---------------------------------------------------------------------------
-- Aura-Regeln: nur über die Funktion; direkte Spalten-Grants zurücknehmen
-- ---------------------------------------------------------------------------
revoke update (stars_per_unit, stars_exam_bonus, stars_week_goal, stars_blitz_per_correct, week_goal_days, stars_other)
  on public.family_settings from authenticated;

create function private.manages_any_child() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.child_managers m
      join public.profiles c on c.id = m.child_id and c.role = 'child' and c.active
      join public.profiles me on me.id = m.parent_id and me.family_id = c.family_id and me.role = 'parent' and me.active
     where m.parent_id = (select auth.uid()) and m.active
  )
$$;
revoke all on function private.manages_any_child() from public, anon;
grant execute on function private.manages_any_child() to authenticated, service_role;

create function public.set_aura_rules(p_per_unit int, p_other int, p_exam_bonus int, p_week_goal int,
                                      p_blitz int, p_week_days int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.manages_any_child() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- Wertebereiche prüfen die Check-Constraints der Tabelle
  update public.family_settings
     set stars_per_unit = p_per_unit, stars_other = p_other, stars_exam_bonus = p_exam_bonus,
         stars_week_goal = p_week_goal, stars_blitz_per_correct = p_blitz, week_goal_days = p_week_days
   where family_id = (select private.my_family_id());
end $$;
revoke all on function public.set_aura_rules(int, int, int, int, int, int) from public, anon;
grant execute on function public.set_aura_rules(int, int, int, int, int, int) to authenticated;

-- ---------------------------------------------------------------------------
-- „Anders gelernt“: neue Art 'parent_added' (von Eltern nachgetragen), wer es eingetragen hat.
-- Ein Tag hat höchstens einen GÜLTIGEN Eintrag; das Kind selbst kann für einen Tag mit (auch zurückgenommenem)
-- Eintrag weiterhin nichts mehr eintragen (Prüfung in book_other_learning).
-- ---------------------------------------------------------------------------
alter table public.other_learning drop constraint other_learning_kind_check;
alter table public.other_learning add constraint other_learning_kind_check
  check (kind in ('tutoring', 'parents', 'exam', 'other', 'parent_added'));
alter table public.other_learning add column created_by uuid null references public.profiles (id);
alter table public.other_learning drop constraint other_learning_child_id_date_key;
create unique index other_learning_one_active on public.other_learning (child_id, date) where status = 'active';

-- ---------------------------------------------------------------------------
-- star_ledger: 'manual' (Nachtrag) und 'manual_revoke' (Gegenbuchung), Grund, Bezug, gesehen
-- ---------------------------------------------------------------------------
alter table public.star_ledger drop constraint star_ledger_kind_check;
alter table public.star_ledger add constraint star_ledger_kind_check
  check (kind in ('unit', 'exam_bonus', 'week_goal', 'blitz', 'redeem', 'redeem_cancel', 'correction',
                  'other', 'other_revoke', 'manual', 'manual_revoke'));
alter table public.star_ledger
  add column reason text null check (reason is null or char_length(btrim(reason)) between 1 and 200),
  -- bei 'manual_revoke': id der zurückgenommenen 'manual'-Buchung (bewusst ohne Fremdschlüssel, damit
  -- die Sicherung die Tabelle in beliebiger Reihenfolge wiederherstellen kann)
  add column revokes uuid null,
  -- wann das Kind den Hinweis auf einen Nachtrag gesehen hat
  add column seen_at timestamptz null;
alter table public.star_ledger add constraint star_ledger_manual_check
  check (kind <> 'manual' or (reason is not null and created_by is not null and stars between 1 and 500));
alter table public.star_ledger add constraint star_ledger_manual_revoke_check
  check (kind <> 'manual_revoke' or (revokes is not null and created_by is not null and stars < 0));
create unique index star_ledger_once_per_manual_revoke on public.star_ledger (revokes) where kind = 'manual_revoke';
grant update (seen_at) on public.star_ledger to service_role;

-- ---------------------------------------------------------------------------
-- Nachtragen (nur service_role; die Edge Function prüft „verwaltet dieses Kind“, Betrag, Grund, Datum).
-- Datum nie in der Zukunft (Berliner Kalendertag). p_learn: Tag als Lerntag zählen – nur wenn er noch nicht
-- zählt (keine abgeschlossene Einheit, kein gültiger „anders gelernt“-Eintrag). Gibt {id, learn, week_goal?}.
-- ---------------------------------------------------------------------------
create function public.book_manual_aura(p_child uuid, p_by uuid, p_date date, p_stars int, p_reason text,
                                        p_learn boolean, p_week_start date, p_week int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ol uuid;
  v_id uuid;
  v_learn text := 'no';
  r jsonb;
  n int;
begin
  if p_date > (now() at time zone 'Europe/Berlin')::date then
    raise exception 'date in future' using errcode = 'P0004';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('stars:' || p_child::text, 0));
  if p_learn then
    if exists (select 1 from public.other_learning where child_id = p_child and date = p_date and status = 'active')
       or exists (select 1 from public.sessions where child_id = p_child and date = p_date and status = 'completed') then
      v_learn := 'already';
    else
      insert into public.other_learning (child_id, date, kind, note, created_by)
      values (p_child, p_date, 'parent_added', btrim(p_reason), p_by)
      returning id into v_ol;
      v_learn := 'added';
    end if;
  end if;
  insert into public.star_ledger (child_id, date, stars, kind, reason, created_by, other_learning_id)
  values (p_child, p_date, p_stars, 'manual', btrim(p_reason), p_by, v_ol)
  returning id into v_id;
  r := jsonb_build_object('id', v_id, 'learn', v_learn);
  if v_ol is not null and p_week > 0 then
    insert into public.star_ledger (child_id, date, stars, kind, other_learning_id) values (p_child, p_week_start, p_week, 'week_goal', v_ol)
    on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then r := r || jsonb_build_object('week_goal', p_week); end if;
  end if;
  return r;
end $$;
revoke all on function public.book_manual_aura(uuid, uuid, date, int, text, boolean, date, int) from public, anon, authenticated;
grant execute on function public.book_manual_aura(uuid, uuid, date, int, text, boolean, date, int) to service_role;

-- ---------------------------------------------------------------------------
-- Zurücknehmen (Eltern, die das Kind verwalten): Gegenbuchung über den Nachtrag; hat er den Tag als Lerntag
-- gezählt, wird auch dieser Eintrag zurückgenommen (samt Wochenziel, siehe revoke_other_learning). Idempotent.
-- ---------------------------------------------------------------------------
create function public.revoke_manual_aura(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.star_ledger;
begin
  select * into v from public.star_ledger where id = p_id and kind = 'manual';
  if v.id is null or not private.manages_child(v.child_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('stars:' || v.child_id::text, 0));
  insert into public.star_ledger (child_id, date, stars, kind, revokes, created_by)
  values (v.child_id, v.date, -v.stars, 'manual_revoke', p_id, (select auth.uid()))
  on conflict do nothing;
  if v.other_learning_id is not null then
    perform public.revoke_other_learning(v.other_learning_id);
  end if;
  return 'revoked';
end $$;
revoke all on function public.revoke_manual_aura(uuid) from public, anon;
grant execute on function public.revoke_manual_aura(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Kind: Hinweise auf Nachträge als gesehen markieren (nur die eigenen)
-- ---------------------------------------------------------------------------
create function public.mark_aura_seen() returns void
language sql security definer set search_path = '' as $$
  update public.star_ledger set seen_at = now()
   where child_id = (select auth.uid()) and kind = 'manual' and seen_at is null
$$;
revoke all on function public.mark_aura_seen() from public, anon;
grant execute on function public.mark_aura_seen() to authenticated;

-- ---------------------------------------------------------------------------
-- Aura-Verlauf fürs Kind: eigene Buchungen mit dem Anzeigenamen dessen, der nachgetragen hat (Kinder dürfen
-- die Elternprofile sonst nicht lesen). Nur mit Aura Farming. Neueste zuerst.
-- ---------------------------------------------------------------------------
create function public.my_aura_history(p_limit int default 30)
returns table (id uuid, date date, stars int, kind text, reason text, by_name text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.id, l.date, l.stars, l.kind, l.reason, p.display_name, l.created_at
    from public.star_ledger l
    left join public.profiles p on p.id = l.created_by and l.kind in ('manual', 'manual_revoke')
   where l.child_id = (select auth.uid()) and private.stars_on(l.child_id)
   order by l.created_at desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100)
$$;
revoke all on function public.my_aura_history(int) from public, anon;
grant execute on function public.my_aura_history(int) to authenticated;
