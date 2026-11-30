-- Supabase-Linter: Hilfsfunktion der Plattform nicht über die Data API aufrufbar machen,
-- fehlende Indizes auf Fremdschlüsseln ergänzen.
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'rls_auto_enable') then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end $$;

create index if not exists ai_calls_session_idx on public.ai_calls (session_id);
create index if not exists ledger_created_by_idx on public.ledger (created_by);
create index if not exists ledger_session_idx on public.ledger (session_id);
create index if not exists school_links_child_idx on public.school_links (child_id);
create index if not exists session_photos_child_idx on public.session_photos (child_id);
create index if not exists session_photos_family_idx on public.session_photos (family_id);
create index if not exists sessions_exam_event_idx on public.sessions (exam_event_id);
