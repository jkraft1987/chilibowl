-- Race notes: a member's private notes on a driver in a specific race (Chili Bowl or Shootout), from rewatches.
-- A member can share all his notes, read-only, with another premium member's email.
-- Safe to run again. Remove with: drop table chilibowl.race_notes, chilibowl.note_shares cascade;

-- Every race and every lineup, both events, for the notes page's race picker (read with the service key, like the boards).
create or replace view chilibowl.race_catalog with (security_invoker = true) as
select 'chilibowl'::text as event, r.id as race_id, e.year, n.day, r.label, r.race_type, r.main_letter, r.race_order, v.url as video_url
from chilibowl.races r join chilibowl.nights n on n.id = r.night_id join chilibowl.events e on e.id = n.event_id
left join chilibowl.race_videos v on v.race_id = r.id
union all
select 'shootout', s.id, s.year, s.division_key, s.division || ' · ' || s.race_label, s.race_type, s.main_letter, s.race_no, null
from chilibowl.shootout_races s;

create or replace view chilibowl.race_lineup with (security_invoker = true) as
select rr.race_id, rr.driver_id, d.display_name, rr.car_number, rr.start_pos, rr.finish_pos, rr.status
from chilibowl.race_results rr join chilibowl.drivers d on d.id = rr.driver_id
union all
select sr.race_id, sr.driver_id, d.display_name, sr.car_number, sr.start_pos, sr.finish_pos, sr.status
from chilibowl.shootout_results sr join chilibowl.drivers d on d.id = sr.driver_id;

grant select on chilibowl.race_catalog, chilibowl.race_lineup to service_role;

create table if not exists chilibowl.race_notes (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid(),
  author_email  text not null default chilibowl.my_email(),     -- shown on notes shared with others
  event         text not null check (event in ('chilibowl', 'shootout')),
  race_id       uuid not null,
  driver_id     uuid not null,
  body          text not null check (length(body) between 1 and 4000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists race_notes_user_idx on chilibowl.race_notes (user_id);
create index if not exists race_notes_driver_idx on chilibowl.race_notes (driver_id);
create index if not exists race_notes_race_idx on chilibowl.race_notes (race_id);

create table if not exists chilibowl.note_shares (
  owner_id     uuid not null default auth.uid(),
  owner_email  text not null default chilibowl.my_email(),
  email        text not null check (email = lower(email)),
  created_at   timestamptz not null default now(),
  primary key (owner_id, email)
);

alter table chilibowl.race_notes  enable row level security;
alter table chilibowl.note_shares enable row level security;

create or replace function chilibowl.notes_shared_with_me(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from chilibowl.note_shares x where x.owner_id = p_owner and x.email = chilibowl.my_email())
$$;

drop policy if exists notes_own on chilibowl.race_notes;
create policy notes_own on chilibowl.race_notes for all to authenticated
  using (user_id = auth.uid() and chilibowl.is_premium())
  with check (user_id = auth.uid() and chilibowl.is_premium());
drop policy if exists notes_shared_read on chilibowl.race_notes;
create policy notes_shared_read on chilibowl.race_notes for select to authenticated
  using (chilibowl.notes_shared_with_me(user_id) and chilibowl.is_premium());

drop policy if exists note_shares_owner on chilibowl.note_shares;
create policy note_shares_owner on chilibowl.note_shares for all to authenticated
  using (owner_id = auth.uid() and chilibowl.is_premium())
  with check (owner_id = auth.uid() and chilibowl.is_premium() and email <> chilibowl.my_email());
drop policy if exists note_shares_mine on chilibowl.note_shares;
create policy note_shares_mine on chilibowl.note_shares for select to authenticated using (email = chilibowl.my_email());
drop policy if exists note_shares_leave on chilibowl.note_shares;
create policy note_shares_leave on chilibowl.note_shares for delete to authenticated using (email = chilibowl.my_email());

revoke all on chilibowl.race_notes, chilibowl.note_shares from anon;
grant select, insert, update, delete on chilibowl.race_notes, chilibowl.note_shares to authenticated;
grant all on chilibowl.race_notes, chilibowl.note_shares to service_role;
revoke execute on function chilibowl.notes_shared_with_me(uuid) from public, anon;
grant execute on function chilibowl.notes_shared_with_me(uuid) to authenticated, service_role;
