-- Pool groups, from the pool operator's PDFs (via data/pool_groups.csv).

-- The groups the pool offered each year.
create table chilibowl.pool_groups (
  id       uuid primary key,
  event_id uuid not null references chilibowl.events (id) on delete cascade,
  label    text not null,                -- '1'..'8', '8a', '8b', 'G1', 'G2', 'P' exactly as the pool used them
  kind     text not null check (kind in ('night', 'golden', 'platinum', 'at_large')),
  night_id uuid references chilibowl.nights (id),   -- night groups only
  check ((kind = 'night') = (night_id is not null))
);
create unique index pool_groups_one_per_label on chilibowl.pool_groups (event_id, label, coalesce(night_id, '00000000-0000-0000-0000-000000000000'));

-- One driver placed in one group.
create table chilibowl.pool_entries (
  id              uuid primary key,
  pool_group_id   uuid not null references chilibowl.pool_groups (id) on delete cascade,
  driver_id       uuid not null references chilibowl.drivers (id),
  car_number      text not null,
  name_in_pdf     text not null,
  listed_night    text check (listed_night in ('mon', 'tue', 'wed', 'thu', 'fri')),  -- night shown next to the name
  rookie          boolean not null default false,
  match_method    text not null check (match_method in ('name', 'car+name', 'new')),
  import_batch_id uuid references chilibowl.import_batches (id),
  unique (pool_group_id, driver_id)
);
create index pool_entries_driver_idx on chilibowl.pool_entries (driver_id);

grant select on chilibowl.pool_groups, chilibowl.pool_entries to anon, authenticated;
grant all on chilibowl.pool_groups, chilibowl.pool_entries to service_role;
alter table chilibowl.pool_groups  enable row level security;
alter table chilibowl.pool_entries enable row level security;

-- Pool entries from one import batch (one year) that the latest run did not produce.
create or replace function chilibowl.prune_pool_batch(batch uuid, keep uuid[]) returns integer
language sql security invoker set search_path = chilibowl as $$
  with gone as (
    delete from chilibowl.pool_entries where import_batch_id = batch and not (id = any (keep)) returning 1)
  select count(*)::integer from gone;
$$;
revoke execute on function chilibowl.prune_pool_batch(uuid, uuid[]) from public, anon, authenticated;
grant execute on function chilibowl.prune_pool_batch(uuid, uuid[]) to service_role;

-- Drivers who are only in the pool (no-shows, years without results yet) must survive results cleanups.
create or replace function chilibowl.cleanup_orphan_drivers() returns integer
language sql security invoker set search_path = chilibowl as $$
  with gone as (
    delete from chilibowl.drivers d
    where not exists (select 1 from chilibowl.race_results rr where rr.driver_id = d.id)
      and not exists (select 1 from chilibowl.pool_entries pe where pe.driver_id = d.id)
      and not exists (select 1 from chilibowl.driver_aliases a where a.driver_id = d.id)
      and not exists (select 1 from chilibowl.match_reviews m where m.decided_driver = d.id)
    returning 1)
  select count(*)::integer from gone;
$$;
