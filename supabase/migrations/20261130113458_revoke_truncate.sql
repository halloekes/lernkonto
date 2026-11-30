-- Supabase vergibt per Default-Privileges TRUNCATE, REFERENCES und TRIGGER an anon/authenticated.
-- TRUNCATE umgeht RLS und widerspricht „Nichts geht verloren“ → entziehen, auch für künftige Tabellen.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;
-- Auch service_role soll nicht truncaten oder löschen können.
revoke truncate, delete on all tables in schema public from service_role;
alter default privileges for role postgres in schema public
  revoke truncate, delete on tables from service_role;
