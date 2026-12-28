-- Security hardening from the December 2026 audit. Safe to run again.
--  1. Admins are matched by account id, not by the email string in the login token.
--  2. Sheets and notes can only be shared with an email that already has an account (so nobody can sign up as an
--     address that has pending shares waiting for it).
--  3. "Shared by" / "author" emails are always stamped by the database, so members can't fake who shared something.
--  4. Size limits on member data (lengths, sheet colors, per-member row caps).
--  5. The public board tables are no longer readable by anon/authenticated at all (the site reads them server-side),
--     including any table added later.

-- 1. Admins by account id ------------------------------------------------------------------------------------------
alter table chilibowl.admins add column if not exists user_id uuid;
update chilibowl.admins a set user_id = u.id from auth.users u where a.user_id is null and lower(u.email) = a.email;

create or replace function chilibowl.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from chilibowl.admins a where a.user_id = auth.uid())
$$;

-- 2 + 3. Shares only to existing accounts; stamped sender/author --------------------------------------------------------
create or replace function chilibowl.has_account(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u where lower(u.email) = lower(p_email))
$$;
revoke execute on function chilibowl.has_account(text) from public, anon, authenticated;
grant execute on function chilibowl.has_account(text) to service_role;

create or replace function chilibowl.stamp_member_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare me text := chilibowl.my_email();
begin
  -- Only member logins are stamped; the service key and the SQL Editor (no member login) can write as they like.
  if coalesce(auth.jwt() ->> 'role', '') not in ('authenticated', 'anon') then return new; end if;
  if tg_table_name = 'pick_sheet_shares' then
    if tg_op = 'INSERT' then new.shared_by := me; else new.shared_by := old.shared_by; end if;
    if (tg_op = 'INSERT' or new.email <> old.email) and not chilibowl.has_account(new.email) then
      raise exception 'No account uses that email yet. Ask them to sign up first, then share again.' using errcode = 'P0001';
    end if;
  elsif tg_table_name = 'note_shares' then
    if tg_op = 'INSERT' then new.owner_email := me; else new.owner_email := old.owner_email; end if;
    if (tg_op = 'INSERT' or new.email <> old.email) and not chilibowl.has_account(new.email) then
      raise exception 'No account uses that email yet. Ask them to sign up first, then share again.' using errcode = 'P0001';
    end if;
  elsif tg_table_name = 'race_notes' then
    if tg_op = 'INSERT' then new.author_email := me; new.user_id := auth.uid();
    else new.author_email := old.author_email; new.user_id := old.user_id; end if;
  end if;
  return new;
end $$;
revoke execute on function chilibowl.stamp_member_row() from public, anon, authenticated;

drop trigger if exists stamp_member_row on chilibowl.pick_sheet_shares;
create trigger stamp_member_row before insert or update on chilibowl.pick_sheet_shares for each row execute function chilibowl.stamp_member_row();
drop trigger if exists stamp_member_row on chilibowl.note_shares;
create trigger stamp_member_row before insert or update on chilibowl.note_shares for each row execute function chilibowl.stamp_member_row();
drop trigger if exists stamp_member_row on chilibowl.race_notes;
create trigger stamp_member_row before insert or update on chilibowl.race_notes for each row execute function chilibowl.stamp_member_row();

-- 4. Size limits -------------------------------------------------------------------------------------------------------
do $$ begin
  alter table chilibowl.pick_sheets add constraint pick_sheets_color_ok check (color in ('blue','orange','purple','teal','pink','olive'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table chilibowl.pick_marks add constraint pick_marks_sizes check (length(section) <= 30 and length(group_key) <= 20);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table chilibowl.member_access add constraint member_access_note_len check (note is null or length(note) <= 200);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table chilibowl.pick_sheet_shares add constraint shares_email_len check (length(email) <= 254);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table chilibowl.note_shares add constraint note_shares_email_len check (length(email) <= 254);
exception when duplicate_object then null; end $$;

create or replace function chilibowl.cap_member_rows() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if tg_table_name = 'pick_sheets' then
    select count(*) into n from chilibowl.pick_sheets where user_id = new.user_id;
    if n >= 50 then raise exception 'Sheet limit reached (50).' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'pick_marks' then
    select count(*) into n from chilibowl.pick_marks where sheet_id = new.sheet_id;
    if n >= 3000 then raise exception 'Too many marks on this sheet.' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'pick_sheet_shares' then
    select count(*) into n from chilibowl.pick_sheet_shares where sheet_id = new.sheet_id;
    if n >= 50 then raise exception 'Share limit reached for this sheet (50).' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'note_shares' then
    select count(*) into n from chilibowl.note_shares where owner_id = new.owner_id;
    if n >= 50 then raise exception 'Share limit reached (50).' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'race_notes' then
    select count(*) into n from chilibowl.race_notes where user_id = new.user_id;
    if n >= 5000 then raise exception 'Note limit reached (5,000).' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
revoke execute on function chilibowl.cap_member_rows() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['pick_sheets','pick_marks','pick_sheet_shares','note_shares','race_notes'] loop
    execute format('drop trigger if exists cap_member_rows on chilibowl.%I', t);
    execute format('create trigger cap_member_rows before insert on chilibowl.%I for each row execute function chilibowl.cap_member_rows()', t);
  end loop;
end $$;

-- 5. Board tables: server-side only ------------------------------------------------------------------------------------
alter default privileges in schema chilibowl revoke select on tables from anon, authenticated;
do $$ declare r record; begin
  for r in select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
           where s.nspname = 'chilibowl' and c.relkind in ('r','v','m','p')
             and c.relname not in ('admins','member_access','pick_sheets','pick_marks','pick_sheet_shares','race_notes','note_shares')
  loop
    execute format('revoke all on chilibowl.%I from anon, authenticated', r.relname);
  end loop;
end $$;
revoke all on chilibowl.admins, chilibowl.member_access, chilibowl.pick_sheets, chilibowl.pick_marks,
  chilibowl.pick_sheet_shares, chilibowl.race_notes, chilibowl.note_shares from anon;
revoke usage on schema chilibowl from anon;

-- Keep every function locked to what it was granted (re-running the dashboard "Expose" toggle can re-open them).
revoke execute on function chilibowl.my_email(), chilibowl.is_admin(), chilibowl.is_premium() from public, anon;
grant execute on function chilibowl.my_email(), chilibowl.is_admin(), chilibowl.is_premium() to authenticated, service_role;
