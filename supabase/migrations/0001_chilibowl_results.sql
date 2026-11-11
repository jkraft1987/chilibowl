-- Chili Bowl Cheat Sheet: results core.
-- Everything lives in the chilibowl schema; nothing here touches ShortTrack'N's tables.

create schema if not exists chilibowl;

-- One row per import run, so a bad load can be traced and rolled back.
create table chilibowl.import_batches (
  id          uuid primary key default gen_random_uuid(),
  source_file text not null,
  source_tab  text,
  imported_at timestamptz not null default now(),
  row_count   integer,
  status      text not null default 'loaded' check (status in ('loaded', 'rolled_back'))
);

-- One row per real person.
create table chilibowl.drivers (
  id              uuid primary key,
  display_name    text not null,
  normalized_name text not null,
  suffix          text not null default '' check (suffix in ('', 'jr', 'sr', 'ii', 'iii', 'iv')),
  hometown        text,
  created_at      timestamptz not null default now()
);
create index drivers_normalized_idx on chilibowl.drivers (normalized_name);

-- Every spelling ever seen, pointing at one driver.
create table chilibowl.driver_aliases (
  id               uuid primary key default gen_random_uuid(),
  driver_id        uuid not null references chilibowl.drivers (id) on delete cascade,
  alias            text not null,
  normalized_alias text not null unique,
  source           text not null default 'import'
);

-- Names the import could not settle on its own; John decides.
create table chilibowl.match_reviews (
  id             uuid primary key default gen_random_uuid(),
  incoming_name  text not null,
  source         text not null,
  context        jsonb not null default '{}',
  candidates     jsonb not null default '[]',
  decision       text check (decision in ('matched', 'new_driver', 'different_people', 'skipped')),
  decided_driver uuid references chilibowl.drivers (id),
  decided_at     timestamptz,
  created_at     timestamptz not null default now()
);

-- One Chili Bowl per year.
create table chilibowl.events (
  id         uuid primary key,
  year       integer not null unique check (year between 1987 and 2100),
  start_date date,
  end_date   date,
  is_preview boolean not null default false
);

-- Each prelim night plus Saturday.
create table chilibowl.nights (
  id         uuid primary key,
  event_id   uuid not null references chilibowl.events (id) on delete cascade,
  day        text not null check (day in ('mon', 'tue', 'wed', 'thu', 'fri', 'sat')),
  date       date,
  is_prelim  boolean generated always as (day <> 'sat') stored,
  source_tab text,
  unique (event_id, day)
);

-- Each heat, qualifier, lettered main, and exhibition.
create table chilibowl.races (
  id                  uuid primary key,
  night_id            uuid not null references chilibowl.nights (id) on delete cascade,
  class               text not null default 'Midgets',
  label               text not null,
  race_type           text not null check (race_type in ('heat', 'qualifier', 'feature', 'exhibition')),
  main_letter         char(1) check (main_letter between 'A' and 'Z'),
  race_order          integer not null,
  laps                integer check (laps > 0),
  sponsor             text,
  is_timed            boolean not null default false,
  video_id            uuid,
  video_start_seconds integer check (video_start_seconds >= 0),
  import_batch_id     uuid references chilibowl.import_batches (id),
  unique (night_id, label)
);

-- One driver in one race.
create table chilibowl.race_results (
  id               uuid primary key,
  race_id          uuid not null references chilibowl.races (id) on delete cascade,
  driver_id        uuid not null references chilibowl.drivers (id),
  car_number       text not null,                -- text, so 03 keeps its zero
  start_pos        integer not null check (start_pos > 0),
  finish_pos       integer check (finish_pos > 0),  -- null for DNS / DQ with no position
  status           text not null check (status in ('finished', 'dnf', 'dns', 'dq')),
  positions_gained integer,
  lap_time         numeric(7, 3),                -- timed sessions only (RoC qualifying)
  transferred      boolean not null default false,
  driver_name_raw  text not null,               -- spelling exactly as on the sheet
  hometown_raw     text,
  import_batch_id  uuid references chilibowl.import_batches (id),
  unique (race_id, driver_id)
);
create index race_results_driver_idx on chilibowl.race_results (driver_id);

-- Read access for the app. Members-only policies arrive with the memberships migration;
-- until then only the service role (import scripts) can read or write.
grant usage on schema chilibowl to anon, authenticated, service_role;
grant all on all tables in schema chilibowl to service_role;
grant select on all tables in schema chilibowl to anon, authenticated;
alter default privileges in schema chilibowl grant all on tables to service_role;
alter default privileges in schema chilibowl grant select on tables to anon, authenticated;

alter table chilibowl.import_batches enable row level security;
alter table chilibowl.drivers        enable row level security;
alter table chilibowl.driver_aliases enable row level security;
alter table chilibowl.match_reviews  enable row level security;
alter table chilibowl.events         enable row level security;
alter table chilibowl.nights         enable row level security;
alter table chilibowl.races          enable row level security;
alter table chilibowl.race_results   enable row level security;

-- A driver's full Chili Bowl history in one place, for driver pages.
create view chilibowl.driver_race_history with (security_invoker = true) as
select
  d.id as driver_id, d.display_name, e.year, n.day, n.is_prelim,
  r.label, r.race_type, r.main_letter, r.race_order, r.laps,
  rr.car_number, rr.start_pos, rr.finish_pos, rr.status, rr.positions_gained, rr.transferred
from chilibowl.race_results rr
join chilibowl.drivers d on d.id = rr.driver_id
join chilibowl.races r   on r.id = rr.race_id
join chilibowl.nights n  on n.id = r.night_id
join chilibowl.events e  on e.id = n.event_id;

-- After a name merge, the old driver row is left with no results and no aliases. Remove those.
-- Drivers that still have an alias (e.g. entered but never raced) are kept.
create function chilibowl.cleanup_orphan_drivers() returns integer
language sql security invoker set search_path = chilibowl as $$
  with gone as (
    delete from chilibowl.drivers d
    where not exists (select 1 from chilibowl.race_results rr where rr.driver_id = d.id)
      and not exists (select 1 from chilibowl.driver_aliases a where a.driver_id = d.id)
      and not exists (select 1 from chilibowl.match_reviews m where m.decided_driver = d.id)
    returning 1)
  select count(*)::integer from gone;
$$;
revoke execute on function chilibowl.cleanup_orphan_drivers() from public, anon, authenticated;
grant execute on function chilibowl.cleanup_orphan_drivers() to service_role;
