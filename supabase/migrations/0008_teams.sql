-- Teams: every name as entered is grouped (automatically, then by John's links) into an operation.

-- Each entry remembers its team name in grouped form, so regrouping never touches entries.
alter table chilibowl.entries add column if not exists team_key text;
create index if not exists entries_team_key_idx on chilibowl.entries (team_key);

create table if not exists chilibowl.operations (
  id   uuid primary key,
  name text not null                       -- display name: the most recent name it raced under
);

create table if not exists chilibowl.team_names (
  key          text primary key,           -- grouped form of the name, matches entries.team_key
  name         text not null,              -- most common spelling as entered
  operation_id uuid not null references chilibowl.operations (id) on delete cascade
);
create index if not exists team_names_operation_idx on chilibowl.team_names (operation_id);

grant select on chilibowl.operations, chilibowl.team_names to anon, authenticated;
grant all on chilibowl.operations, chilibowl.team_names to service_role;
alter table chilibowl.operations enable row level security;
alter table chilibowl.team_names enable row level security;

-- Replace all teams in one step, so the site never sees a half-loaded grouping.
create or replace function chilibowl.load_teams(ops jsonb, names jsonb) returns integer
language plpgsql security invoker set search_path = chilibowl as $$
begin
  delete from chilibowl.team_names where true;
  delete from chilibowl.operations where true;
  insert into chilibowl.operations (id, name)
    select (o->>'id')::uuid, o->>'name' from jsonb_array_elements(ops) o;
  insert into chilibowl.team_names (key, name, operation_id)
    select n->>'key', n->>'name', (n->>'operation_id')::uuid from jsonb_array_elements(names) n;
  return (select count(*) from chilibowl.operations);
end;
$$;
revoke execute on function chilibowl.load_teams(jsonb, jsonb) from public, anon, authenticated;
grant execute on function chilibowl.load_teams(jsonb, jsonb) to service_role;

-- Every car an operation entered, with how its week went.
create or replace view chilibowl.team_cars with (security_invoker = true) as
select tn.operation_id, o.name as operation_name, e.year, en.owner as entered_as, tn.name as team_name,
       en.driver_id, d.display_name as driver, en.car_number, en.rookie, en.chassis, en.engine, en.engine_builder, en.engine_make,
       dy.raced_night, dy.prelim_main, dy.prelim_finish, dy.prelim_start, dy.prelim_status,
       dy.sat_main, dy.sat_finish, dy.sat_start, dy.sat_status, dy.no_show,
       (dy.raced_night is null and dy.sat_main is null) as did_not_race
from chilibowl.entries en
join chilibowl.team_names tn on tn.key = en.team_key
join chilibowl.operations o on o.id = tn.operation_id
join chilibowl.events e on e.id = en.event_id
join chilibowl.drivers d on d.id = en.driver_id
left join chilibowl.driver_years dy on dy.driver_id = en.driver_id and dy.year = e.year;
grant select on chilibowl.team_cars to anon, authenticated, service_role;

-- Which operation each driver drove for each year (for linking team names on other pages).
create or replace view chilibowl.driver_teams with (security_invoker = true) as
select en.driver_id, e.year, en.car_number, tn.operation_id, o.name as operation_name, en.owner as entered_as
from chilibowl.entries en
join chilibowl.events e on e.id = en.event_id
join chilibowl.team_names tn on tn.key = en.team_key
join chilibowl.operations o on o.id = tn.operation_id;
grant select on chilibowl.driver_teams to anon, authenticated, service_role;
