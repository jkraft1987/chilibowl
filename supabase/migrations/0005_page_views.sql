-- Views that shape the data for the site's pages. Safe to run again.

-- One row per driver per year he was in the pool or raced: pool placement plus how his week went.
create or replace view chilibowl.driver_years with (security_invoker = true) as
with pool as (
  select pe.driver_id, e.year, g.label as pool_group, g.kind as pool_kind, pn.day as pool_night,
         pe.car_number as pool_car, pe.rookie, pe.listed_night
  from chilibowl.pool_entries pe
  join chilibowl.pool_groups g on g.id = pe.pool_group_id
  join chilibowl.events e on e.id = g.event_id
  left join chilibowl.nights pn on pn.id = g.night_id
),
res as (
  select rr.driver_id, e.year, n.day, n.is_prelim, r.race_type, r.main_letter, r.race_order,
         rr.car_number, rr.start_pos, rr.finish_pos, rr.status
  from chilibowl.race_results rr
  join chilibowl.races r on r.id = rr.race_id
  join chilibowl.nights n on n.id = r.night_id
  join chilibowl.events e on e.id = n.event_id
  where r.race_type <> 'exhibition'
),
prelim as (     -- best prelim feature reached (A beats B ...), and the night raced
  select distinct on (driver_id, year) driver_id, year, day as raced_night, car_number,
         main_letter as prelim_main, finish_pos as prelim_finish, start_pos as prelim_start, status as prelim_status
  from res where is_prelim
  order by driver_id, year, (race_type = 'feature') desc, main_letter, race_order desc
),
sat as (        -- best Saturday main reached = the last main he ran that night
  select distinct on (driver_id, year) driver_id, year, main_letter as sat_main,
         finish_pos as sat_finish, start_pos as sat_start, status as sat_status
  from res where not is_prelim and race_type = 'feature'
  order by driver_id, year, main_letter, race_order desc
),
keys as (select driver_id, year from pool union select driver_id, year from res)
select k.driver_id, d.display_name, k.year,
       p.pool_group, p.pool_kind, p.pool_night, coalesce(p.rookie, false) as rookie,
       coalesce(pr.car_number, p.pool_car) as car_number,
       pr.raced_night, pr.prelim_main, pr.prelim_finish, pr.prelim_start, pr.prelim_status,
       s.sat_main, s.sat_finish, s.sat_start, s.sat_status,
       (p.driver_id is not null and pr.driver_id is null and s.driver_id is null
        and exists (select 1 from chilibowl.race_results x
                      join chilibowl.races r on r.id = x.race_id join chilibowl.nights n on n.id = r.night_id
                      join chilibowl.events e on e.id = n.event_id where e.year = k.year)) as no_show
from keys k
join chilibowl.drivers d on d.id = k.driver_id
left join pool p   on p.driver_id = k.driver_id and p.year = k.year
left join prelim pr on pr.driver_id = k.driver_id and pr.year = k.year
left join sat s    on s.driver_id = k.driver_id and s.year = k.year;

-- Every pool placement with its sort order, for laying out the homepage like the pool form.
create or replace view chilibowl.pool_board with (security_invoker = true) as
select e.year, g.label as pool_group, g.kind as pool_kind, n.day as pool_night,
       case g.kind when 'golden' then 0 when 'platinum' then 0 when 'night' then 1 else 2 end as section_order,
       case n.day when 'mon' then 1 when 'tue' then 2 when 'wed' then 3 when 'thu' then 4 when 'fri' then 5 else 0 end as night_order,
       pe.driver_id, d.display_name, pe.car_number, pe.rookie, pe.listed_night
from chilibowl.pool_entries pe
join chilibowl.pool_groups g on g.id = pe.pool_group_id
join chilibowl.events e on e.id = g.event_id
left join chilibowl.nights n on n.id = g.night_id
join chilibowl.drivers d on d.id = pe.driver_id;

grant select on chilibowl.driver_years, chilibowl.pool_board to anon, authenticated, service_role;
