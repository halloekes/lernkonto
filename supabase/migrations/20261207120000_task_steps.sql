-- Aufgaben nacheinander mit sofortiger Rückmeldung und Notizblock (docs/DECISIONS.md 109 ff.).
-- Fotos haben jetzt einen Zweck: Stoff ('material'), Rechenweg zu einer Aufgabe ('solution', optional) und
-- Notizblock zu einer Aufgabe ('scratch'). Rechenweg und Notizblock gehören zu Aufgabe (task_idx) und Versuch (round).
-- Alte Rechenweg-Fotos (pro Runde, ohne task_idx) bleiben gültig. Nichts wird gelöscht.

alter table public.session_photos drop constraint session_photos_kind_check;
alter table public.session_photos add constraint session_photos_kind_check check (kind in ('material', 'solution', 'scratch'));
alter table public.session_photos add column task_idx int null check (task_idx between 1 and 20);
alter table public.session_photos drop constraint round_only_for_solution;
alter table public.session_photos add constraint photo_purpose check (
  (kind = 'material' and round is null and task_idx is null)
  or (kind = 'solution' and round is not null)
  or (kind = 'scratch' and round is not null and task_idx is not null)
);
create index session_photos_task_idx on public.session_photos (session_id, kind, task_idx, round);

-- „Tipp zeigen“ pro Aufgabe merken (für hints_used der Einheit, auch nach Neuladen)
alter table public.session_tasks add column hint_shown boolean not null default false;
-- lesbar wie die anderen öffentlichen Spalten (Spalten-Grant, die Musterlösung bleibt ausgenommen)
grant select (hint_shown) on public.session_tasks to authenticated;

create or replace view public.session_tasks_public with (security_invoker = true) as
  select id, session_id, idx, question, hint,
         answer_1, correct_1, comment_1, answer_2, correct_2, comment_2, hint_shown
  from public.session_tasks;
grant select on public.session_tasks_public to authenticated;
