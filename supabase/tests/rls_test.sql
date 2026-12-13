-- RLS-, Grant- und Storage-Tests.
-- Läuft komplett in einer Transaktion und rollt am Ende IMMER zurück:
-- Erfolg endet mit der Meldung "RLS-TESTS OK: <n> Prüfungen", jeder Fehler mit "FAIL: …".
-- Ausführen: über `scripts/run-sql-test.sh` oder den Supabase-SQL-Editor (als postgres).

do $test$
declare
  fam_a uuid := gen_random_uuid();
  fam_b uuid := gen_random_uuid();
  p_a  uuid := gen_random_uuid();  -- Elternteil Familie A
  c1   uuid := gen_random_uuid();  -- Kind 1 Familie A
  c2   uuid := gen_random_uuid();  -- Kind 2 Familie A (Geschwisterkind)
  p_a2 uuid := gen_random_uuid();  -- zweites Elternteil Familie A (verwaltet nur Kind 1)
  p_b  uuid := gen_random_uuid();  -- Elternteil Familie B
  d1   uuid := gen_random_uuid();  -- Kind Familie B
  s_c1 uuid := gen_random_uuid();
  s_c2 uuid := gen_random_uuid();
  s_d1 uuid := gen_random_uuid();
  n int;
  w_c1 uuid := gen_random_uuid();
  w_c1_big uuid := gen_random_uuid();
  w_c2 uuid := gen_random_uuid();
  r1 uuid;
  b_c1 uuid := gen_random_uuid();
  th_c1 uuid := gen_random_uuid();
  s_open uuid := gen_random_uuid();
  re_pa uuid := gen_random_uuid();
  r2 uuid;
  ol1 uuid;
  jb jsonb;
  checks int := 0;
  ok boolean;
  txt text;

  -- kleine Helfer als Unterblöcke unten
