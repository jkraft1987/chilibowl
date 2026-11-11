-- Prelim view: each driver's prelim night in one row (heat, qualifier, best main, how many mains he came up through).
-- Pool view: per driver-year metrics computed by scripts/build_metrics.py and loaded with load_metrics().

create or replace view chilibowl.driver_prelim with (security_invoker = true) as
with res as (
  select rr.driver_id, e.year, n.day, r.id as race_id, r.race_type, r.main_letter, r.race_order,
         rr.start_pos, rr.finish_pos, rr.status
  from chilibowl.race_results rr
  join chilibowl.races r  on r.id = rr.race_id
  join chilibowl.nights n on n.id = r.night_id
  join chilibowl.events e on e.id = n.event_id
  where n.is_prelim and r.race_type <> 'exhibition'
),
heat as (
  select distinct on (driver_id, year) driver_id, year, start_pos as heat_start, finish_pos as heat_finish, status as heat_status
  from res where race_type = 'heat' order by driver_id, year, race_order
),
qual as (
  select distinct on (driver_id, year) driver_id, year, start_pos as qual_start, finish_pos as qual_finish, status as qual_status
  from res where race_type = 'qualifier' order by driver_id, year, race_order
),
main as (
  select distinct on (driver_id, year) driver_id, year, main_letter, start_pos as main_start, finish_pos as main_finish, status as main_status
  from res where race_type = 'feature' order by driver_id, year, main_letter, race_order desc
),
climbs as (   -- every extra main he ran that night was a transfer up from the one below
  select driver_id, year, count(distinct race_id) - 1 as transfers_in
  from res where race_type = 'feature' group by driver_id, year
),
keys as (select distinct driver_id, year from res)
select k.driver_id, k.year,
       h.heat_start, h.heat_finish, h.heat_status,
       q.qual_start, q.qual_finish, q.qual_status,
       m.main_letter, m.main_start, m.main_finish, m.main_status,
       coalesce(c.transfers_in, 0) as transfers_in
from keys k
left join heat h   on h.driver_id = k.driver_id and h.year = k.year
left join qual q   on q.driver_id = k.driver_id and q.year = k.year
left join main m   on m.driver_id = k.driver_id and m.year = k.year
left join climbs c on c.driver_id = k.driver_id and c.year = k.year;

create table chilibowl.driver_year_metrics (
  driver_id uuid not null,
  year integer not null,
  pool_points numeric,          -- pool points he earned that year (current scoring table)
  group_rank integer,           -- his finish in his pool group by pool points
  group_size integer,
  vs_avg numeric,               -- pool points minus his group's average
  vs_leader numeric,            -- pool points minus his group's best
  ran_like numeric,             -- level he ran at that year, on the group scale (1 = group 1)
  edge_in numeric,              -- coming in: current group minus the level from the 3 years before
  runs_like_in numeric,         -- coming in: that level
  history_in numeric,           -- coming in: weighted head-to-heads behind it
  history_tag text,             -- coming in: 'rookie', 'returning', 'thin' or null
  pick_pct numeric,             -- share of pool entries that picked him in his group (pick sheets years only)
  primary key (driver_id, year)
);
alter table chilibowl.driver_year_metrics enable row level security;

create function chilibowl.load_metrics(rows jsonb) returns integer
language plpgsql security invoker set search_path = chilibowl as $$
declare n integer;
begin
  delete from chilibowl.driver_year_metrics where true;
  insert into chilibowl.driver_year_metrics
  select * from jsonb_populate_recordset(null::chilibowl.driver_year_metrics, rows);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function chilibowl.load_metrics(jsonb) from public, anon, authenticated;
grant execute on function chilibowl.load_metrics(jsonb) to service_role;
