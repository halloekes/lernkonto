-- Lernkonto: Kernschema, RLS und ausdrückliche Grants.
-- Grundsätze (CLAUDE.md / SPEC 4):
--  * RLS auf jeder Tabelle, keine Delete-Policies, keine Delete-Grants.
--  * Grants nur an authenticated, nie an anon.
--  * Kinder schreiben nichts direkt; alles läuft über Edge Functions (service_role).

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Tabellen
-- ---------------------------------------------------------------------------

create table public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id),
  family_id uuid not null references public.families (id),
  role text not null check (role in ('parent', 'child')),
  display_name text not null check (length(display_name) between 1 and 60),
  grade int null check (grade between 1 and 13),
  login_email text null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint grade_only_for_children check (role = 'child' or grade is null)
);
create index profiles_family_idx on public.profiles (family_id);

create table public.family_settings (
  family_id uuid primary key references public.families (id),
  cents_per_day int not null default 100 check (cents_per_day between 0 and 10000),
  streak_days int not null default 5 check (streak_days between 1 and 60),
  streak_bonus_cents int not null default 200 check (streak_bonus_cents between 0 and 10000),
  weekly_cap_cents int not null default 700 check (weekly_cap_cents between 0 and 100000),
  exam_lead_days int not null default 10 check (exam_lead_days between 1 and 60),
  photo_required_subjects text[] not null default '{Mathematik}',
  reminder_time time not null default '18:30',
  daily_ai_call_limit int not null default 40 check (daily_ai_call_limit between 1 and 500),
  school_state text not null default 'SN'
);

-- Ferien und Feiertage je Bundesland (jährlich gepflegt, SPEC 5.3)
create table public.school_holidays (
  state text not null,
  date date not null,
  label text null,
  primary key (state, date)
);

create table public.school_links (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  provider text not null check (provider in ('beste_schule', 'vp24')),
  vault_secret_id uuid null,
  external_student_id text null,
  class_label text null,
  status text not null default 'new',
  last_sync_at timestamptz null,
  last_error text null,
  created_at timestamptz not null default now()
);

create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  date date not null,
  period int not null,
  subject text not null,
  subject_short text null,
  cancelled boolean not null default false,
  note text null,
  source text not null,
  unique (child_id, date, period, source)
);

create table public.school_events (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  kind text not null check (kind in ('exam', 'homework')),
  subject text not null,
  date date not null,
  title text null,
  external_id text not null,
  source text not null,
  unique (child_id, source, external_id)
);

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  subject text not null check (length(subject) between 1 and 60),
  mode text not null default 'daily' check (mode in ('daily', 'exam_prep')),
  exam_event_id uuid null references public.school_events (id),
  notes text null,
  struggle text not null,
  topics text null,
  status text not null default 'started'
    check (status in ('started', 'tasks_done', 'completed', 'abandoned')),
  flagged boolean not null default false,
  follow_ups int not null default 0,
  hints_used int not null default 0,
  first_correct int null,
  task_count int null,
  reflection text null,
  reflection_attempts int not null default 0
);
create index sessions_child_date_idx on public.sessions (child_id, date desc);

create table public.session_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id),
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  photo_ids uuid[] null,
  created_at timestamptz not null default now()
);
create index session_messages_session_idx on public.session_messages (session_id, created_at);

create table public.session_photos (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id),
  child_id uuid not null references public.profiles (id),
  family_id uuid not null references public.families (id),
  kind text not null check (kind in ('material', 'solution')),
  round int null check (round in (1, 2)),
  storage_path text not null unique,
  width int not null,
  height int not null,
  bytes int not null,
  sha256 text not null,
  subject text not null,
  created_at timestamptz not null default now(),
  constraint round_only_for_solution check ((kind = 'solution') = (round is not null))
);
create index session_photos_session_idx on public.session_photos (session_id);

create table public.session_tasks (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id),
  idx int not null,
  question text not null,
  hint text not null,
  solution text not null,           -- nie für Kinder lesbar (Spalten-Grant fehlt)
  answer_1 text null,
  correct_1 boolean null,
  comment_1 text null,
  answer_2 text null,
  correct_2 boolean null,
  comment_2 text null,
  unique (session_id, idx)
);

