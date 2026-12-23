-- Tulsa Shootout pool groups: one row per pick option (section, group, driver) per pool year.
-- Sections: quad (Quadruple Picks, scored across the four big divisions), winged_outlaw, nonwing_outlaw,
-- winged_aclass, stock_nonwing. Loaded by scripts/import_shootout_pool.py through load_shootout_pool(). Safe to run again.

create table if not exists chilibowl.shootout_pool_entries (
  year        integer not null check (year between 2000 and 2100),
  section     text not null check (section in ('quad', 'winged_outlaw', 'nonwing_outlaw', 'winged_aclass', 'stock_nonwing')),
  group_no    integer not null check (group_no between 1 and 12),
  sort        integer not null,               -- order within the group, as on the pool sheet
  driver_id   uuid not null references chilibowl.drivers (id),
  car_label   text,                           -- as the pool lists it, e.g. '10J/31'
  name_raw    text not null,
  primary key (year, section, driver_id)
);
alter table chilibowl.shootout_pool_entries enable row level security;

create or replace view chilibowl.shootout_pool_board with (security_invoker = true) as
select e.year, e.section, e.group_no, e.sort, e.driver_id, d.display_name, e.car_label,
       exists (select 1 from chilibowl.race_results rr where rr.driver_id = e.driver_id) as chili_bowl_driver
from chilibowl.shootout_pool_entries e join chilibowl.drivers d on d.id = e.driver_id;

grant all on chilibowl.shootout_pool_entries to service_role;
grant select on chilibowl.shootout_pool_board to service_role;

-- Replace one pool year. Pool-only spellings that no pool year uses any more are dropped, then drivers left with nothing.
create or replace function chilibowl.load_shootout_pool(p_year integer, p_drivers jsonb, p_aliases jsonb, p_entries jsonb,
                                                        p_keep_aliases text[])
returns jsonb
language plpgsql security invoker set search_path = chilibowl as $$
declare n_new integer; n_entries integer; n_gone integer;
begin
  insert into chilibowl.drivers (id, display_name, normalized_name, suffix, hometown)
  select id, display_name, normalized_name, suffix, hometown
  from jsonb_to_recordset(p_drivers) as x(id uuid, display_name text, normalized_name text, suffix text, hometown text)
  on conflict (id) do nothing;
  get diagnostics n_new = row_count;

  insert into chilibowl.driver_aliases (driver_id, alias, normalized_alias, source)
  select driver_id, alias, normalized_alias, 'shootout_pool'
  from jsonb_to_recordset(p_aliases) as x(driver_id uuid, alias text, normalized_alias text)
  on conflict (normalized_alias) do nothing;

  delete from chilibowl.shootout_pool_entries where year = p_year;
  insert into chilibowl.shootout_pool_entries
  select * from jsonb_populate_recordset(null::chilibowl.shootout_pool_entries, p_entries);
  get diagnostics n_entries = row_count;

  if p_keep_aliases is not null then
    delete from chilibowl.driver_aliases where source = 'shootout_pool' and not (normalized_alias = any (p_keep_aliases));
  end if;
  select chilibowl.cleanup_orphan_drivers() into n_gone;
  return jsonb_build_object('new_drivers', n_new, 'entries', n_entries, 'removed_drivers', n_gone);
end $$;

-- A driver in a Shootout pool is not an orphan.
create or replace function chilibowl.cleanup_orphan_drivers() returns integer
language sql security invoker set search_path = chilibowl as $$
  with gone as (
    delete from chilibowl.drivers d
    where not exists (select 1 from chilibowl.race_results rr where rr.driver_id = d.id)
      and not exists (select 1 from chilibowl.pool_entries pe where pe.driver_id = d.id)
      and not exists (select 1 from chilibowl.entries en where en.driver_id = d.id)
      and not exists (select 1 from chilibowl.shootout_results sr where sr.driver_id = d.id)
      and not exists (select 1 from chilibowl.shootout_pool_entries sp where sp.driver_id = d.id)
      and not exists (select 1 from chilibowl.driver_aliases a where a.driver_id = d.id)
      and not exists (select 1 from chilibowl.match_reviews m where m.decided_driver = d.id)
    returning 1)
  select count(*)::integer from gone;
$$;

-- Only the service key may run anything in this schema (exposing a function in the dashboard grants it to the public key).
revoke execute on all functions in schema chilibowl from public, anon, authenticated;
grant execute on all functions in schema chilibowl to service_role;
