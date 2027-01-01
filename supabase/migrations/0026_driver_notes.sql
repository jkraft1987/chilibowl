-- Driver notes: a member's standing notes on each driver on the Chili Bowl entry list (not tied to a race).
-- Notes live in a notebook (one per member per year for now), so a notebook can later be shared the way pick sheets are.
-- Safe to run again. Remove with: drop table chilibowl.driver_notes, chilibowl.driver_notebooks cascade;

create table if not exists chilibowl.driver_notebooks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid(),
  year        integer not null,
  name        text not null default 'My notes' check (length(name) between 1 and 40),
  created_at  timestamptz not null default now()
);
create index if not exists driver_notebooks_user_idx on chilibowl.driver_notebooks (user_id, year);

create table if not exists chilibowl.driver_notes (
  book_id     uuid not null references chilibowl.driver_notebooks (id) on delete cascade,
  driver_id   uuid not null,
  body        text not null check (length(body) between 1 and 4000),
  updated_at  timestamptz not null default now(),
  primary key (book_id, driver_id)
);

alter table chilibowl.driver_notebooks enable row level security;
alter table chilibowl.driver_notes     enable row level security;

create or replace function chilibowl.owns_notebook(p_book uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from chilibowl.driver_notebooks b where b.id = p_book and b.user_id = auth.uid())
$$;
revoke execute on function chilibowl.owns_notebook(uuid) from public, anon;
grant execute on function chilibowl.owns_notebook(uuid) to authenticated, service_role;

drop policy if exists notebooks_own on chilibowl.driver_notebooks;
create policy notebooks_own on chilibowl.driver_notebooks for all to authenticated
  using (user_id = auth.uid() and chilibowl.is_premium())
  with check (user_id = auth.uid() and chilibowl.is_premium());
drop policy if exists driver_notes_own on chilibowl.driver_notes;
create policy driver_notes_own on chilibowl.driver_notes for all to authenticated
  using (chilibowl.owns_notebook(book_id) and chilibowl.is_premium())
  with check (chilibowl.owns_notebook(book_id) and chilibowl.is_premium());

-- The owner can't be changed, and there are limits on how many notebooks and notes one member keeps.
create or replace function chilibowl.guard_driver_notes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if coalesce(auth.jwt() ->> 'role', '') not in ('authenticated', 'anon') then return new; end if;
  if tg_table_name = 'driver_notebooks' then
    if tg_op = 'INSERT' then
      new.user_id := auth.uid();
      select count(*) into n from chilibowl.driver_notebooks where user_id = new.user_id;
      if n >= 20 then raise exception 'Notebook limit reached (20).' using errcode = 'P0001'; end if;
    else new.user_id := old.user_id; end if;
  elsif tg_op = 'INSERT' then
    select count(*) into n from chilibowl.driver_notes where book_id = new.book_id;
    if n >= 2000 then raise exception 'Note limit reached for this notebook.' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
revoke execute on function chilibowl.guard_driver_notes() from public, anon, authenticated;
drop trigger if exists guard_driver_notes on chilibowl.driver_notebooks;
create trigger guard_driver_notes before insert or update on chilibowl.driver_notebooks for each row execute function chilibowl.guard_driver_notes();
drop trigger if exists guard_driver_notes on chilibowl.driver_notes;
create trigger guard_driver_notes before insert on chilibowl.driver_notes for each row execute function chilibowl.guard_driver_notes();

revoke all on chilibowl.driver_notebooks, chilibowl.driver_notes from anon;
grant select, insert, update, delete on chilibowl.driver_notebooks, chilibowl.driver_notes to authenticated;
grant all on chilibowl.driver_notebooks, chilibowl.driver_notes to service_role;
