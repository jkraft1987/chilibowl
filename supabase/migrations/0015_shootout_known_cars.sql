-- The Shootout import keeps a same-name driver from another state apart from the Chili Bowl driver unless they share a
-- car number, so its name lookup now also returns the car numbers each driver has run at the Chili Bowl. Safe to run again.
drop function if exists chilibowl.shootout_known_drivers();
create function chilibowl.shootout_known_drivers()
returns table (normalized_alias text, driver_id uuid, hometown text, display_name text, cb boolean, source text, cars text[])
language sql stable security invoker set search_path = chilibowl as $$
  select a.normalized_alias, d.id, d.hometown, d.display_name,
         exists (select 1 from chilibowl.race_results rr where rr.driver_id = d.id), a.source,
         array(select distinct upper(c) from (
                 select rr.car_number as c from chilibowl.race_results rr where rr.driver_id = d.id
                 union select en.car_number from chilibowl.entries en where en.driver_id = d.id) x
               where c is not null)
  from chilibowl.driver_aliases a join chilibowl.drivers d on d.id = a.driver_id
  order by a.normalized_alias;
$$;
revoke execute on all functions in schema chilibowl from public, anon, authenticated;
grant execute on all functions in schema chilibowl to service_role;