create table public.ledger (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  date date not null default (now() at time zone 'Europe/Berlin')::date,
  cents int not null,
  kind text not null check (kind in ('day', 'streak_bonus', 'payout', 'correction')),
  session_id uuid null references public.sessions (id),
  note text null,
  created_by uuid null references auth.users (id) default auth.uid(),
  created_at timestamptz not null default now(),
  constraint earnings_non_negative check (kind not in ('day', 'streak_bonus') or cents >= 0),
  constraint payout_negative check (kind <> 'payout' or cents < 0)
);
create unique index ledger_one_per_day_idx on public.ledger (child_id, date, kind)
  where kind in ('day', 'streak_bonus');
create index ledger_child_idx on public.ledger (child_id, date);

create table public.ai_calls (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  session_id uuid null references public.sessions (id),
  purpose text not null,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  ok boolean not null default true,
  created_at timestamptz not null default now()
);
create index ai_calls_child_idx on public.ai_calls (child_id, created_at);

create table public.backup_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz null,
  ok boolean not null default false,
  table_rows int null,
  photo_count int null,
  photo_bytes bigint null,
  restore_ok boolean null,
  details text null
);

-- Einmal-Code für die Ersteinrichtung (nur Hash, nur service_role)
create table private.setup_codes (
  code_sha256 text primary key,
  created_at timestamptz not null default now(),
  used_at timestamptz null
);

-- ---------------------------------------------------------------------------
-- RLS an (Projekt schaltet es automatisch an; hier zur Sicherheit ausdrücklich)
-- ---------------------------------------------------------------------------
alter table public.families enable row level security;
alter table public.profiles enable row level security;
alter table public.family_settings enable row level security;
alter table public.school_holidays enable row level security;
alter table public.school_links enable row level security;
alter table public.lessons enable row level security;
alter table public.school_events enable row level security;
alter table public.sessions enable row level security;
alter table public.session_messages enable row level security;
alter table public.session_photos enable row level security;
alter table public.session_tasks enable row level security;
alter table public.ledger enable row level security;
alter table public.ai_calls enable row level security;
alter table public.backup_runs enable row level security;
alter table private.setup_codes enable row level security;

-- ---------------------------------------------------------------------------
-- Hilfsfunktionen für Policies (security definer, damit keine RLS-Rekursion)
-- ---------------------------------------------------------------------------
create function private.my_family_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select family_id from public.profiles where id = (select auth.uid()) and active
$$;

create function private.is_parent() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'parent' and active
  )
$$;

create function private.is_parent_of(p_child uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.profiles c
    join public.profiles me on me.family_id = c.family_id
    where c.id = p_child and c.role = 'child'
      and me.id = (select auth.uid()) and me.role = 'parent' and me.active
  )
$$;

create function private.can_read_child(p_child uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_child = (select auth.uid()) or private.is_parent_of(p_child)
$$;

create function private.can_read_session(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select private.can_read_child(s.child_id) from public.sessions s where s.id = p_session),
    false
  )
$$;

revoke all on function private.my_family_id() from public, anon;
revoke all on function private.is_parent() from public, anon;
revoke all on function private.is_parent_of(uuid) from public, anon;
revoke all on function private.can_read_child(uuid) from public, anon;
revoke all on function private.can_read_session(uuid) from public, anon;
grant execute on function private.my_family_id() to authenticated, service_role;
grant execute on function private.is_parent() to authenticated, service_role;
grant execute on function private.is_parent_of(uuid) to authenticated, service_role;
grant execute on function private.can_read_child(uuid) to authenticated, service_role;
grant execute on function private.can_read_session(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Policies (nur authenticated; keine für anon; nirgends DELETE)
-- ---------------------------------------------------------------------------
create policy families_select on public.families for select to authenticated
  using (id = (select private.my_family_id()));

create policy profiles_select on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or ((select private.is_parent()) and family_id = (select private.my_family_id()))
  );
create policy profiles_update_children on public.profiles for update to authenticated
  using ((select private.is_parent()) and family_id = (select private.my_family_id()) and role = 'child')
  with check ((select private.is_parent()) and family_id = (select private.my_family_id()) and role = 'child');

