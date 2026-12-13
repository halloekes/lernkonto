-- „Noch ein Schwung?“ (docs/DECISIONS.md 125 f.) und Lösungsweg mit Bezug auf die Antworten des Kindes (123).
-- 1. Extra-Schwünge: nach der letzten Aufgabe höchstens 3 weitere Schwünge mit 3–4 ähnlichen Aufgaben. Aura gibt es
--    für jeden ABGESCHLOSSENEN Schwung (alle Aufgaben bearbeitet), einmal pro Schwung (star_ledger 'extra_round').
--    Betrag in den Aura-Regeln (family_settings.stars_extra_round, Standard 10).
-- 2. reveal_note: ein Satz zum tatsächlichen Fehler des Kindes, wird beim Aufdecken des Lösungswegs erzeugt.
-- Nichts wird gelöscht; alte App-Stände funktionieren weiter (neue Spalten haben Standardwerte, set_aura_rules mit
-- 6 Werten bleibt).

alter table public.family_settings
  add column stars_extra_round int not null default 10 check (stars_extra_round between 0 and 100);

alter table public.sessions
  add column extra_rounds smallint not null default 0 check (extra_rounds between 0 and 3),
  -- „Nein, Schluss für heute“ getippt: nach Neuladen direkt zur Zusammenfassung
  add column extra_declined boolean not null default false;

alter table public.session_tasks
  -- 0 = Aufgaben der Einheit, 1–3 = Extra-Schwung Nr.
  add column batch smallint not null default 0 check (batch between 0 and 3),
  add column reveal_note text null check (reveal_note is null or char_length(reveal_note) <= 400);
grant select (batch, reveal_note) on public.session_tasks to authenticated;

alter table public.star_ledger drop constraint star_ledger_kind_check;
alter table public.star_ledger add constraint star_ledger_kind_check
  check (kind in ('unit', 'exam_bonus', 'week_goal', 'blitz', 'redeem', 'redeem_cancel', 'correction',
                  'other', 'other_revoke', 'manual', 'manual_revoke', 'extra_round'));
alter table public.star_ledger add column extra_round smallint null;
alter table public.star_ledger add constraint star_ledger_extra_round_check
  check (kind <> 'extra_round' or (session_id is not null and extra_round between 1 and 3 and stars between 0 and 100));
create unique index star_ledger_once_per_extra_round on public.star_ledger (session_id, extra_round) where kind = 'extra_round';

-- Aura für einen abgeschlossenen Extra-Schwung (nur service_role; die Edge Function prüft, dass alle Aufgaben des
-- Schwungs erledigt sind). Höchstens einmal pro Schwung. Gibt die gebuchte Aura zurück (0 = schon gebucht).
create function public.book_extra_round(p_child uuid, p_session uuid, p_round int, p_date date, p_stars int)
returns int language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  if p_stars <= 0 then return 0; end if;
  insert into public.star_ledger (child_id, date, stars, kind, session_id, extra_round)
  values (p_child, p_date, p_stars, 'extra_round', p_session, p_round)
  on conflict do nothing;
  get diagnostics n = row_count;
  return case when n > 0 then p_stars else 0 end;
end $$;
revoke all on function public.book_extra_round(uuid, uuid, int, date, int) from public, anon, authenticated;
grant execute on function public.book_extra_round(uuid, uuid, int, date, int) to service_role;

-- Aura-Regeln mit dem neuen Wert (die Fassung mit 6 Werten bleibt für ältere App-Stände)
create function public.set_aura_rules(p_per_unit int, p_other int, p_exam_bonus int, p_week_goal int,
                                      p_blitz int, p_week_days int, p_extra_round int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.manages_any_child() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.family_settings
     set stars_per_unit = p_per_unit, stars_other = p_other, stars_exam_bonus = p_exam_bonus,
         stars_week_goal = p_week_goal, stars_blitz_per_correct = p_blitz, week_goal_days = p_week_days,
         stars_extra_round = p_extra_round
   where family_id = (select private.my_family_id());
end $$;
revoke all on function public.set_aura_rules(int, int, int, int, int, int, int) from public, anon;
grant execute on function public.set_aura_rules(int, int, int, int, int, int, int) to authenticated;

-- Mit Extra-Schwüngen hat eine Einheit bis zu 10 + 3 × 4 = 22 Aufgaben (Grenze großzügig bei 40)
alter table public.task_help drop constraint task_help_task_idx_check;
alter table public.task_help add constraint task_help_task_idx_check check (task_idx between 1 and 40);
alter table public.session_photos drop constraint session_photos_task_idx_check;
alter table public.session_photos add constraint session_photos_task_idx_check check (task_idx between 1 and 40);
