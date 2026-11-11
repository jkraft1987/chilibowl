-- Video reference links: one timestamped link per race, loaded from the cbvidref workbook.
-- Kept in its own table keyed by race id (race ids never change between imports), so re-running the
-- results import never touches the links, and re-running the video import never touches results.

create table chilibowl.race_videos (
  race_id uuid primary key,
  url text not null check (url ~ '^https?://')
);
alter table chilibowl.race_videos enable row level security;

-- Replace every link with the given set: [{"race_id": "...", "url": "..."}, ...]
create function chilibowl.load_videos(rows jsonb) returns integer
language plpgsql security invoker set search_path = chilibowl as $$
declare n integer;
begin
  delete from chilibowl.race_videos where true;
  insert into chilibowl.race_videos (race_id, url)
  select (x->>'race_id')::uuid, x->>'url' from jsonb_array_elements(rows) x;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function chilibowl.load_videos(jsonb) from public, anon, authenticated;
grant execute on function chilibowl.load_videos(jsonb) to service_role;

-- Same view as before with video_url added on the end.
create or replace view chilibowl.driver_race_history with (security_invoker = true) as
select
  d.id as driver_id, d.display_name, e.year, n.day, n.is_prelim,
  r.label, r.race_type, r.main_letter, r.race_order, r.laps,
  rr.car_number, rr.start_pos, rr.finish_pos, rr.status, rr.positions_gained, rr.transferred,
  v.url as video_url
from chilibowl.race_results rr
join chilibowl.drivers d on d.id = rr.driver_id
join chilibowl.races r   on r.id = rr.race_id
join chilibowl.nights n  on n.id = r.night_id
join chilibowl.events e  on e.id = n.event_id
left join chilibowl.race_videos v on v.race_id = r.id;
