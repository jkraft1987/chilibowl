-- Sharing pick sheets between members: the owner invites an email to view or edit one sheet. The invited member sees it in
-- his builder (with its locks counted in his tags, exposure and the pool-rule check); with edit he can change its marks too.
-- Only explicit invites; both members need premium. Safe to run again. Remove with: drop table chilibowl.pick_sheet_shares cascade;

create table if not exists chilibowl.pick_sheet_shares (
  sheet_id    uuid not null references chilibowl.pick_sheets (id) on delete cascade,
  email       text not null check (email = lower(email)),
  can_edit    boolean not null default false,
  shared_by   text not null default chilibowl.my_email(),   -- owner's email, shown to the invited member
  created_at  timestamptz not null default now(),
  primary key (sheet_id, email)
);
alter table chilibowl.pick_sheet_shares enable row level security;

-- Helpers that read past row-level security, so the sheet, mark and share rules can refer to each other without looping.
create or replace function chilibowl.owns_sheet(p_sheet uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from chilibowl.pick_sheets s where s.id = p_sheet and s.user_id = auth.uid())
$$;
create or replace function chilibowl.shared_sheet(p_sheet uuid, p_edit boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from chilibowl.pick_sheet_shares x
                 where x.sheet_id = p_sheet and x.email = chilibowl.my_email() and (x.can_edit or not p_edit))
$$;

-- Shares: the sheet's owner manages them; the invited member can see his own and remove himself (leave).
drop policy if exists shares_owner on chilibowl.pick_sheet_shares;
create policy shares_owner on chilibowl.pick_sheet_shares for all to authenticated
  using (chilibowl.owns_sheet(sheet_id) and chilibowl.is_premium())
  with check (chilibowl.owns_sheet(sheet_id) and chilibowl.is_premium() and email <> chilibowl.my_email());
drop policy if exists shares_mine_read on chilibowl.pick_sheet_shares;
create policy shares_mine_read on chilibowl.pick_sheet_shares for select to authenticated using (email = chilibowl.my_email());
drop policy if exists shares_mine_leave on chilibowl.pick_sheet_shares;
create policy shares_mine_leave on chilibowl.pick_sheet_shares for delete to authenticated using (email = chilibowl.my_email());

-- A shared sheet can be read by the invited member (renaming and deleting stay with the owner).
drop policy if exists sheets_shared_read on chilibowl.pick_sheets;
create policy sheets_shared_read on chilibowl.pick_sheets for select to authenticated
  using (chilibowl.shared_sheet(id, false) and chilibowl.is_premium());

-- Its marks: read with a view share, changed with an edit share.
drop policy if exists marks_shared_read on chilibowl.pick_marks;
create policy marks_shared_read on chilibowl.pick_marks for select to authenticated
  using (chilibowl.shared_sheet(sheet_id, false) and chilibowl.is_premium());
drop policy if exists marks_shared_write on chilibowl.pick_marks;
create policy marks_shared_write on chilibowl.pick_marks for all to authenticated
  using (chilibowl.shared_sheet(sheet_id, true) and chilibowl.is_premium())
  with check (chilibowl.shared_sheet(sheet_id, true) and chilibowl.is_premium());

revoke all on chilibowl.pick_sheet_shares from anon;
grant select, insert, update, delete on chilibowl.pick_sheet_shares to authenticated;
grant all on chilibowl.pick_sheet_shares to service_role;
revoke execute on function chilibowl.owns_sheet(uuid), chilibowl.shared_sheet(uuid, boolean) from public, anon;
grant execute on function chilibowl.owns_sheet(uuid), chilibowl.shared_sheet(uuid, boolean) to authenticated, service_role;
