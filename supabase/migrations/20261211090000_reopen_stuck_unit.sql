-- Datenreparatur (docs/DECISIONS.md 119): Eine Einheit vom 10.12.2026 hing auf „Fertig“, weil eine alte,
-- zwischengespeicherte App gegen den neuen Server lief. Der nächtliche Job hat sie danach auf „abandoned“ gesetzt.
-- Wiedereröffnen, damit das Kind sie heute normal abschließen kann: offene Aufgabe fertig machen, Zusammenfassung,
-- Lerntag und Aura wie üblich (gebucht wird für den Tag des Abschlusses). Dafür bekommt sie das heutige Datum,
-- sonst setzt der stündliche Job sie sofort wieder auf „abandoned“. Nichts wird gelöscht; Aufgaben, Antworten,
-- Erklärung und Fotos bleiben unverändert. Wirkt nur auf genau diese Einheit und nur in genau diesem Zustand
-- (im CI und überall sonst gibt es sie nicht, dann passiert nichts).
update public.sessions
   set status = 'started',
       date = (now() at time zone 'Europe/Berlin')::date
 where id = 'e223d788-afd3-4514-9a8d-69b3f3964ae6'
   and status = 'abandoned'
   and date = '2026-12-10';
