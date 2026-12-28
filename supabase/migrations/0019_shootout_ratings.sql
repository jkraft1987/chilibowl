-- Shootout driver ratings per division, fitted by scripts/shootout_ratings.py from every Shootout head-to-head.
-- rating = overall + division adjustment, on a logit scale (0 = an average Shootout driver; +1 beats an average driver
-- about 73% of the time from the same spot). evidence = weighted races in that division behind the number. Safe to run again.
create table if not exists chilibowl.shootout_ratings (
  driver_id     uuid not null references chilibowl.drivers (id) on delete cascade,
  division_key  text not null,
  rating        numeric not null,
  overall       numeric not null,
  evidence      numeric not null,
  through_year  integer not null,
  primary key (driver_id, division_key)
);
alter table chilibowl.shootout_ratings enable row level security;

-- Rank within each division among drivers with at least 1.5 races' worth of evidence there.
create or replace view chilibowl.shootout_rating_ranks with (security_invoker = true) as
select r.*, case when r.evidence >= 1.5 then rank() over (partition by r.division_key, r.evidence >= 1.5 order by r.rating desc) end as div_rank,
       count(*) filter (where r.evidence >= 1.5) over (partition by r.division_key) as div_rated
from chilibowl.shootout_ratings r;

create or replace function chilibowl.load_shootout_ratings(rows jsonb) returns integer
language plpgsql security invoker set search_path = chilibowl as $$
declare n integer;
begin
  delete from chilibowl.shootout_ratings where true;
  insert into chilibowl.shootout_ratings select * from jsonb_populate_recordset(null::chilibowl.shootout_ratings, rows);
  get diagnostics n = row_count;
  return n;
end $$;

grant all on chilibowl.shootout_ratings to service_role;
grant select on chilibowl.shootout_rating_ranks to service_role;
revoke all on chilibowl.shootout_ratings from anon, authenticated;
revoke execute on function chilibowl.load_shootout_ratings(jsonb) from public, anon, authenticated;
grant execute on function chilibowl.load_shootout_ratings(jsonb) to service_role;
