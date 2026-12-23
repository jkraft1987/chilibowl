-- Tulsa Shootout results, kept apart from the Chili Bowl tables.
-- Drivers are shared: a Chili Bowl driver's Shootout runs attach to the same person, and Shootout-only drivers
-- (mostly kids) get a driver row of their own so they have a page. Nothing here changes any Chili Bowl number.
-- Loaded one year at a time by scripts/import_shootout.py through load_shootout(). Safe to run again.

create table if not exists chilibowl.shootout_races (
  id            uuid primary key,
  year          integer not null check (year between 2000 and 2100),
  race_no       integer not null,                -- the Shootout's own sequential race number
  division      text not null,                   -- short name, e.g. 'Winged Outlaw'
  division_key  text not null,                   -- winged_outlaw, nonwing_outlaw, winged_aclass, restricted_aclass, stock_nonwing, junior_sprint
  class_raw     text not null,                   -- the class line as pasted, sponsor included
  wing          text not null check (wing in ('winged', 'non-wing')),
  youth         boolean not null default false,  -- youth classes are shown but never count toward ratings
  race_type     text not null check (race_type in ('heat', 'qualifier', 'lcq', 'main')),
  main_letter   text,                            -- A-F for mains
  race_label    text not null,                   -- 'Heat', 'Qualifier 6', 'LCQ', 'A Main', 'C1'
  laps          integer,
  field_size    integer not null,
  unique (year, race_no)
);
create index if not exists shootout_races_year_idx on chilibowl.shootout_races (year);

create table if not exists chilibowl.shootout_results (
  id               uuid primary key,
  race_id          uuid not null references chilibowl.shootout_races (id) on delete cascade,
  driver_id        uuid not null references chilibowl.drivers (id),
  car_number       text,
  start_pos        integer check (start_pos > 0),
  finish_pos       integer check (finish_pos > 0),
  status           text not null check (status in ('finished', 'dnf', 'dns', 'dq')),
  positions_gained integer,
  transferred      boolean not null default false,
  driver_name_raw  text not null,
  hometown_raw     text
);
create index if not exists shootout_results_driver_idx on chilibowl.shootout_results (driver_id);
create index if not exists shootout_results_race_idx on chilibowl.shootout_results (race_id);

alter table chilibowl.shootout_races enable row level security;
alter table chilibowl.shootout_results enable row level security;

-- Every Shootout run of a driver, for his Shootout tab.
create or replace view chilibowl.driver_shootout_history with (security_invoker = true) as
select sr.driver_id, r.year, r.race_no, r.division, r.division_key, r.wing, r.youth, r.race_type, r.main_letter,
       r.race_label, r.laps, r.field_size, sr.car_number, sr.start_pos, sr.finish_pos, sr.status,
       sr.positions_gained, sr.transferred
from chilibowl.shootout_results sr join chilibowl.shootout_races r on r.id = sr.race_id;

-- Each driver's furthest main per year and division, for the Shootout page's division tables.
drop view if exists chilibowl.shootout_driver_years;
create view chilibowl.shootout_driver_years with (security_invoker = true) as
with runs as (
  select sr.driver_id, r.year, r.division, r.division_key, r.youth, r.race_type, r.main_letter, r.race_no,
         sr.car_number, sr.start_pos, sr.finish_pos, sr.status, sr.hometown_raw
  from chilibowl.shootout_results sr join chilibowl.shootout_races r on r.id = sr.race_id
),
best as (   -- tiers run A, LCQ, B, C...: the LCQ feeds the A Main and B Mains feed the LCQ
  select distinct on (driver_id, year, division_key) driver_id, year, division_key,
         case when race_type = 'lcq' then 'LCQ' else main_letter end as best_main,
         start_pos as main_start, finish_pos as main_finish, status as main_status
  from runs where race_type in ('main', 'lcq')
  order by driver_id, year, division_key,
           case when race_type = 'lcq' then 1.5 else ascii(main_letter) - 64 end, race_no desc
),
heat as (
  select distinct on (driver_id, year, division_key) driver_id, year, division_key,
         start_pos as heat_start, finish_pos as heat_finish, status as heat_status
  from runs where race_type = 'heat' order by driver_id, year, division_key, race_no
),
qual as (
  select distinct on (driver_id, year, division_key) driver_id, year, division_key,
         start_pos as qual_start, finish_pos as qual_finish, status as qual_status
  from runs where race_type = 'qualifier' order by driver_id, year, division_key, race_no
),
keys as (
  select driver_id, year, division_key, min(division) as division, bool_or(youth) as youth,
         min(car_number) as car_number, min(hometown_raw) as hometown, count(*) as races,
         count(*) filter (where race_type in ('main', 'lcq')) - 1 as transfers_in
  from runs group by driver_id, year, division_key
)
select k.driver_id, d.display_name, k.year, k.division, k.division_key, k.youth, k.car_number, k.hometown, k.races,
       h.heat_start, h.heat_finish, h.heat_status, q.qual_start, q.qual_finish, q.qual_status,
       b.best_main, b.main_start, b.main_finish, b.main_status, greatest(k.transfers_in, 0) as transfers_in,
       exists (select 1 from chilibowl.race_results rr where rr.driver_id = k.driver_id) as chili_bowl_driver
