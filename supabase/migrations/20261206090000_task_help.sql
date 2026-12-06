-- Ausführliche Hilfe, wenn ein Kind bei einer Aufgabe feststeckt (docs/DECISIONS.md 88 ff.).
-- Pro Aufgabe einer Einheit höchstens ein Hilfe-Verlauf: bis zu drei Erklärungen, Prüfaufgaben, Ergebnis.
-- Geschrieben wird nur über die Edge Function (service_role). Eltern lesen für „Hier hängt’s gerade“;
-- das Kind liest nichts direkt (die Musterlösung der Prüfaufgabe darf nicht vorab zum Kind).
-- Nichts wird gelöscht: Status-Feld statt Löschen.

create table public.task_help (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.profiles (id),
  session_id uuid not null references public.sessions (id),
  task_idx int not null check (task_idx between 1 and 20),
  date date not null,
  subject text not null,
  -- kurze Themenbezeichnung von der KI, z. B. „Brüche kürzen“
  topic text not null default '' check (char_length(topic) <= 80),
  -- warum die Hilfe startete: Knopf „Versteh ich nicht“, Antwort wie „keine Ahnung“, zweimal falsch
  reason text not null check (reason in ('button', 'stuck', 'wrong_twice')),
  -- Liste der Erklärungen [{ "text": …, "at": … }], höchstens drei
  explanations jsonb not null default '[]'::jsonb check (jsonb_typeof(explanations) = 'array' and jsonb_array_length(explanations) <= 3),
  -- aktuelle Prüfaufgabe; die Lösung verlässt den Server nicht vor der Auswertung
  check_question text null,
  check_solution text null,
  -- bisherige Prüfversuche [{ "question", "answer", "correct", "at" }]
  checks jsonb not null default '[]'::jsonb check (jsonb_typeof(checks) = 'array'),
  status text not null default 'explaining' check (status in ('explaining', 'checking', 'understood', 'parents')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, task_idx)
);
create index task_help_child_idx on public.task_help (child_id, date);
create trigger task_help_touch before update on public.task_help
  for each row execute function private.touch_updated_at();

alter table public.task_help enable row level security;
create policy task_help_parent_select on public.task_help for select to authenticated
  using (private.is_parent_of(child_id));
grant select on public.task_help to authenticated;
grant select, insert, update on public.task_help to service_role;

-- Sicherung: task_help gehört dazu
create or replace function public.backup_dump() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := jsonb_build_object('exported_at', now(), 'format', 2);
  counts jsonb := '{}'::jsonb;
  t text;
  tables text[] := array[
    'families', 'profiles', 'child_managers', 'child_settings', 'family_settings', 'school_holidays', 'school_links', 'lessons',
    'school_events', 'school_free_days', 'sessions', 'session_messages', 'session_photos', 'session_tasks', 'reactions',
    'ledger', 'wishes', 'wish_redemptions', 'star_ledger', 'blitz_runs', 'task_help', 'ai_calls', 'backup_runs'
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
