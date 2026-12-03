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

  raise exception 'RLS-TESTS OK: % Prüfungen', checks;
end
$test$;
