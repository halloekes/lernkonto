-- Teamziel (Abschnitt 6) und Gestaltung (Abschnitt 7) aus docs/SPEC-belohnungen.md.

-- ---------------------------------------------------------------------------
-- Teamziel: familienweit, nur das Hauptkonto stellt es ein (Policy aus Schritt 1). Standard aus.
-- Gezählt wird nichts Gespeichertes: abgeschlossene Einheiten aller aktiven Kinder Mo–So,
-- höchstens eine pro Kind und Tag (Berechnung in der Edge Function).
-- ---------------------------------------------------------------------------
alter table public.family_settings
  add column team_goal_enabled boolean not null default false,
  add column team_goal_units int not null default 8 check (team_goal_units between 1 and 50),
  add column team_goal_reward text null check (team_goal_reward is null or char_length(team_goal_reward) <= 80);
grant update (team_goal_enabled, team_goal_units, team_goal_reward) on public.family_settings to authenticated;

-- ---------------------------------------------------------------------------
-- Gestaltung pro Kind: Farbschema und Profil-Emoji. Setzen nur über die Edge Function (prüft die
-- Freischaltung nach Stufe), deshalb kein Spalten-Grant für Nutzer.
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column theme text not null default 'karo' check (theme in ('karo', 'ozean', 'wald', 'sonnenuntergang', 'nacht', 'neon')),
  add column avatar text null check (avatar is null or char_length(avatar) between 1 and 16);
