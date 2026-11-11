-- Entry lists: who entered each year, in what car, for which team, with what chassis and engine.
create table if not exists chilibowl.entries (
  id              uuid primary key,
  event_id        uuid not null references chilibowl.events (id) on delete cascade,
  driver_id       uuid not null references chilibowl.drivers (id),
  car_number      text not null,
  rookie          boolean not null default false,
  hometown        text,
  owner           text,                 -- first piece of the entry: owner or team name as entered
  chassis         text,                 -- builder name from data/builders.csv
  engine          text,                 -- as entered ('Stanton SR-11x')
  engine_builder  text,                 -- 'Stanton'
  engine_make     text,                 -- 'Mopar'
  sponsors        text[] not null default '{}',
  raw             text,                 -- the whole column as entered, for checking
  name_in_list    text not null,
  match_method    text not null check (match_method in ('name', 'car+name', 'new')),
  import_batch_id uuid references chilibowl.import_batches (id),
  unique (event_id, driver_id, car_number)
);
create index if not exists entries_driver_idx on chilibowl.entries (driver_id);
grant select on chilibowl.entries to anon, authenticated;
grant all on chilibowl.entries to service_role;
alter table chilibowl.entries enable row level security;

-- Entries from one import batch (one year) that the latest run did not produce.
create or replace function chilibowl.prune_entry_batch(batch uuid, keep uuid[]) returns integer
language sql security invoker set search_path = chilibowl as $$
  with gone as (delete from chilibowl.entries where import_batch_id = batch and not (id = any (keep)) returning 1)
  select count(*)::integer from gone;
$$;

-- Spellings from one source that no longer point where the latest import says.
create or replace function chilibowl.prune_source_aliases(src text, keep_aliases text[], keep_drivers uuid[]) returns integer
language sql security invoker set search_path = chilibowl as $$
  with keep as (select * from unnest(keep_aliases, keep_drivers) as k(normalized_alias, driver_id)),
  gone as (
    delete from chilibowl.driver_aliases a
     where a.source = src
       and not exists (select 1 from keep k where k.normalized_alias = a.normalized_alias and k.driver_id = a.driver_id)
    returning 1)
  select count(*)::integer from gone;
$$;

-- Drivers who only appear on entry lists (entered, never raced) must survive cleanups too.
create or replace function chilibowl.cleanup_orphan_drivers() returns integer
language sql security invoker set search_path = chilibowl as $$
  with gone as (
    delete from chilibowl.drivers d
    where not exists (select 1 from chilibowl.race_results rr where rr.driver_id = d.id)
      and not exists (select 1 from chilibowl.pool_entries pe where pe.driver_id = d.id)
      and not exists (select 1 from chilibowl.entries en where en.driver_id = d.id)
      and not exists (select 1 from chilibowl.driver_aliases a where a.driver_id = d.id)
      and not exists (select 1 from chilibowl.match_reviews m where m.decided_driver = d.id)
    returning 1)
  select count(*)::integer from gone;
$$;

revoke execute on function chilibowl.prune_entry_batch(uuid, uuid[]) from public, anon, authenticated;
revoke execute on function chilibowl.prune_source_aliases(text, text[], uuid[]) from public, anon, authenticated;
grant execute on function chilibowl.prune_entry_batch(uuid, uuid[]) to service_role;
grant execute on function chilibowl.prune_source_aliases(text, text[], uuid[]) to service_role;

-- Entries with their year, for pages.
create or replace view chilibowl.driver_entries with (security_invoker = true) as
select en.driver_id, e.year, en.car_number, en.rookie, en.owner, en.chassis, en.engine,
       en.engine_builder, en.engine_make, en.sponsors
from chilibowl.entries en join chilibowl.events e on e.id = en.event_id;
grant select on chilibowl.driver_entries to anon, authenticated, service_role;
