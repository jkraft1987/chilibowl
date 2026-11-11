-- Prelim view: add how many cars started each heat and qualifier, for passing points (% of possible).
create or replace view chilibowl.driver_prelim with (security_invoker = true) as
with res as (
  select rr.driver_id, e.year, n.day, r.id as race_id, r.race_type, r.main_letter, r.race_order,
         rr.start_pos, rr.finish_pos, rr.status,
         count(*) filter (where rr.status <> 'dns') over (partition by r.id) as field
  from chilibowl.race_results rr
  join chilibowl.races r  on r.id = rr.race_id
  join chilibowl.nights n on n.id = r.night_id
  join chilibowl.events e on e.id = n.event_id
  where n.is_prelim and r.race_type <> 'exhibition'
),
heat as (
  select distinct on (driver_id, year) driver_id, year, start_pos as heat_start, finish_pos as heat_finish, status as heat_status, field as heat_field
  from res where race_type = 'heat' order by driver_id, year, race_order
),
qual as (
  select distinct on (driver_id, year) driver_id, year, start_pos as qual_start, finish_pos as qual_finish, status as qual_status, field as qual_field
  from res where race_type = 'qualifier' order by driver_id, year, race_order
),
main as (
  select distinct on (driver_id, year) driver_id, year, main_letter, start_pos as main_start, finish_pos as main_finish, status as main_status
  from res where race_type = 'feature' order by driver_id, year, main_letter, race_order desc
),
climbs as (
  select driver_id, year, count(distinct race_id) - 1 as transfers_in
  from res where race_type = 'feature' group by driver_id, year
),
keys as (select distinct driver_id, year from res)
select k.driver_id, k.year,
       h.heat_start, h.heat_finish, h.heat_status,
       q.qual_start, q.qual_finish, q.qual_status,
       m.main_letter, m.main_start, m.main_finish, m.main_status,
       coalesce(c.transfers_in, 0) as transfers_in,
       h.heat_field, q.qual_field
from keys k
left join heat h   on h.driver_id = k.driver_id and h.year = k.year
left join qual q   on q.driver_id = k.driver_id and q.year = k.year
left join main m   on m.driver_id = k.driver_id and m.year = k.year
left join climbs c on c.driver_id = k.driver_id and c.year = k.year;