from keys k
join chilibowl.drivers d on d.id = k.driver_id
left join heat h using (driver_id, year, division_key)
left join qual q using (driver_id, year, division_key)
left join best b using (driver_id, year, division_key);

grant select on chilibowl.shootout_races, chilibowl.shootout_results, chilibowl.driver_shootout_history,
  chilibowl.shootout_driver_years to service_role;

-- Replace one year: new drivers and spellings first, then that year's races and results.
-- Shootout spellings that no year uses any more are dropped, then drivers left with nothing at all.
create or replace function chilibowl.load_shootout(p_year integer, p_drivers jsonb, p_aliases jsonb,
                                                   p_races jsonb, p_results jsonb, p_keep_aliases text[])
returns jsonb
language plpgsql security invoker set search_path = chilibowl as $$
declare n_races integer; n_results integer; n_new integer; n_gone integer;
begin
  insert into chilibowl.drivers (id, display_name, normalized_name, suffix, hometown)
  select id, display_name, normalized_name, suffix, hometown
  from jsonb_to_recordset(p_drivers) as x(id uuid, display_name text, normalized_name text, suffix text, hometown text)
  on conflict (id) do nothing;
  get diagnostics n_new = row_count;

  insert into chilibowl.driver_aliases (driver_id, alias, normalized_alias, source)
  select driver_id, alias, normalized_alias, 'shootout'
  from jsonb_to_recordset(p_aliases) as x(driver_id uuid, alias text, normalized_alias text)
  on conflict (normalized_alias) do nothing;

  delete from chilibowl.shootout_races where year = p_year;
  insert into chilibowl.shootout_races select * from jsonb_populate_recordset(null::chilibowl.shootout_races, p_races);
  get diagnostics n_races = row_count;
  insert into chilibowl.shootout_results select * from jsonb_populate_recordset(null::chilibowl.shootout_results, p_results);
  get diagnostics n_results = row_count;

  if p_keep_aliases is not null then
    delete from chilibowl.driver_aliases where source = 'shootout' and not (normalized_alias = any (p_keep_aliases));
  end if;
  select chilibowl.cleanup_orphan_drivers() into n_gone;
  return jsonb_build_object('new_drivers', n_new, 'races', n_races, 'results', n_results, 'removed_drivers', n_gone);
end $$;
revoke execute on function chilibowl.load_shootout(integer, jsonb, jsonb, jsonb, jsonb, text[]) from public, anon, authenticated;
grant execute on function chilibowl.load_shootout(integer, jsonb, jsonb, jsonb, jsonb, text[]) to service_role;

-- A driver with Shootout results is not an orphan.
create or replace function chilibowl.cleanup_orphan_drivers() returns integer
language sql security invoker set search_path = chilibowl as $$
  with gone as (
    delete from chilibowl.drivers d
    where not exists (select 1 from chilibowl.race_results rr where rr.driver_id = d.id)
      and not exists (select 1 from chilibowl.pool_entries pe where pe.driver_id = d.id)
      and not exists (select 1 from chilibowl.entries en where en.driver_id = d.id)
      and not exists (select 1 from chilibowl.shootout_results sr where sr.driver_id = d.id)
      and not exists (select 1 from chilibowl.driver_aliases a where a.driver_id = d.id)
      and not exists (select 1 from chilibowl.match_reviews m where m.decided_driver = d.id)
    returning 1)
  select count(*)::integer from gone;
$$;

-- Every known spelling, for the import's name matching (read in pages of 1,000 through the API).
create or replace function chilibowl.shootout_known_drivers()
returns table (normalized_alias text, driver_id uuid, hometown text, display_name text, cb boolean, source text)
language sql stable security invoker set search_path = chilibowl as $$
  select a.normalized_alias, d.id, d.hometown, d.display_name,
         exists (select 1 from chilibowl.race_results rr where rr.driver_id = d.id), a.source
  from chilibowl.driver_aliases a join chilibowl.drivers d on d.id = a.driver_id
  order by a.normalized_alias;
$$;
revoke execute on function chilibowl.shootout_known_drivers() from public, anon, authenticated;
grant execute on function chilibowl.shootout_known_drivers() to service_role;
