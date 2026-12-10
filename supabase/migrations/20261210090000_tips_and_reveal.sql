-- Ablauf bei falschen Antworten entschlacken (docs/DECISIONS.md 115 ff.): pro Aufgabe bis zu 3 Versuche und 2 Tipps,
-- Lösungsweg nur auf Wunsch oder nach dem 3. falschen Versuch, keine automatische Erklärung und keine neue
-- Prüfaufgabe mehr. Aufgaben pro Einheit einstellbar. Nichts wird gelöscht; alte Zeilen bleiben gültig.

-- ---------------------------------------------------------------------------
-- session_tasks: dritter Versuch, KI-Tipps, Lösungsweg aufgedeckt
-- ---------------------------------------------------------------------------
alter table public.session_tasks
  add column answer_3 text null,
  add column correct_3 boolean null,
  add column comment_3 text null,
  -- KI-Tipps auf Wunsch nach einem falschen Versuch [{ "text", "at" }]; zusammen mit „Tipp zeigen“ höchstens 2
  add column tips jsonb not null default '[]'::jsonb check (jsonb_typeof(tips) = 'array' and jsonb_array_length(tips) <= 2),
  -- Lösungsweg aufgedeckt: per Knopf, automatisch nach dem 3. falschen Versuch oder nach drei Erklärungen (Eltern)
  add column revealed_at timestamptz null,
  add column reveal_reason text null check (reveal_reason in ('button', 'auto', 'parents')),
  add constraint reveal_consistent check ((revealed_at is null) = (reveal_reason is null));
-- lesbar wie die anderen öffentlichen Spalten (die Musterlösung bleibt ausgenommen)
grant select (answer_3, correct_3, comment_3, tips, revealed_at, reveal_reason) on public.session_tasks to authenticated;

create or replace view public.session_tasks_public with (security_invoker = true) as
  select id, session_id, idx, question, hint,
         answer_1, correct_1, comment_1, answer_2, correct_2, comment_2, hint_shown,
         answer_3, correct_3, comment_3, tips, revealed_at, reveal_reason
  from public.session_tasks;
grant select on public.session_tasks_public to authenticated;

-- ---------------------------------------------------------------------------
-- task_help: Erklärung jetzt auch nach dem Lösungsweg („Versteh ich trotzdem nicht“)
-- ---------------------------------------------------------------------------
alter table public.task_help drop constraint task_help_reason_check;
alter table public.task_help add constraint task_help_reason_check
  check (reason in ('button', 'stuck', 'wrong_twice', 'after_solution'));

-- ---------------------------------------------------------------------------
-- Aufgaben pro Einheit (Familie). Grundlage: bisher 4 (Prüfungsmodus bzw. wiederholte Schwachstellen: 2 mehr).
-- Ändern darf wie die anderen Familienwerte nur das Hauptkonto (Policy family_settings_update).
-- ---------------------------------------------------------------------------
alter table public.family_settings
  add column tasks_per_unit int not null default 4 check (tasks_per_unit between 3 and 10);
grant update (tasks_per_unit) on public.family_settings to authenticated;

-- ---------------------------------------------------------------------------
-- Notizblock und Rechenweg-Fotos auch zum 3. Versuch
-- ---------------------------------------------------------------------------
alter table public.session_photos drop constraint session_photos_round_check;
alter table public.session_photos add constraint session_photos_round_check check (round in (1, 2, 3));
