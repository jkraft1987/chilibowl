-- Unofficial results pasted from MyRacePass during the Shootout, for the Live tab (team and pool views).
-- Server-only like the lineups: pasted by an admin on /admin, read by the site's server.
create table if not exists chilibowl.shootout_live_results (
  id           bigserial primary key,
  pool_year    int  not null,             -- the pool these results score (the Shootout being run)
  race_date    date not null,
  division_key text not null,
  race_label   text not null,             -- "Heat 1", "Qualifier 3", "B2 Main", "LCQ", "A Main"
  race_type    text not null,             -- heat | qualifier | lcq | main
  main_letter  text,                      -- A, B, C... for mains
  race_order   int  not null,
  finish_pos   int  not null,
  start_pos    int,
  field_size   int  not null,
  status       text not null default 'finished',   -- finished | dnf | dns | dq
  car          text,
  name_raw     text not null,
  hometown     text,
  driver_id    uuid references chilibowl.drivers(id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (pool_year, division_key, race_label, finish_pos)
);
create index if not exists shootout_live_year on chilibowl.shootout_live_results (pool_year, division_key, race_order);
alter table chilibowl.shootout_live_results enable row level security;
revoke all on chilibowl.shootout_live_results from anon, authenticated;
grant all on chilibowl.shootout_live_results to service_role;
grant usage, select on sequence chilibowl.shootout_live_results_id_seq to service_role;