begin
  -- ---------------------------------------------------------------- Setup (als postgres)
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         u::text || '@rls-test.invalid', '', now(), now(), now()
  from unnest(array[p_a, c1, c2, p_b, d1]) as u;

  insert into public.families (id, name) values (fam_a, 'Test A'), (fam_b, 'Test B');
  insert into public.family_settings (family_id) values (fam_a), (fam_b);
  insert into public.profiles (id, family_id, role, display_name, grade) values
    (p_a, fam_a, 'parent', 'Eltern A', null),
    (c1,  fam_a, 'child',  'Kind 1', 6),
    (c2,  fam_a, 'child',  'Kind 2', 8),
    (p_b, fam_b, 'parent', 'Eltern B', null),
    (d1,  fam_b, 'child',  'Kind B', 7);

  insert into public.sessions (id, child_id, date, subject, struggle) values
    (s_c1, c1, current_date, 'Mathematik', 'Brüche'),
    (s_c2, c2, current_date, 'Englisch', 'Vokabeln'),
    (s_d1, d1, current_date, 'Mathematik', 'Prozent');
  insert into public.session_tasks (session_id, idx, question, hint, solution) values
    (s_c1, 1, 'Was ist 1/2 + 1/4?', 'Gleicher Nenner', 'GEHEIM-3/4'),
    (s_c2, 1, 'to go – Vergangenheit?', 'unregelmäßig', 'GEHEIM-went'),
    (s_d1, 1, '10 % von 50?', 'durch 10', 'GEHEIM-5');
  insert into public.session_messages (session_id, role, content) values
    (s_c1, 'assistant', 'Erklärung 1'), (s_c2, 'assistant', 'Erklärung 2');
  insert into public.ledger (child_id, date, cents, kind, session_id) values
    (c1, current_date, 100, 'day', s_c1), (c2, current_date, 100, 'day', s_c2), (d1, current_date, 100, 'day', s_d1);
  insert into public.school_links (child_id, provider, status) values (c1, 'beste_schule', 'ok');

  insert into storage.objects (bucket_id, name, owner) values
    ('photos', fam_a || '/' || c1 || '/2026/11/' || s_c1 || '/material-1.jpg', c1),
    ('photos', fam_a || '/' || c2 || '/2026/11/' || s_c2 || '/material-1.jpg', c2),
    ('photos', fam_b || '/' || d1 || '/2026/11/' || s_d1 || '/material-1.jpg', d1);
  insert into public.session_photos (session_id, child_id, family_id, kind, storage_path, width, height, bytes, sha256, subject) values
    (s_c1, c1, fam_a, 'material', fam_a || '/' || c1 || '/2026/11/' || s_c1 || '/material-1.jpg', 10, 10, 10, 'x', 'Mathematik'),
    (s_c2, c2, fam_a, 'material', fam_a || '/' || c2 || '/2026/11/' || s_c2 || '/material-1.jpg', 10, 10, 10, 'y', 'Englisch');

  -- ================================================================ Kind 1
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  select count(*) into n from public.sessions;
  if n <> 1 then raise exception 'FAIL: Kind sieht % Einheiten statt 1', n; end if; checks := checks + 1;

  select count(*) into n from public.profiles;
  if n <> 1 then raise exception 'FAIL: Kind sieht % Profile statt 1', n; end if; checks := checks + 1;

  select count(*) into n from public.session_messages;
  if n <> 1 then raise exception 'FAIL: Kind sieht % Nachrichten statt 1', n; end if; checks := checks + 1;

  select count(*) into n from public.ledger;
  if n <> 1 then raise exception 'FAIL: Kind sieht % Buchungen statt 1', n; end if; checks := checks + 1;

  select count(*) into n from public.school_links;
  if n <> 0 then raise exception 'FAIL: Kind sieht school_links'; end if; checks := checks + 1;

  -- Musterlösung: direkte Spalte verboten
  begin
    execute 'select solution from public.session_tasks' into txt;
    raise exception 'FAIL: Kind konnte session_tasks.solution lesen';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  -- select * auf Tabelle ebenfalls verboten (enthält solution)
  begin
    execute 'select count(*) from (select * from public.session_tasks) t' into n;
    raise exception 'FAIL: Kind konnte select * auf session_tasks';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  -- View ohne solution funktioniert und zeigt nur eigene Aufgabe
  select count(*) into n from public.session_tasks_public;
  if n <> 1 then raise exception 'FAIL: View zeigt % Aufgaben statt 1', n; end if; checks := checks + 1;
  -- Eltern-RPC liefert dem Kind nichts
  select count(*) into n from public.parent_session_tasks(s_c1);
  if n <> 0 then raise exception 'FAIL: Kind bekam Lösungen über parent_session_tasks'; end if; checks := checks + 1;
  -- Buchungs-RPC für Kind gesperrt
  begin
    perform public.complete_session_and_book(s_c1, 'x', current_date, 100, 0);
    raise exception 'FAIL: Kind durfte complete_session_and_book aufrufen';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  -- Kinder schreiben nichts direkt
  -- Spitzname: Kind kann ihn nicht selbst setzen (Policy lässt nur Eltern zu)
  update public.profiles set nickname = 'Boss' where id = c1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: Kind konnte eigenen Spitznamen setzen'; end if; checks := checks + 1;
  begin
    insert into public.sessions (child_id, date, subject, struggle) values (c1, current_date, 'X', 'Y');
    raise exception 'FAIL: Kind durfte sessions einfügen';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    insert into public.ledger (child_id, cents, kind, created_by) values (c1, 500, 'correction', c1);
    raise exception 'FAIL: Kind durfte Buchung einfügen';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    update public.sessions set status = 'completed' where id = s_c1;
    raise exception 'FAIL: Kind durfte sessions ändern';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    delete from public.ledger;
    raise exception 'FAIL: Kind durfte ledger löschen';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    perform public.pay_out(c1);
    raise exception 'FAIL: Kind durfte auszahlen';
  exception when insufficient_privilege then checks := checks + 1;
  end;

  -- Storage: nur eigene Fotos, keine der Geschwisterkind
  select count(*) into n from storage.objects where bucket_id = 'photos';
  if n <> 1 then raise exception 'FAIL: Kind sieht % Fotos statt 1', n; end if; checks := checks + 1;
  select count(*) into n from storage.objects where bucket_id = 'photos' and name like fam_a || '/' || c2 || '/%';
  if n <> 0 then raise exception 'FAIL: Kind sieht Fotos der Geschwisterkind'; end if; checks := checks + 1;
  select count(*) into n from public.session_photos;
  if n <> 1 then raise exception 'FAIL: Kind sieht % Fotozeilen statt 1', n; end if; checks := checks + 1;
  -- Löschen/Ändern eigener Fotos geht nicht
  begin
    delete from storage.objects where bucket_id = 'photos';
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'FAIL: Kind konnte % Fotos löschen', n; end if;
  exception when insufficient_privilege or raise_exception then
    get stacked diagnostics txt = message_text;
    if txt like 'FAIL:%' then raise exception '%', txt; end if;
  end; checks := checks + 1;
  begin
    update storage.objects set name = name || '.x' where bucket_id = 'photos';
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'FAIL: Kind konnte % Fotos umbenennen', n; end if;
  exception when insufficient_privilege then null;
  end; checks := checks + 1;
  -- Upload nur in eigenen Ordner
  begin
    insert into storage.objects (bucket_id, name, owner)
    values ('photos', fam_a || '/' || c2 || '/2026/11/x/material-9.jpg', c1);
    raise exception 'FAIL: Kind konnte in den Ordner der Geschwisterkind hochladen';
  exception when insufficient_privilege or check_violation then checks := checks + 1;
  end;
  -- Auch in den eigenen Ordner nicht direkt: Uploads nur über signierte URLs (Sicherheitsreview 2026-12-01)
  begin
    insert into storage.objects (bucket_id, name, owner)
    values ('photos', fam_a || '/' || c1 || '/2026/11/' || s_c1 || '/material-2.jpg', c1);
    raise exception 'FAIL: Kind konnte direkt in den eigenen Ordner hochladen';
  exception when insufficient_privilege or check_violation then checks := checks + 1;
  end;

  execute 'reset role';

  -- ================================================================ Elternteil A
  perform set_config('request.jwt.claims', json_build_object('sub', p_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  select count(*) into n from public.sessions;
  if n <> 2 then raise exception 'FAIL: Eltern sehen % Einheiten statt 2', n; end if; checks := checks + 1;
  select count(*) into n from public.profiles;
  if n <> 3 then raise exception 'FAIL: Eltern sehen % Profile statt 3', n; end if; checks := checks + 1;
  select count(*) into n from public.sessions where child_id = d1;
  if n <> 0 then raise exception 'FAIL: Eltern sehen fremde Familie'; end if; checks := checks + 1;
  select count(*) into n from public.school_links;
  if n <> 1 then raise exception 'FAIL: Eltern sehen school_links nicht'; end if; checks := checks + 1;

  select solution into txt from public.parent_session_tasks(s_c1);
  if txt is distinct from 'GEHEIM-3/4' then raise exception 'FAIL: Eltern bekommen Lösung nicht'; end if; checks := checks + 1;
  select count(*) into n from public.parent_session_tasks(s_d1);
  if n <> 0 then raise exception 'FAIL: Eltern bekommen Lösungen fremder Familie'; end if; checks := checks + 1;

  select count(*) into n from storage.objects where bucket_id = 'photos';
  if n <> 2 then raise exception 'FAIL: Eltern sehen % Fotos statt 2', n; end if; checks := checks + 1;
  begin
    delete from storage.objects where bucket_id = 'photos';
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'FAIL: Eltern konnten % Fotos löschen', n; end if;
  exception when insufficient_privilege or raise_exception then
    get stacked diagnostics txt = message_text;
    if txt like 'FAIL:%' then raise exception '%', txt; end if;
  end; checks := checks + 1;
  begin
    insert into storage.objects (bucket_id, name, owner)
    values ('photos', fam_a || '/' || c1 || '/2026/11/x/material-9.jpg', p_a);
    raise exception 'FAIL: Eltern konnten Fotos hochladen';
  exception when insufficient_privilege or check_violation then checks := checks + 1;
  end;

  insert into public.ledger (child_id, cents, kind, created_by, note) values (c1, -50, 'payout', p_a, 'Test');
  checks := checks + 1;
  begin
    insert into public.ledger (child_id, cents, kind, created_by) values (d1, -50, 'payout', p_a);
    raise exception 'FAIL: Eltern durften fremdes Kind buchen';
  exception when insufficient_privilege or check_violation then checks := checks + 1;
  end;
  begin
    insert into public.ledger (child_id, cents, kind, created_by) values (c1, 100, 'day', p_a);
    raise exception 'FAIL: Eltern durften day buchen';
  exception when insufficient_privilege or check_violation then checks := checks + 1;
  end;
  select public.pay_out(c2) into n;
  if n <> 100 then raise exception 'FAIL: pay_out zahlte % statt 100', n; end if; checks := checks + 1;
  select balance_cents into n from public.balances where child_id = c2;
  if n <> 0 then raise exception 'FAIL: Kontostand nach Auszahlung %', n; end if; checks := checks + 1;
  begin
    perform public.pay_out(d1);
    raise exception 'FAIL: Eltern durften fremdes Kind auszahlen';
  exception when insufficient_privilege then checks := checks + 1;
  end;

  update public.profiles set display_name = 'Kind Eins' where id = c1;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: Eltern konnten Kind nicht umbenennen'; end if; checks := checks + 1;
  update public.profiles set nickname = 'Eins' where id = c1;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: Eltern konnten Spitznamen nicht setzen'; end if; checks := checks + 1;
  update public.profiles set nickname = 'X' where id = d1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: Eltern konnten Spitznamen eines fremden Kindes setzen'; end if; checks := checks + 1;
  begin
    update public.profiles set role = 'parent' where id = c1;
    raise exception 'FAIL: Eltern konnten Rolle ändern';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  update public.profiles set display_name = 'X' where id = d1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: Eltern konnten fremdes Kind ändern'; end if; checks := checks + 1;
  begin
    delete from public.sessions;
    raise exception 'FAIL: Eltern durften sessions löschen';
  exception when insufficient_privilege then checks := checks + 1;
  end;

  execute 'reset role';

  -- ================================================================ anon
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  begin
    select count(*) into n from public.sessions;
    raise exception 'FAIL: anon konnte sessions lesen';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    select count(*) into n from public.balances;
    raise exception 'FAIL: anon konnte balances lesen';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  select count(*) into n from storage.objects where bucket_id = 'photos';
  if n <> 0 then raise exception 'FAIL: anon sieht Fotos'; end if; checks := checks + 1;
  execute 'reset role';

  -- ================================================================ Idempotenz der Buchung (service_role)
  execute 'set local role service_role';
  perform public.complete_session_and_book(s_d1, 'Zusammenfassung', current_date + 1, 100, 200);
  perform public.complete_session_and_book(s_d1, 'Zusammenfassung', current_date + 1, 100, 200);
  execute 'reset role';
  select count(*) into n from public.ledger where child_id = d1 and date = current_date + 1;
  if n <> 2 then raise exception 'FAIL: Doppelbuchung – % Zeilen statt 2 (day + bonus)', n; end if; checks := checks + 1;
  select count(*) into n from public.ledger where child_id = d1 and date = current_date and kind = 'day';
  if n <> 1 then raise exception 'FAIL: day-Unique verletzt'; end if; checks := checks + 1;

  -- ================================================================ Phase 2: beste.schule
  insert into public.school_free_days (child_id, date, source) values
    (c1, current_date + 30, 'beste_schule'), (c2, current_date + 30, 'beste_schule'), (d1, current_date + 30, 'beste_schule');
  insert into public.school_events (child_id, kind, subject, date, external_id, source) values
    (c1, 'exam', 'Mathematik', current_date + 3, 'x1', 'beste_schule'),
    (c2, 'exam', 'Chemie', current_date + 3, 'x2', 'beste_schule'),
    (d1, 'exam', 'Physik', current_date + 3, 'x3', 'beste_schule');
  insert into public.lessons (child_id, date, period, subject, source) values
    (c1, current_date, 1, 'Mathematik', 'beste_schule'), (c2, current_date, 1, 'Chemie', 'beste_schule');

  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.school_free_days;
  if n <> 1 then raise exception 'FAIL: Kind sieht % schulfreie Tage statt 1', n; end if; checks := checks + 1;
  select count(*) into n from public.school_events;
  if n <> 1 then raise exception 'FAIL: Kind sieht % Termine statt 1 (keine der Geschwisterkind)', n; end if; checks := checks + 1;
  select count(*) into n from public.lessons;
  if n <> 1 then raise exception 'FAIL: Kind sieht % Stunden statt 1', n; end if; checks := checks + 1;
  select count(*) into n from public.school_links;
  if n <> 0 then raise exception 'FAIL: Kind sieht school_links'; end if; checks := checks + 1;
  begin
    insert into public.school_free_days (child_id, date, source) values (c1, current_date + 31, 'x');
    raise exception 'FAIL: Kind konnte schulfreie Tage schreiben';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    update public.school_events set active = false;
    raise exception 'FAIL: Kind konnte Termine ändern';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    select vault_secret_id into txt from public.school_links limit 1;
    raise exception 'FAIL: vault_secret_id lesbar';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub', p_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.school_free_days;
  if n <> 2 then raise exception 'FAIL: Eltern sehen % schulfreie Tage statt 2', n; end if; checks := checks + 1;
  select count(*) into n from public.school_events;
  if n <> 2 then raise exception 'FAIL: Eltern sehen % Termine statt 2', n; end if; checks := checks + 1;
  execute 'reset role';

  -- ================================================================ Rechte pro Kind (SPEC-belohnungen 1, 2)
  -- Elternteil A2: sieht alle Kinder der Familie, verwaltet aber nur Kind 1. Hauptkonto ist Elternteil A.
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
  values (p_a2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_a2::text || '@rls-test.invalid', '', now(), now(), now());
  insert into public.profiles (id, family_id, role, display_name) values (p_a2, fam_a, 'parent', 'Eltern A2');
  update public.profiles set is_owner = true where id in (p_a, p_b);
  insert into public.child_managers (child_id, parent_id) values (c1, p_a2);
  -- Trigger: neue Kinder bekommen Optionen (alles aus) und alle Eltern als Verwalter; neue Eltern verwalten niemanden
  select count(*) into n from public.child_settings where child_id in (c1, c2) and not money_enabled and not stars_enabled;
  if n <> 2 then raise exception 'FAIL: Optionen für neue Kinder fehlen oder sind nicht aus (%)', n; end if; checks := checks + 1;
  select count(*) into n from public.child_managers where parent_id = p_a and child_id in (c1, c2) and active;
  if n <> 2 then raise exception 'FAIL: Eltern A verwaltet % statt 2 Kinder', n; end if; checks := checks + 1;
  select count(*) into n from public.child_managers where parent_id = p_a2;
  if n <> 1 then raise exception 'FAIL: Eltern A2 hat % Zuordnungen statt 1', n; end if; checks := checks + 1;
  -- nur ein Hauptkonto pro Familie
  begin
    update public.profiles set is_owner = true where id = p_a2;
    raise exception 'FAIL: zweites Hauptkonto möglich';
  exception when unique_violation then checks := checks + 1;
  end;
  -- Kinder können kein Hauptkonto sein
  begin
    update public.profiles set is_owner = true where id = d1;
    raise exception 'FAIL: Kind als Hauptkonto möglich';
  exception when check_violation or unique_violation then checks := checks + 1;
  end;
  -- Buchung für Kind 2, damit Auszahlen etwas zu tun hätte
  insert into public.ledger (child_id, date, cents, kind, note) values (c2, current_date, 300, 'correction', 'Test');

  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  -- sieht weiterhin alle Kinder, Einheiten und Optionen der Familie
  select count(*) into n from public.profiles where role = 'child';
  if n <> 2 then raise exception 'FAIL: Eltern A2 sieht % Kinder statt 2', n; end if; checks := checks + 1;
  select count(*) into n from public.sessions;
  if n <> 2 then raise exception 'FAIL: Eltern A2 sieht % Einheiten statt 2', n; end if; checks := checks + 1;
  select count(*) into n from public.child_settings;
  if n <> 2 then raise exception 'FAIL: Eltern A2 sieht % Optionen statt 2', n; end if; checks := checks + 1;
  select count(*) into n from public.child_managers;
  if n < 3 then raise exception 'FAIL: Eltern A2 sieht die Zuordnungen nicht (%)', n; end if; checks := checks + 1;
  -- verwaltetes Kind 1: Optionen und Klasse änderbar
  update public.child_settings set money_enabled = true where child_id = c1;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: Eltern A2 konnte Optionen von Kind 1 nicht ändern'; end if; checks := checks + 1;
  update public.profiles set grade = 7 where id = c1;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: Eltern A2 konnte Klasse von Kind 1 nicht ändern'; end if; checks := checks + 1;
  -- nicht verwaltetes Kind 2: Optionen, Klasse, Auszahlen, Korrekturbuchung gesperrt
  update public.child_settings set money_enabled = true where child_id = c2;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: Eltern A2 konnte Optionen von Kind 2 ändern'; end if; checks := checks + 1;
  update public.profiles set grade = 9 where id = c2;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: Eltern A2 konnte Klasse von Kind 2 ändern'; end if; checks := checks + 1;
  begin
    perform public.pay_out(c2);
    raise exception 'FAIL: Eltern A2 konnte für Kind 2 auszahlen';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    insert into public.ledger (child_id, cents, kind, created_by) values (c2, -100, 'correction', p_a2);
    raise exception 'FAIL: Eltern A2 durfte für Kind 2 buchen';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  -- familienweite Einstellungen nur das Hauptkonto
  update public.family_settings set cents_per_day = 999 where family_id = fam_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: Nicht-Hauptkonto konnte Familieneinstellungen ändern'; end if; checks := checks + 1;
  -- Zuordnung nicht direkt schreibbar (nur über Edge Function)
  begin
    insert into public.child_managers (child_id, parent_id) values (c2, p_a2);
    raise exception 'FAIL: Eltern A2 konnte sich selbst Kind 2 zuordnen';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    update public.child_managers set active = true where child_id = c2;
    raise exception 'FAIL: Zuordnung direkt änderbar';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  -- Hauptkonto-Flag und Protokollfelder nicht selbst setzbar
  begin
    update public.profiles set is_owner = true where id = p_a2;
    raise exception 'FAIL: Elternteil konnte sich zum Hauptkonto machen';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    update public.child_settings set updated_by = p_a where child_id = c1;
    raise exception 'FAIL: updated_by direkt änderbar';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  select updated_by into txt from public.child_settings where child_id = c1;
  if txt is distinct from p_a2::text then raise exception 'FAIL: updated_by nicht protokolliert (%)', txt; end if; checks := checks + 1;

  -- Hauptkonto: familienweite Werte änderbar, Optionen der verwalteten Kinder auch
  perform set_config('request.jwt.claims', json_build_object('sub', p_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.family_settings set cents_per_day = 120 where family_id = fam_a;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: Hauptkonto konnte Familieneinstellungen nicht ändern'; end if; checks := checks + 1;
  update public.child_settings set stars_enabled = true where child_id = c2;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: Hauptkonto konnte Optionen von Kind 2 nicht ändern'; end if; checks := checks + 1;
  -- fremde Familie: weder sehen noch ändern
  select count(*) into n from public.child_settings where child_id = d1;
  if n <> 0 then raise exception 'FAIL: fremde Optionen sichtbar'; end if; checks := checks + 1;
  update public.child_settings set money_enabled = true where child_id = d1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: fremde Optionen änderbar'; end if; checks := checks + 1;
  execute 'reset role';

  -- Kind: sieht eigene Optionen, kann sie nicht ändern, sieht keine Zuordnungen
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.child_settings;
  if n <> 1 then raise exception 'FAIL: Kind sieht % Optionen statt 1', n; end if; checks := checks + 1;
  update public.child_settings set money_enabled = false where child_id = c1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: Kind konnte eigene Optionen ändern'; end if; checks := checks + 1;
  select count(*) into n from public.child_managers;
  if n <> 0 then raise exception 'FAIL: Kind sieht Zuordnungen'; end if; checks := checks + 1;
  execute 'reset role';

  -- ================================================================ Sterne und Wunschliste (SPEC-belohnungen 3)
  -- Kind 1: Sterne an, 50 Sterne; Kind 2: Sterne aus. Elternteil A2 verwaltet nur Kind 1.
  update public.child_settings set stars_enabled = (child_id = c1) where child_id in (c1, c2);
  insert into public.star_ledger (child_id, date, stars, kind) values (c1, current_date - 1, 50, 'unit');
  insert into public.wishes (id, child_id, title, stars, created_by) values
    (w_c1, c1, 'Kinoabend', 30, p_a), (w_c1_big, c1, 'Großer Wunsch', 100, p_a), (w_c2, c2, 'Eis', 10, p_a);
  -- einmal pro Tag: zweite Tagesbuchung derselben Art scheitert
  begin
    insert into public.star_ledger (child_id, date, stars, kind) values (c1, current_date - 1, 10, 'unit');
    raise exception 'FAIL: zweite unit-Buchung am selben Tag möglich';
  exception when unique_violation then checks := checks + 1;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.wishes (child_id, title, stars, created_by) values (c1, 'Ausflug', 40, p_a2);
  checks := checks + 1;
  begin
    insert into public.wishes (child_id, title, stars, created_by) values (c2, 'Fremd', 5, p_a2);
    raise exception 'FAIL: Wunsch für nicht verwaltetes Kind angelegt';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  update public.wishes set stars = 1 where id = w_c2;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: Wunsch eines nicht verwalteten Kindes geändert'; end if; checks := checks + 1;
  select count(*) into n from public.wishes where child_id = c2;
  if n <> 1 then raise exception 'FAIL: Elternteil sieht Wünsche des Geschwisterkinds nicht'; end if; checks := checks + 1;
  begin
    insert into public.wishes (child_id, title, stars, created_by) values (c1, 'Zu teuer', 10001, p_a2);
    raise exception 'FAIL: Sternepreis über 10.000 erlaubt';
  exception when check_violation then checks := checks + 1;
  end;
  begin
    insert into public.star_ledger (child_id, date, stars, kind) values (c1, current_date, 999, 'correction');
    raise exception 'FAIL: Eltern buchen Sterne direkt';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    perform public.book_stars(c1, null, current_date, current_date, 10, 0, 0);
    raise exception 'FAIL: book_stars für Nutzer aufrufbar';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    delete from public.wishes where id = w_c1;
    raise exception 'FAIL: Wunsch löschbar';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';

  -- Kind 2 (Sterne aus) sieht keine Wünsche und Sterne, auch nicht die eigenen
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.wishes;
  if n <> 0 then raise exception 'FAIL: Kind ohne Sterne sieht Wünsche'; end if; checks := checks + 1;
  begin
    perform public.redeem_wish(w_c2);
    raise exception 'FAIL: Kind ohne Sterne kann einlösen';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';

  -- Kind 1: einlösen, doppelt einlösen, zu teuer, fremd, zurückziehen (idempotent)
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.wishes;
  if n <> 3 then raise exception 'FAIL: Kind 1 sieht % Wünsche statt 3', n; end if; checks := checks + 1;
  begin
    insert into public.wishes (child_id, title, stars, created_by) values (c1, 'Selbst', 1, c1);
    raise exception 'FAIL: Kind legt Wunsch an';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  r1 := public.redeem_wish(w_c1);
  select stars into n from public.star_balances;
  if n <> 20 then raise exception 'FAIL: nach Einlösen % Sterne statt 20', n; end if; checks := checks + 1;
  begin
    perform public.redeem_wish(w_c1);
    raise exception 'FAIL: derselbe Wunsch doppelt eingelöst';
  exception when no_data_found then checks := checks + 1;
  end;
  begin
    perform public.redeem_wish(w_c1_big);
    raise exception 'FAIL: zu teurer Wunsch eingelöst';
  exception when raise_exception then checks := checks + 1;
  end;
  begin
    perform public.redeem_wish(w_c2);
    raise exception 'FAIL: Wunsch des Geschwisterkinds eingelöst';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  txt := public.cancel_redemption(r1);
  txt := public.cancel_redemption(r1);
  select stars into n from public.star_balances;
  if n <> 50 or txt <> 'cancelled' then raise exception 'FAIL: Zurückziehen nicht idempotent (% Sterne, %)', n, txt; end if; checks := checks + 1;
  r1 := public.redeem_wish(w_c1);
  execute 'reset role';

  -- Elternteil A2 lehnt ab (Sterne zurück), dann bestätigt es eine neue Einlösung (Sterne bleiben weg)
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  txt := public.decide_redemption(r1, false, 'Diese Woche leider nicht');
  txt := public.decide_redemption(r1, true, null);  -- schon entschieden: bleibt abgelehnt
  if txt <> 'declined' then raise exception 'FAIL: Entscheidung überschrieben (%)', txt; end if; checks := checks + 1;
  execute 'reset role';
  select sum(stars) into n from public.star_ledger where child_id = c1;
  if n <> 50 then raise exception 'FAIL: nach Ablehnen % Sterne statt 50', n; end if; checks := checks + 1;
  select count(*) into n from public.star_ledger where redemption_id = r1 and kind = 'redeem_cancel';
  if n <> 1 then raise exception 'FAIL: % Gegenbuchungen statt 1', n; end if; checks := checks + 1;
  select note into txt from public.wish_redemptions where id = r1;
  if txt is distinct from 'Diese Woche leider nicht' then raise exception 'FAIL: Satz der Eltern fehlt'; end if; checks := checks + 1;

  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r1 := public.redeem_wish(w_c1);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  txt := public.decide_redemption(r1, true, null);
  execute 'reset role';
  select sum(stars) into n from public.star_ledger where child_id = c1;
  if n <> 20 or txt <> 'approved' then raise exception 'FAIL: nach Bestätigen % Sterne statt 20 (%)', n, txt; end if; checks := checks + 1;

  -- Nicht verwaltendes Elternteil kann nicht entscheiden; Geschwisterkind-Einlösung
  update public.child_settings set stars_enabled = true where child_id = c2;
  insert into public.star_ledger (child_id, date, stars, kind) values (c2, current_date - 1, 10, 'unit');
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r2 := public.redeem_wish(w_c2);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.decide_redemption(r2, true, null);
    raise exception 'FAIL: nicht verwaltendes Elternteil entscheidet';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  -- fremde Familie sieht nichts
  perform set_config('request.jwt.claims', json_build_object('sub', p_b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.wishes;
  if n <> 0 then raise exception 'FAIL: fremde Familie sieht Wünsche'; end if; checks := checks + 1;
  select count(*) into n from public.star_ledger;
  if n <> 0 then raise exception 'FAIL: fremde Familie sieht Sterne'; end if; checks := checks + 1;
  begin
    perform public.decide_redemption(r2, false, null);
    raise exception 'FAIL: fremde Familie entscheidet';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';

  -- ================================================================ Reaktionen (SPEC-belohnungen 4)
  update public.sessions set status = 'completed' where id in (s_c1, s_c2);
  insert into public.sessions (id, child_id, date, subject, struggle) values (s_open, c1, current_date, 'Deutsch', 'Komma');
  -- Elternteil A2 verwaltet Kind 2 nicht, darf aber reagieren
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.reactions (session_id, parent_id, emoji, message) values (s_c2, p_a2, '💪', '  Stark!  ');
  checks := checks + 1;
  select child_id::text || '|' || coalesce(message, '') into txt from public.reactions where session_id = s_c2;
  if txt <> c2::text || '|Stark!' then raise exception 'FAIL: child_id/Text nicht aus der Einheit übernommen (%)', txt; end if; checks := checks + 1;
  begin
    insert into public.reactions (session_id, parent_id, emoji) values (s_c2, p_a2, '🎉');
    raise exception 'FAIL: zweite Reaktion desselben Elternteils';
  exception when unique_violation then checks := checks + 1;
  end;
  begin
    insert into public.reactions (session_id, parent_id, emoji) values (s_c1, p_a, '🎉');
    raise exception 'FAIL: Reaktion im Namen eines anderen Elternteils';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    insert into public.reactions (session_id, parent_id, emoji) values (s_open, p_a2, '🎉');
    raise exception 'FAIL: Reaktion auf nicht abgeschlossene Einheit';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    insert into public.reactions (session_id, parent_id, emoji) values (s_c1, p_a2, '💩');
    raise exception 'FAIL: freies Emoji erlaubt';
  exception when check_violation then checks := checks + 1;
  end;
  begin
    insert into public.reactions (session_id, parent_id, emoji, message) values (s_c1, p_a2, '🎉', repeat('x', 141));
    raise exception 'FAIL: Text über 140 Zeichen';
  exception when check_violation then checks := checks + 1;
  end;
  execute 'reset role';
  insert into public.reactions (id, session_id, parent_id, emoji) values (re_pa, s_c1, p_a, '⭐');

  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.reactions set emoji = '👏' where id = re_pa;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: fremde Reaktion geändert'; end if; checks := checks + 1;
  select count(*) into n from public.reactions;
  if n <> 2 then raise exception 'FAIL: Elternteil sieht % Reaktionen statt 2', n; end if; checks := checks + 1;
  execute 'reset role';

  -- Kind 2: sieht seine Reaktion mit Namen, markiert gesehen; Änderung macht sie wieder neu
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select parent_name || ':' || emoji into txt from public.my_reactions() limit 1;
  if txt <> 'Eltern A2:💪' then raise exception 'FAIL: my_reactions liefert %', txt; end if; checks := checks + 1;
  select count(*) into n from public.reactions;
  if n <> 1 then raise exception 'FAIL: Kind 2 sieht % Reaktionen statt 1', n; end if; checks := checks + 1;
  begin
    insert into public.reactions (session_id, parent_id, emoji) values (s_c2, c2, '🎉');
    raise exception 'FAIL: Kind reagiert selbst';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  update public.reactions set emoji = '🎉' where session_id = s_c2;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: Kind ändert Reaktion'; end if; checks := checks + 1;
  select public.mark_reactions_seen(array[re_pa, (select id from public.reactions where session_id = s_c2)]) into n;
  if n <> 1 then raise exception 'FAIL: % statt 1 als gesehen markiert (fremde mitgezählt?)', n; end if; checks := checks + 1;
  execute 'reset role';
  select count(*) into n from public.reactions where id = re_pa and seen_at is not null;
  if n <> 0 then raise exception 'FAIL: Reaktion eines anderen Kindes als gesehen markiert'; end if; checks := checks + 1;
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.reactions set message = 'Noch stärker!' where session_id = s_c2;
  execute 'reset role';
  select count(*) into n from public.reactions where session_id = s_c2 and seen_at is null;
  if n <> 1 then raise exception 'FAIL: geänderte Reaktion nicht wieder neu'; end if; checks := checks + 1;

  -- fremde Familie: nichts sehen, nicht reagieren
  perform set_config('request.jwt.claims', json_build_object('sub', p_b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.reactions;
  if n <> 0 then raise exception 'FAIL: fremde Familie sieht Reaktionen'; end if; checks := checks + 1;
  begin
    insert into public.reactions (session_id, parent_id, emoji) values (s_c1, p_b, '🎉');
    raise exception 'FAIL: fremde Familie reagiert';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';

  -- ================================================================ Blitzrunde (SPEC-belohnungen 5)
  insert into public.blitz_runs (id, child_id, date, total, task_ids, questions)
  values (b_c1, c1, current_date, 1, array[gen_random_uuid()], '[{"question":"Q","options":["a","b","c","d"],"correct":2}]');
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.blitz_runs where id = b_c1;
  if n <> 1 then raise exception 'FAIL: Kind sieht eigene Blitzrunde nicht'; end if; checks := checks + 1;
  begin
    execute 'select questions from public.blitz_runs' into txt;
    raise exception 'FAIL: Kind liest gespeicherte Antworten der Blitzrunde direkt';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    insert into public.blitz_runs (child_id, date, total, task_ids, questions) values (c1, current_date, 1, '{}', '[]');
    raise exception 'FAIL: Kind legt Blitzrunde direkt an';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    update public.blitz_runs set correct = 5 where id = b_c1;
    raise exception 'FAIL: Kind ändert Ergebnis';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    perform public.book_blitz_stars(c1, current_date, 100);
    raise exception 'FAIL: Kind bucht Blitz-Sterne';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.blitz_runs;
  if n <> 0 then raise exception 'FAIL: Geschwisterkind sieht fremde Blitzrunde'; end if; checks := checks + 1;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.blitz_runs;
  if n <> 1 then raise exception 'FAIL: Eltern sehen die Blitzrunde nicht'; end if; checks := checks + 1;
  execute 'reset role';
  -- Blitz-Sterne höchstens einmal pro Tag
  select public.book_blitz_stars(c1, current_date, 6) + public.book_blitz_stars(c1, current_date, 8) into n;
  if n <> 6 then raise exception 'FAIL: Blitz-Sterne zweimal am Tag gebucht (%)', n; end if; checks := checks + 1;

  -- ================================================================ Ausführliche Hilfe (task_help)
  insert into public.task_help (id, child_id, session_id, task_idx, date, subject, topic, reason, check_question, check_solution)
  values (th_c1, c1, s_c1, 1, current_date, 'Mathe', 'Brüche kürzen', 'button', 'Kürze 6/8', '3/4');
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.task_help;
  if n <> 0 then raise exception 'FAIL: Kind liest Hilfe-Verlauf samt Prüflösung direkt'; end if; checks := checks + 1;
  begin
    insert into public.task_help (child_id, session_id, task_idx, date, subject, reason) values (c1, s_c1, 2, current_date, 'Mathe', 'button');
    raise exception 'FAIL: Kind legt Hilfe-Verlauf direkt an';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    update public.task_help set status = 'understood' where id = th_c1;
    raise exception 'FAIL: Kind ändert Hilfe-Verlauf';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.task_help where id = th_c1;
  if n <> 1 then raise exception 'FAIL: Eltern sehen „Hier hängt’s gerade“ nicht'; end if; checks := checks + 1;
  begin
    update public.task_help set status = 'understood' where id = th_c1;
    raise exception 'FAIL: Eltern ändern Hilfe-Verlauf';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.task_help;
  if n <> 0 then raise exception 'FAIL: fremde Familie sieht Hilfe-Verlauf'; end if; checks := checks + 1;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.task_help;
  if n <> 0 then raise exception 'FAIL: Geschwisterkind sieht Hilfe-Verlauf'; end if; checks := checks + 1;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  begin
    execute 'set local role anon';
    select count(*) into n from public.task_help;
    raise exception 'FAIL: anon liest task_help';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';

  -- ================================================================ E-Mail-Benachrichtigung (notify_recipients, notification_log)
  perform set_config('request.jwt.claims', json_build_object('sub', p_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.notify_recipients (child_id, emails) values (c1, array['eltern-a@example.com', 'eltern-b@example.com']);
  select count(*) into n from public.notify_recipients where child_id = c1;
  if n <> 1 then raise exception 'FAIL: verwaltendes Elternteil kann Empfänger nicht eintragen'; end if; checks := checks + 1;
  begin
    update public.notify_recipients set emails = array['kein-gueltiger-eintrag'] where child_id = c1;
    raise exception 'FAIL: ungültige E-Mail-Adresse gespeichert';
  exception when check_violation then checks := checks + 1;
  end;
  begin
    update public.notify_recipients set emails = array['a@example.com','b@example.com','c@example.com','d@example.com','e@example.com','f@example.com'] where child_id = c1;
    raise exception 'FAIL: mehr als 5 Empfänger gespeichert';
  exception when check_violation then checks := checks + 1;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    insert into public.notify_recipients (child_id, emails) values (c2, array['x@example.com']);
    raise exception 'FAIL: nicht verwaltendes Elternteil trägt Empfänger ein';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.notify_recipients;
  if n <> 0 then raise exception 'FAIL: Kind liest die E-Mail-Adressen der Eltern'; end if; checks := checks + 1;
  begin
    update public.notify_recipients set emails = array['kind@example.com'] where child_id = c1;
    select count(*) into n from public.notify_recipients;
    execute 'reset role';
    select count(*) into n from public.notify_recipients where 'kind@example.com' = any(emails);
    if n <> 0 then raise exception 'FAIL: Kind ändert Empfänger'; end if;
    checks := checks + 1;
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.notify_recipients;
  if n <> 0 then raise exception 'FAIL: fremde Familie sieht Empfänger'; end if; checks := checks + 1;
  execute 'reset role';
  insert into public.notification_log (child_id, session_id, kind, dedupe_key, recipients, ok) values (c1, s_c1, 'parents', 'test:' || s_c1, 2, true);
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.notification_log;
  if n <> 0 then raise exception 'FAIL: Kind sieht Benachrichtigungen an die Eltern'; end if; checks := checks + 1;
  begin
    insert into public.notification_log (child_id, kind, dedupe_key) values (c1, 'sorge', 'x');
    raise exception 'FAIL: Kind schreibt ins Benachrichtigungsprotokoll';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.notification_log;
  if n <> 1 then raise exception 'FAIL: Eltern sehen das Benachrichtigungsprotokoll nicht'; end if; checks := checks + 1;
  execute 'reset role';

  -- ================================================================ E-Mail ja/nein pro Elternkonto (notify_optin)
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  -- auch ohne „verwaltet“ darf ein Elternteil die E-Mails für jedes Kind der Familie für sich einschalten
  insert into public.notify_optin (parent_id, child_id, enabled) values (p_a2, c2, true);
  select count(*) into n from public.notify_optin where parent_id = p_a2 and child_id = c2 and enabled;
  if n <> 1 then raise exception 'FAIL: Elternteil kann E-Mails für sich nicht einschalten'; end if; checks := checks + 1;
  begin
    insert into public.notify_optin (parent_id, child_id, enabled) values (p_a, c1, true);
    raise exception 'FAIL: Elternteil schaltet E-Mails für ein anderes Elternteil ein';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    insert into public.notify_optin (parent_id, child_id, enabled) values (p_a2, d1, true);
    raise exception 'FAIL: E-Mails für ein Kind einer fremden Familie eingeschaltet';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.notify_optin;
  if n <> 0 then raise exception 'FAIL: Elternteil sieht die Einstellung eines anderen Elternteils'; end if; checks := checks + 1;
  update public.notify_optin set enabled = false where parent_id = p_a2;
  execute 'reset role';
  select count(*) into n from public.notify_optin where parent_id = p_a2 and enabled;
  if n <> 1 then raise exception 'FAIL: Elternteil schaltet E-Mails eines anderen aus'; end if; checks := checks + 1;
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.notify_optin;
  if n <> 0 then raise exception 'FAIL: Kind sieht E-Mail-Einstellungen'; end if; checks := checks + 1;
  execute 'reset role';

  -- ================================================================ Teamziel und Gestaltung (SPEC-belohnungen 6, 7)
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    update public.profiles set theme = 'neon' where id = c1;
    raise exception 'FAIL: Kind setzt Farbschema direkt (an der Freischaltung vorbei)';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.family_settings set team_goal_enabled = true where family_id = fam_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: Nicht-Hauptkonto schaltet Teamziel'; end if; checks := checks + 1;
  begin
    update public.profiles set avatar = '🦊' where id = c1;
    raise exception 'FAIL: Eltern setzen Profil-Emoji direkt';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.family_settings set team_goal_enabled = true, team_goal_units = 8, team_goal_reward = 'Pizzaabend' where family_id = fam_a;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: Hauptkonto kann Teamziel nicht einstellen'; end if; checks := checks + 1;
  begin
    update public.family_settings set team_goal_reward = repeat('x', 81) where family_id = fam_a;
    raise exception 'FAIL: Belohnung über 80 Zeichen';
  exception when check_violation then checks := checks + 1;
  end;
  execute 'reset role';

  -- KI-Kosten (Preistabelle, Monatsbudget): nur das Hauptkonto ändert, Werte werden geprüft
  if (select monthly_ai_budget_usd from public.family_settings where family_id = fam_a) <> 20
     or (select ai_price_table #>> '{models,claude-haiku-5-5,long_above}' from public.family_settings where family_id = fam_a) <> '100000' then
    raise exception 'FAIL: Standard für Budget/Preistabelle fehlt';
  end if; checks := checks + 1;
  perform set_config('request.jwt.claims', json_build_object('sub', p_a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.family_settings set monthly_ai_budget_usd = 15.5,
    ai_price_table = jsonb_set(ai_price_table, '{models,claude-sonnet-5-5,input}', '2.5') where family_id = fam_a;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: Hauptkonto kann KI-Kosten nicht ändern'; end if; checks := checks + 1;
  begin
    update public.family_settings set monthly_ai_budget_usd = 0 where family_id = fam_a;
    raise exception 'FAIL: Budget 0 gespeichert';
  exception when check_violation then checks := checks + 1;
  end;
  begin
    update public.family_settings set ai_price_table = '{"checked_on":"2026-12-05","models":{"claude-sonnet-5-5":{"input":"zwei","output":10}}}' where family_id = fam_a;
    raise exception 'FAIL: Preis als Text gespeichert';
  exception when check_violation then checks := checks + 1;
  end;
  begin
    update public.family_settings set ai_price_table = '{"checked_on":"2026-12-05","models":{"claude-haiku-5-5":{"input":0.1,"output":0.5,"long_above":100000}}}' where family_id = fam_a;
    raise exception 'FAIL: unvollständige Langprompt-Stufe gespeichert';
  exception when check_violation then checks := checks + 1;
  end;
  begin
    update public.family_settings set ai_price_table = '{"models":{}}' where family_id = fam_a;
    raise exception 'FAIL: Preistabelle ohne Stand gespeichert';
  exception when check_violation then checks := checks + 1;
  end;
  begin
    update public.family_settings set ai_price_table = '{"checked_on":"2026-12-05","models":{"claude-sonnet-5-5":{"output":10}}}' where family_id = fam_a;
    raise exception 'FAIL: Preis ohne Input gespeichert';
  exception when check_violation then checks := checks + 1;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.family_settings set monthly_ai_budget_usd = 999 where family_id = fam_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: Nicht-Hauptkonto ändert KI-Budget'; end if; checks := checks + 1;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.family_settings set monthly_ai_budget_usd = 999 where family_id = fam_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: Kind ändert KI-Budget'; end if; checks := checks + 1;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.family_settings set monthly_ai_budget_usd = 999 where family_id = fam_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: fremde Familie ändert KI-Budget'; end if; checks := checks + 1;
  execute 'reset role';
  if (select monthly_ai_budget_usd from public.family_settings where family_id = fam_a) <> 15.5 then
    raise exception 'FAIL: KI-Budget wurde von Unbefugten geändert';
  end if; checks := checks + 1;
  begin
    update public.profiles set theme = 'regenbogen' where id = c1;
    raise exception 'FAIL: unbekanntes Farbschema gespeichert';
  exception when check_violation then checks := checks + 1;
  end;

  -- Passwort-Prüfung nur für service_role (Edge Function)
  if has_function_privilege('authenticated', 'public.check_own_password(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.check_own_password(uuid, text)', 'execute') then
    raise exception 'FAIL: check_own_password für Nutzer ausführbar';
  end if; checks := checks + 1;
  if not has_function_privilege('service_role', 'public.check_own_password(uuid, text)', 'execute') then
    raise exception 'FAIL: service_role kann Passwort nicht prüfen';
  end if; checks := checks + 1;

  -- Token-Funktionen nur für service_role
  if has_function_privilege('authenticated', 'public.school_secret_read(uuid)', 'execute')
     or has_function_privilege('anon', 'public.school_secret_read(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.school_secret_store(text)', 'execute')
     or has_function_privilege('authenticated', 'public.check_school_cron_token(text)', 'execute') then
    raise exception 'FAIL: Token-Funktionen für Nutzer ausführbar';
  end if; checks := checks + 1;
  if not has_function_privilege('service_role', 'public.school_secret_read(uuid)', 'execute') then
    raise exception 'FAIL: service_role kann Token nicht lesen';
  end if; checks := checks + 1;
  -- Vault-Tabellen nicht für Nutzer lesbar
  if has_table_privilege('authenticated', 'vault.decrypted_secrets', 'select') or has_table_privilege('anon', 'vault.decrypted_secrets', 'select') then
    raise exception 'FAIL: Vault für Nutzer lesbar';
  end if; checks := checks + 1;

  -- ================================================================ Anders gelernt (other_learning)
  -- Buchen nur über book_other_learning (service_role), höchstens ein Eintrag pro Tag, nicht an einem Tag mit Einheit
  if has_function_privilege('authenticated', 'public.book_other_learning(uuid, date, text, text, int, date, int)', 'execute')
     or has_function_privilege('anon', 'public.book_other_learning(uuid, date, text, text, int, date, int)', 'execute') then
    raise exception 'FAIL: book_other_learning für Nutzer ausführbar';
  end if; checks := checks + 1;
  jb := public.book_other_learning(c1, current_date - 30, 'tutoring', 'Brüche multiplizieren geübt', 10, current_date - 30, 20);
  ol1 := (jb ->> 'id')::uuid;
  if ol1 is null or (jb ->> 'other')::int <> 10 or (jb ->> 'week_goal')::int <> 20 then
    raise exception 'FAIL: Eintrag nicht gebucht (%)', jb;
  end if; checks := checks + 1;
  begin
    perform public.book_other_learning(c1, current_date - 30, 'parents', 'Noch ein Eintrag heute', 10, current_date - 30, 0);
    raise exception 'FAIL: zweiter Eintrag am selben Tag';
  exception when sqlstate 'P0002' then checks := checks + 1;
  end;
  insert into public.sessions (child_id, date, subject, struggle, status) values (c1, current_date - 31, 'Deutsch', 'Kommas', 'completed');
  begin
    perform public.book_other_learning(c1, current_date - 31, 'exam', 'Für die Arbeit gelernt', 10, current_date - 31, 0);
    raise exception 'FAIL: Eintrag an einem Tag mit abgeschlossener Einheit';
  exception when sqlstate 'P0003' then checks := checks + 1;
  end;
  -- keine zweite Tagesbuchung (Einheit) an einem Tag mit „anders gelernt“
  begin
    insert into public.star_ledger (child_id, date, stars, kind) values (c1, current_date - 30, 10, 'unit');
    raise exception 'FAIL: doppelte Tagesbuchung';
  exception when unique_violation then checks := checks + 1;
  end;

  -- Kind 1: sieht den eigenen Eintrag, kann nichts direkt schreiben, ändern oder zurücknehmen
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.other_learning;
  if n <> 1 then raise exception 'FAIL: Kind sieht % eigene Einträge statt 1', n; end if; checks := checks + 1;
  begin
    insert into public.other_learning (child_id, date, kind, note) values (c1, current_date, 'other', 'Selbst eingetragen ohne Server');
    raise exception 'FAIL: Kind schreibt direkt in other_learning';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    update public.other_learning set note = 'geändert vom Kind' where id = ol1;
    raise exception 'FAIL: Kind ändert Eintrag';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    delete from public.other_learning where id = ol1;
    raise exception 'FAIL: Kind löscht Eintrag';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    perform public.revoke_other_learning(ol1);
    raise exception 'FAIL: Kind nimmt Eintrag zurück';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';

  -- Geschwisterkind und fremde Familie sehen nichts; fremde Eltern können nicht zurücknehmen
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.other_learning;
  if n <> 0 then raise exception 'FAIL: Geschwisterkind sieht fremde Einträge'; end if; checks := checks + 1;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.other_learning;
  if n <> 0 then raise exception 'FAIL: fremde Familie sieht Einträge'; end if; checks := checks + 1;
  begin
    perform public.revoke_other_learning(ol1);
    raise exception 'FAIL: fremde Familie nimmt zurück';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';

  -- Verwaltendes Elternteil nimmt zurück: Status revoked, Gegenbuchung über Tag + Wochenziel, idempotent
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.other_learning where child_id = c1;
  if n <> 1 then raise exception 'FAIL: Eltern sehen den Eintrag nicht'; end if; checks := checks + 1;
  txt := public.revoke_other_learning(ol1);
  txt := public.revoke_other_learning(ol1);
  if txt <> 'revoked' then raise exception 'FAIL: Zurücknehmen (%)', txt; end if; checks := checks + 1;
  execute 'reset role';
  select coalesce(sum(stars), 0) into n from public.star_ledger where other_learning_id = ol1;
  if n <> 0 then raise exception 'FAIL: nach Zurücknehmen bleiben % Aura', n; end if; checks := checks + 1;
  select count(*) into n from public.star_ledger where other_learning_id = ol1 and kind = 'other_revoke' and stars = -30;
  if n <> 1 then raise exception 'FAIL: % Gegenbuchungen statt 1', n; end if; checks := checks + 1;
  select count(*) into n from public.other_learning where id = ol1 and status = 'revoked' and revoked_by = p_a2;
  if n <> 1 then raise exception 'FAIL: Eintrag nicht als zurückgenommen markiert (nichts gelöscht)'; end if; checks := checks + 1;

  -- ================================================================ Aura-Regeln und Nachträge (star_ledger 'manual')
  if has_function_privilege('authenticated', 'public.book_manual_aura(uuid, uuid, date, int, text, boolean, date, int)', 'execute')
     or has_function_privilege('anon', 'public.book_manual_aura(uuid, uuid, date, int, text, boolean, date, int)', 'execute') then
    raise exception 'FAIL: book_manual_aura für Nutzer ausführbar';
  end if; checks := checks + 1;
  if has_column_privilege('authenticated', 'public.family_settings', 'stars_per_unit', 'update')
     or has_column_privilege('authenticated', 'public.family_settings', 'week_goal_days', 'update') then
    raise exception 'FAIL: Aura-Beträge direkt änderbar (nur über set_aura_rules)';
  end if; checks := checks + 1;
  begin
    perform public.book_manual_aura(c1, p_a2, current_date + 2, 10, 'Zukunft', false, current_date, 0);
    raise exception 'FAIL: Nachtrag in der Zukunft gebucht';
  exception when sqlstate 'P0004' then checks := checks + 1;
  end;
  -- Tag 40 zählt noch nicht: Lerntag wird angelegt; Tag 30 hat einen zurückgenommenen Eintrag des Kindes, Elternnachtrag geht trotzdem
  jb := public.book_manual_aura(c1, p_a2, current_date - 40, 25, 'Nachhilfe Mathe', true, current_date - 40, 0);
  r2 := (jb ->> 'id')::uuid;
  if jb ->> 'learn' <> 'added' then raise exception 'FAIL: Lerntag nicht angelegt (%)', jb; end if; checks := checks + 1;
  jb := public.book_manual_aura(c1, p_a2, current_date - 30, 5, 'Referat', true, current_date - 30, 0);
  if jb ->> 'learn' <> 'added' then raise exception 'FAIL: Nachtrag auf Tag mit zurückgenommenem Eintrag (%)', jb; end if; checks := checks + 1;
  jb := public.book_manual_aura(c1, p_a2, current_date - 31, 5, 'Referat', true, current_date - 31, 0);
  if jb ->> 'learn' <> 'already' then raise exception 'FAIL: Tag mit Einheit doppelt gezählt (%)', jb; end if; checks := checks + 1;
  begin
    insert into public.star_ledger (child_id, date, stars, kind, created_by) values (c1, current_date, 10, 'manual', p_a2);
    raise exception 'FAIL: Nachtrag ohne Grund';
  exception when check_violation then checks := checks + 1;
  end;

  -- Kind: sieht eigene Nachträge (Verlauf), kann weder buchen, Regeln ändern noch zurücknehmen
  update public.child_settings set stars_enabled = true where child_id = c1;
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.my_aura_history(100) h where h.kind = 'manual' and h.by_name is not null;
  if n <> 3 then raise exception 'FAIL: Kind sieht % Nachträge im Verlauf statt 3', n; end if; checks := checks + 1;
  begin
    insert into public.star_ledger (child_id, date, stars, kind, reason, created_by) values (c1, current_date, 10, 'manual', 'selbst', c1);
    raise exception 'FAIL: Kind bucht direkt';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    perform public.set_aura_rules(99, null, 5, 20, 2, 5);
    raise exception 'FAIL: Kind ändert Aura-Regeln';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    perform public.revoke_manual_aura(r2);
    raise exception 'FAIL: Kind nimmt Nachtrag zurück';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  perform public.mark_aura_seen();
  execute 'reset role';
  select count(*) into n from public.star_ledger where child_id = c1 and kind = 'manual' and seen_at is null;
  if n <> 0 then raise exception 'FAIL: Hinweise nicht als gesehen markiert'; end if; checks := checks + 1;

  -- Geschwisterkind sieht im Verlauf nichts davon; fremde Familie sieht nichts und kann nicht zurücknehmen
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.my_aura_history(100) h where h.kind = 'manual';
  if n <> 0 then raise exception 'FAIL: Geschwisterkind sieht fremde Nachträge'; end if; checks := checks + 1;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.star_ledger where kind = 'manual';
  if n <> 0 then raise exception 'FAIL: fremde Familie sieht Nachträge'; end if; checks := checks + 1;
  begin
    perform public.revoke_manual_aura(r2);
    raise exception 'FAIL: fremde Familie nimmt Nachtrag zurück';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';

  -- Verwaltendes Elternteil: ändert Regeln (eigene Familie), nimmt zurück (Gegenbuchung, Lerntag fällt weg, idempotent)
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_aura_rules(12, null, 5, 20, 2, 5);
  txt := public.revoke_manual_aura(r2);
  txt := public.revoke_manual_aura(r2);
  execute 'reset role';
  if (select stars_per_unit from public.family_settings where family_id = fam_a) <> 12
     or (select stars_per_unit from public.family_settings where family_id = fam_b) = 12 then
    raise exception 'FAIL: Aura-Regeln nicht (nur) für die eigene Familie geändert';
  end if; checks := checks + 1;
  select count(*) into n from public.star_ledger where revokes = r2 and kind = 'manual_revoke' and stars = -25 and created_by = p_a2;
  if n <> 1 then raise exception 'FAIL: % Gegenbuchungen statt 1', n; end if; checks := checks + 1;
  select count(*) into n from public.other_learning ol join public.star_ledger l on l.other_learning_id = ol.id
   where l.id = r2 and ol.status = 'revoked' and ol.kind = 'parent_added' and ol.created_by = p_a2;
  if n <> 1 then raise exception 'FAIL: Lerntag des Nachtrags nicht zurückgenommen'; end if; checks := checks + 1;

  -- ================================================================ Tipps, Lösungsweg, Aufgaben pro Einheit (DECISIONS 115 ff.)
  -- Kind liest Versuche, Tipps und „aufgedeckt“, aber nie die Musterlösung; höchstens 2 Tipps pro Aufgabe
  if not has_column_privilege('authenticated', 'public.session_tasks', 'tips', 'select')
     or not has_column_privilege('authenticated', 'public.session_tasks', 'revealed_at', 'select')
     or has_column_privilege('authenticated', 'public.session_tasks', 'solution', 'select')
     or has_column_privilege('authenticated', 'public.session_tasks', 'tips', 'update') then
    raise exception 'FAIL: Spalten-Grants für Tipps/Lösungsweg falsch';
  end if; checks := checks + 1;
  begin
    update public.session_tasks set tips = '[{"text":"a"},{"text":"b"},{"text":"c"}]'::jsonb where session_id = s_c1;
    raise exception 'FAIL: drei Tipps gespeichert';
  exception when check_violation then checks := checks + 1;
  end;
  begin
    update public.session_tasks set revealed_at = now() where session_id = s_c1;
    raise exception 'FAIL: aufgedeckt ohne Grund';
  exception when check_violation then checks := checks + 1;
  end;
  -- Aufgaben pro Einheit: Standard 4, 3–10, ändern nur das Hauptkonto
  if (select tasks_per_unit from public.family_settings where family_id = fam_b) <> 4 then
    raise exception 'FAIL: Standard für Aufgaben pro Einheit ist nicht 4';
  end if; checks := checks + 1;
  begin
    update public.family_settings set tasks_per_unit = 11 where family_id = fam_b;
    raise exception 'FAIL: 11 Aufgaben pro Einheit gespeichert';
  exception when check_violation then checks := checks + 1;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.family_settings set tasks_per_unit = 7 where family_id = fam_a;
  get diagnostics n = row_count;
  execute 'reset role';
  if n <> 0 then raise exception 'FAIL: Nicht-Hauptkonto ändert Aufgaben pro Einheit'; end if; checks := checks + 1;

  -- ================================================================ Wunschvorschläge (wish_proposals)
  if has_function_privilege('authenticated', 'public.propose_wish(uuid, text, text, text, int)', 'execute')
     or has_table_privilege('authenticated', 'public.wish_proposals', 'insert')
     or has_table_privilege('authenticated', 'public.wish_proposals', 'update') then
    raise exception 'FAIL: Vorschläge direkt schreibbar';
  end if; checks := checks + 1;
  for i in 1..5 loop
    r1 := public.propose_wish(c1, 'Wunsch ' || i, '🎁', null, 100 * i);
  end loop;
  begin
    perform public.propose_wish(c1, 'Wunsch 6', null, null, null);
    raise exception 'FAIL: sechster offener Vorschlag';
  exception when sqlstate 'P0005' then checks := checks + 1;
  end;
  -- Kind: sieht eigene Vorschläge, kann nicht selbst freigeben, keinen Preis setzen, nicht direkt schreiben
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.wish_proposals;
  if n <> 5 then raise exception 'FAIL: Kind sieht % eigene Vorschläge statt 5', n; end if; checks := checks + 1;
  begin
    perform public.approve_wish_proposal(r1, 1, null, null);
    raise exception 'FAIL: Kind gibt eigenen Vorschlag frei';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    update public.wish_proposals set status = 'approved', suggested_stars = 1 where id = r1;
    raise exception 'FAIL: Kind ändert Vorschlag direkt';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  begin
    insert into public.wish_proposals (child_id, title) values (c1, 'direkt');
    raise exception 'FAIL: Kind legt Vorschlag direkt an';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  -- Geschwisterkind und fremde Familie sehen nichts; Elternteil, das das Kind nicht verwaltet, entscheidet nicht
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.wish_proposals;
  if n <> 0 then raise exception 'FAIL: Geschwisterkind sieht fremde Vorschläge'; end if; checks := checks + 1;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.wish_proposals;
  if n <> 0 then raise exception 'FAIL: fremde Familie sieht Vorschläge'; end if; checks := checks + 1;
  begin
    perform public.approve_wish_proposal(r1, 100, null, null);
    raise exception 'FAIL: fremde Familie gibt frei';
  exception when insufficient_privilege then checks := checks + 1;
  end;
  execute 'reset role';
  -- verwaltendes Elternteil (p_a2 verwaltet c1): Preis festlegen → normaler Wunsch; Ablehnen mit Nachricht
  perform set_config('request.jwt.claims', json_build_object('sub', p_a2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r2 := public.approve_wish_proposal(r1, 250, 'Neuer Titel', '📚');
  txt := public.decline_wish_proposal((select id from public.wish_proposals where child_id = c1 and status = 'open' order by created_at limit 1), 'Lieber nicht');
  execute 'reset role';
  select count(*) into n from public.wishes where id = r2 and child_id = c1 and stars = 250 and title = 'Neuer Titel' and active;
  if n <> 1 then raise exception 'FAIL: Freigabe hat keinen Wunsch mit Elternpreis angelegt'; end if; checks := checks + 1;
  select count(*) into n from public.wish_proposals where id = r1 and status = 'approved' and wish_id = r2 and decided_by = p_a2 and suggested_stars = 500;
  if n <> 1 then raise exception 'FAIL: Vorschlag nicht freigegeben (Vorschlag des Kindes bleibt erhalten)'; end if; checks := checks + 1;
  select count(*) into n from public.wish_proposals where child_id = c1 and status = 'declined' and decline_message = 'Lieber nicht';
  if n <> 1 then raise exception 'FAIL: Ablehnung nicht gespeichert'; end if; checks := checks + 1;
  -- Kind blendet den abgelehnten aus (bleibt gespeichert), markiert die Freigabe als gesehen
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.hide_wish_proposal((select id from public.wish_proposals where child_id = c1 and status = 'declined'));
  perform public.mark_proposals_seen();
  execute 'reset role';
  select count(*) into n from public.wish_proposals where child_id = c1 and ((status = 'declined' and hidden) or (status = 'approved' and seen_at is not null));
  if n <> 2 then raise exception 'FAIL: Ausblenden/gesehen hat nicht gewirkt (oder etwas wurde gelöscht)'; end if; checks := checks + 1;

  -- Jede Tabelle in public hat RLS an
  select count(*) into n from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
   where ns.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  if n <> 0 then raise exception 'FAIL: % Tabellen ohne RLS', n; end if; checks := checks + 1;
  -- Keine DELETE-Policies, keine DELETE-Grants an authenticated/anon
  select count(*) into n from pg_policies where schemaname in ('public', 'storage') and cmd in ('DELETE', 'ALL')
    and (schemaname = 'public' or policyname like 'photos%');
  if n <> 0 then raise exception 'FAIL: % DELETE/ALL-Policies gefunden', n; end if; checks := checks + 1;
  select count(*) into n from information_schema.role_table_grants
   where table_schema = 'public' and grantee in ('authenticated', 'anon', 'service_role') and privilege_type in ('DELETE', 'TRUNCATE');
  if n <> 0 then raise exception 'FAIL: % DELETE-Grants gefunden', n; end if; checks := checks + 1;
  select count(*) into n from information_schema.role_table_grants
   where table_schema = 'public' and grantee = 'anon';
  if n <> 0 then raise exception 'FAIL: % Grants an anon gefunden', n; end if; checks := checks + 1;

  -- Keine INSERT-Policy auf dem Foto-Bucket (Sicherheitsreview 2026-12-01)
  select count(*) into n from pg_policies where schemaname = 'storage' and policyname like 'photos%' and cmd in ('INSERT', 'UPDATE');
  if n <> 0 then raise exception 'FAIL: % INSERT/UPDATE-Policies auf photos', n; end if; checks := checks + 1;

  -- Extra-Schwünge (DECISIONS 125): Aura nur über die Edge Function buchen; Kinder sehen die neuen Spalten, die
  -- Musterlösung weiterhin nicht
  if has_function_privilege('authenticated', 'public.book_extra_round(uuid, uuid, int, date, int)', 'execute')
     or has_function_privilege('anon', 'public.book_extra_round(uuid, uuid, int, date, int)', 'execute') then
    raise exception 'FAIL: book_extra_round für Nutzer ausführbar';
  end if; checks := checks + 1;
  if not has_function_privilege('service_role', 'public.book_extra_round(uuid, uuid, int, date, int)', 'execute') then
    raise exception 'FAIL: service_role kann Extra-Schwung nicht buchen';
  end if; checks := checks + 1;
  if not has_column_privilege('authenticated', 'public.session_tasks', 'batch', 'select')
     or not has_column_privilege('authenticated', 'public.session_tasks', 'reveal_note', 'select')
     or has_column_privilege('authenticated', 'public.session_tasks', 'solution', 'select') then
    raise exception 'FAIL: Spalten-Grants session_tasks (batch, reveal_note, solution)';
  end if; checks := checks + 1;
  if has_function_privilege('anon', 'public.set_aura_rules(int, int, int, int, int, int, int)', 'execute') then
    raise exception 'FAIL: set_aura_rules für anon ausführbar';
  end if; checks := checks + 1;

  raise exception 'RLS-TESTS OK: % Prüfungen', checks;
end
$test$;