create policy family_settings_select on public.family_settings for select to authenticated
  using (family_id = (select private.my_family_id()));
create policy family_settings_update on public.family_settings for update to authenticated
  using ((select private.is_parent()) and family_id = (select private.my_family_id()))
  with check ((select private.is_parent()) and family_id = (select private.my_family_id()));

create policy school_holidays_select on public.school_holidays for select to authenticated
  using (true);

create policy school_links_select on public.school_links for select to authenticated
  using (private.is_parent_of(child_id));

create policy lessons_select on public.lessons for select to authenticated
  using (private.can_read_child(child_id));

create policy school_events_select on public.school_events for select to authenticated
  using (private.can_read_child(child_id));

create policy sessions_select on public.sessions for select to authenticated
  using (private.can_read_child(child_id));

create policy session_messages_select on public.session_messages for select to authenticated
  using (private.can_read_session(session_id));

create policy session_photos_select on public.session_photos for select to authenticated
  using (private.can_read_child(child_id));

create policy session_tasks_select on public.session_tasks for select to authenticated
  using (private.can_read_session(session_id));

create policy ledger_select on public.ledger for select to authenticated
  using (private.can_read_child(child_id));
create policy ledger_insert_parent on public.ledger for insert to authenticated
  with check (
    private.is_parent_of(child_id)
    and kind in ('payout', 'correction')
    and created_by = (select auth.uid())
    and session_id is null
  );

create policy ai_calls_select on public.ai_calls for select to authenticated
  using (private.is_parent_of(child_id));

create policy backup_runs_select on public.backup_runs for select to authenticated
  using ((select private.is_parent()));

-- ---------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------
-- Aufgaben ohne Musterlösung (für Kinder). security_invoker: RLS der Basistabelle gilt.
create view public.session_tasks_public with (security_invoker = true) as
  select id, session_id, idx, question, hint,
         answer_1, correct_1, comment_1, answer_2, correct_2, comment_2
  from public.session_tasks;

create view public.balances with (security_invoker = true) as
  select child_id,
         coalesce(sum(cents), 0)::int as balance_cents,
         coalesce(-sum(cents) filter (where kind = 'payout'), 0)::int as paid_out_cents,
         coalesce(sum(cents) filter (where kind in ('day', 'streak_bonus')), 0)::int as earned_cents
  from public.ledger
  group by child_id;

-- ---------------------------------------------------------------------------
-- Grants (ausdrücklich; Projekt vergibt keine automatischen API-Grants)
-- ---------------------------------------------------------------------------
grant select on public.families to authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, grade) on public.profiles to authenticated;
grant select on public.family_settings to authenticated;
grant update (cents_per_day, streak_days, streak_bonus_cents, weekly_cap_cents, exam_lead_days,
              photo_required_subjects, reminder_time, daily_ai_call_limit)
  on public.family_settings to authenticated;
grant select on public.school_holidays to authenticated;
grant select (id, child_id, provider, external_student_id, class_label, status, last_sync_at, last_error, created_at)
  on public.school_links to authenticated;
grant select on public.lessons to authenticated;
grant select on public.school_events to authenticated;
grant select on public.sessions to authenticated;
grant select on public.session_messages to authenticated;
grant select on public.session_photos to authenticated;
-- session_tasks: alle Spalten außer solution
grant select (id, session_id, idx, question, hint, answer_1, correct_1, comment_1, answer_2, correct_2, comment_2)
  on public.session_tasks to authenticated;
grant select on public.session_tasks_public to authenticated;
grant select on public.ledger to authenticated;
grant insert (child_id, date, cents, kind, note, created_by) on public.ledger to authenticated;
grant select on public.balances to authenticated;
grant select on public.ai_calls to authenticated;
grant select on public.backup_runs to authenticated;

-- service_role (Edge Functions, Backup) braucht vollen Zugriff, aber auch hier kein DELETE.
grant select, insert, update on all tables in schema public to service_role;
grant select, insert, update on private.setup_codes to service_role;

-- updated_at pflegen
create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke all on function private.touch_updated_at() from public, anon, authenticated;
create trigger sessions_touch before update on public.sessions
  for each row execute function private.touch_updated_at();
