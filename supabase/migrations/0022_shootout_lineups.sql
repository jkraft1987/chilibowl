-- Live race lineups for the Shootout tracker. Pasted by an admin on /admin (the API matches names to drivers
-- server-side), read only by the site's server. Members never read this table directly.
create table if not exists chilibowl.shootout_lineups (
  id          bigserial primary key,
  race_date   date not null,
  division_key text not null,
  race_type   text not null,            -- heat | qualifier | lower main | B main | LCQ | A main
  race_label  text not null,            -- "Heat 7", "Qualifier 3", "B4 Main"
  race_order  int  not null,            -- sort order within the night
  start_pos   int  not null,
  car         text,
  name_raw    text not null,
  driver_id   uuid references chilibowl.drivers(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (race_date, division_key, race_label, start_pos)
);
create index if not exists shootout_lineups_date on chilibowl.shootout_lineups (race_date, division_key, race_order, start_pos);
alter table chilibowl.shootout_lineups enable row level security;
revoke all on chilibowl.shootout_lineups from anon, authenticated;
grant all on chilibowl.shootout_lineups to service_role;
grant usage, select on sequence chilibowl.shootout_lineups_id_seq to service_role;
