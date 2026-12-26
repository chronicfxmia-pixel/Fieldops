-- Insurance policies per vendor (general liability, auto, workers comp, umbrella...).
-- Each item: { "type", "carrier", "no", "exp", "limit", "ai" }. Safe to run more than once.
alter table public.vendors add column if not exists coi jsonb not null default '[]'::jsonb;
