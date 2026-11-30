-- Schulfreie Tage Sachsen (Ferien + gesetzliche Feiertage an Werktagen), Schuljahre 2026/27 und Anfang 2027/28.
-- Quelle: KMK-Ferientabelle, übernommen von kalenderpedia.de / schulferien.eu (Stand Nov. 2026), ohne Gewähr.
-- Bewegliche Ferientage legt jede Schule selbst fest; ab Phase 2 kommen schulfreie Tage aus beste.schule.
-- Jährlich pflegen (SPEC 5.3). Wochenenden sind in der Logik ohnehin schulfrei.
insert into public.school_holidays (state, date, label)
select 'SN', d::date, label
from (values
  ('2026-10-12'::date, '2026-10-24'::date, 'Herbstferien'),
  ('2026-11-18', '2026-11-18', 'Buß- und Bettag'),
  ('2026-12-23', '2027-01-02', 'Weihnachtsferien'),
  ('2027-02-08', '2027-02-19', 'Winterferien'),
  ('2027-03-26', '2027-04-02', 'Osterferien'),
  ('2027-03-29', '2027-03-29', 'Ostermontag'),
  ('2027-05-06', '2027-05-06', 'Christi Himmelfahrt'),
  ('2027-05-07', '2027-05-07', 'Pfingstferien'),
  ('2027-05-15', '2027-05-18', 'Pfingstferien'),
  ('2027-07-10', '2027-08-20', 'Sommerferien'),
  ('2027-10-11', '2027-10-23', 'Herbstferien'),
  ('2027-11-17', '2027-11-17', 'Buß- und Bettag'),
  ('2027-12-23', '2028-01-01', 'Weihnachtsferien')
) as f(von, bis, label)
cross join lateral generate_series(f.von, f.bis, interval '1 day') as d
on conflict (state, date) do nothing;
