-- Every pool entry's picks (from the operator's response sheet), for the admin-only standings page. The rows themselves
-- are private and are loaded from a separate file that is never committed. Server-only: no member or visitor can read it.
create table if not exists chilibowl.shootout_pool_picks (
  year       int  not null,
  entrant    text not null,
  tiebreaker text,
  section    text not null,
  group_no   int  not null,
  driver_id  uuid not null references chilibowl.drivers(id) on delete cascade,
  primary key (year, entrant, section, group_no)
);
alter table chilibowl.shootout_pool_picks enable row level security;
revoke all on chilibowl.shootout_pool_picks from anon, authenticated;
grant all on chilibowl.shootout_pool_picks to service_role;
