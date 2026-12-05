-- KI-Verbrauch im Elternbereich (nur Hauptkonto): Preistabelle und Monatsbudget pro Familie.
-- Die Auswertung selbst läuft in der Edge Function `ai_usage` (aggregiert serverseitig, prüft das Hauptkonto).
--
-- Preise von der offiziellen Anthropic-Preisseite (https://platform.claude.com/docs/en/about-claude/pricing),
-- abgerufen am 5.12.2026, USD pro Million Tokens, Standard-API ohne Batch/Cache:
--   claude-sonnet-5-5: Input 2, Output 10
--   claude-haiku-5-5:  Input 0,10 / Output 0,50 bei Prompts bis 100.000 Tokens,
--                      Input 0,50 / Output 2,50 bei Prompts über 100.000 Tokens
-- Das Hauptkonto kann die Tabelle in den Einstellungen ändern. Unbekannte Modelle werden nicht geschätzt.

create or replace function private.valid_ai_price_table(t jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(t) = 'object'
    and jsonb_typeof(t -> 'models') = 'object'
    and (t ? 'checked_on') is not distinct from true
    and (t ->> 'checked_on') ~ '^\d{4}-\d{2}-\d{2}$'
    and (select count(*) from jsonb_object_keys(t -> 'models')) <= 20
    and not exists (
      select 1 from jsonb_each(t -> 'models') as m(name, p)
      where m.name !~ '^[a-z0-9][a-z0-9._:@/-]{0,79}$'
         or jsonb_typeof(p) <> 'object'
         or jsonb_typeof(p -> 'input') <> 'number' or jsonb_typeof(p -> 'output') <> 'number'
         or (p ->> 'input')::numeric < 0 or (p ->> 'input')::numeric > 1000
         or (p ->> 'output')::numeric < 0 or (p ->> 'output')::numeric > 1000
         -- optionale zweite Preisstufe für lange Prompts: alle drei Angaben oder keine
         or ((p ? 'long_above') or (p ? 'long_input') or (p ? 'long_output'))
            and not (
              jsonb_typeof(p -> 'long_above') = 'number' and jsonb_typeof(p -> 'long_input') = 'number' and jsonb_typeof(p -> 'long_output') = 'number'
              and (p ->> 'long_above')::numeric >= 1
              and (p ->> 'long_input')::numeric between 0 and 1000
              and (p ->> 'long_output')::numeric between 0 and 1000
            )
    );
$$;

alter table public.family_settings
  add column ai_price_table jsonb not null default jsonb_build_object(
    'checked_on', '2026-12-05',
    'source', 'https://platform.claude.com/docs/en/about-claude/pricing',
    'models', jsonb_build_object(
      'claude-sonnet-5-5', jsonb_build_object('input', 2, 'output', 10),
      'claude-haiku-5-5', jsonb_build_object('input', 0.10, 'output', 0.50, 'long_above', 100000, 'long_input', 0.50, 'long_output', 2.50)
    )
  ) check (private.valid_ai_price_table(ai_price_table)),
  add column monthly_ai_budget_usd numeric(8, 2) not null default 20 check (monthly_ai_budget_usd > 0 and monthly_ai_budget_usd <= 10000);

-- Ändern darf nur das Hauptkonto (Policy family_settings_update aus 20261203090000).
grant update (ai_price_table, monthly_ai_budget_usd) on public.family_settings to authenticated;
