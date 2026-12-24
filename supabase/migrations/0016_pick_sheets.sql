-- Member accounts: premium access you grant by email, and pick sheets (the team builder).
-- This is the first part of the site that signed-in visitors read and write themselves, through Supabase Auth and the
-- public key, so every row here is guarded by row-level security: a member only ever sees and changes his own sheets,
-- and only while his email has premium access. Admins (emails in chilibowl.admins) manage the access list.
-- Safe to run again. Run it after 0014/0015 (those re-lock every function; this re-opens the three below to signed-in members).

create table if not exists chilibowl.admins (
  email text primary key check (email = lower(email))
);

create table if not exists chilibowl.member_access (
  email       text primary key check (email = lower(email)),
  tier        text not null default 'premium' check (tier in ('premium')),
  expires_at  timestamptz,                          -- null = no end date
  note        text,                                 -- e.g. 'Shootout test', 'comp'
  granted_at  timestamptz not null default now()
);

create table if not exists chilibowl.pick_sheets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid(),
  pool        text not null check (pool in ('shootout', 'chilibowl')),
  year        integer not null,
  name        text not null check (length(name) between 1 and 40),
  tag         text not null check (length(tag) between 1 and 4),
  color       text not null default 'blue',
  sort        integer not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists pick_sheets_user_idx on chilibowl.pick_sheets (user_id, pool, year);

create table if not exists chilibowl.pick_marks (
  sheet_id    uuid not null references chilibowl.pick_sheets (id) on delete cascade,
  section     text not null,                        -- pool section, e.g. 'quad', 'winged_outlaw'
  group_key   text not null,                        -- group within the section, e.g. '3'
  driver_id   uuid not null,
  mark        text not null check (mark in ('out', 'short', 'lock')),
  updated_at  timestamptz not null default now(),
  primary key (sheet_id, section, driver_id)
);
create unique index if not exists pick_marks_one_lock on chilibowl.pick_marks (sheet_id, section, group_key) where mark = 'lock';

alter table chilibowl.admins        enable row level security;
alter table chilibowl.member_access enable row level security;
alter table chilibowl.pick_sheets   enable row level security;
alter table chilibowl.pick_marks    enable row level security;

-- Who is asking, from the signed-in session.
create or replace function chilibowl.my_email() returns text
language sql stable set search_path = '' as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create or replace function chilibowl.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from chilibowl.admins a where a.email = chilibowl.my_email())
$$;

create or replace function chilibowl.is_premium() returns boolean
language sql stable security definer set search_path = '' as $$
  select chilibowl.is_admin() or exists (
    select 1 from chilibowl.member_access m
    where m.email = chilibowl.my_email() and (m.expires_at is null or m.expires_at > now()))
$$;

-- Policies. Drop-and-create so the file can run again.
drop policy if exists admins_read on chilibowl.admins;
create policy admins_read on chilibowl.admins for select to authenticated using (chilibowl.is_admin());

drop policy if exists access_admin on chilibowl.member_access;
create policy access_admin on chilibowl.member_access for all to authenticated
  using (chilibowl.is_admin()) with check (chilibowl.is_admin());

drop policy if exists sheets_own on chilibowl.pick_sheets;
create policy sheets_own on chilibowl.pick_sheets for all to authenticated
  using (user_id = auth.uid() and chilibowl.is_premium())
  with check (user_id = auth.uid() and chilibowl.is_premium());

drop policy if exists marks_own on chilibowl.pick_marks;
create policy marks_own on chilibowl.pick_marks for all to authenticated
  using (exists (select 1 from chilibowl.pick_sheets s where s.id = sheet_id and s.user_id = auth.uid()) and chilibowl.is_premium())
  with check (exists (select 1 from chilibowl.pick_sheets s where s.id = sheet_id and s.user_id = auth.uid()) and chilibowl.is_premium());

-- Grants: signed-in members get table rights (row-level security above decides which rows); the public key gets nothing.
revoke all on chilibowl.admins, chilibowl.member_access, chilibowl.pick_sheets, chilibowl.pick_marks from anon;
grant select on chilibowl.admins to authenticated;
grant select, insert, update, delete on chilibowl.member_access, chilibowl.pick_sheets, chilibowl.pick_marks to authenticated;
grant all on chilibowl.admins, chilibowl.member_access, chilibowl.pick_sheets, chilibowl.pick_marks to service_role;

revoke execute on function chilibowl.my_email(), chilibowl.is_admin(), chilibowl.is_premium() from public, anon;
grant execute on function chilibowl.my_email(), chilibowl.is_admin(), chilibowl.is_premium() to authenticated, service_role;
