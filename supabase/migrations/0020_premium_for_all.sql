-- One switch to make every premium feature (sheet builder, sharing, race notes) free for anyone signed in.
-- Turn on:  update chilibowl.site_settings set value = 'true'  where key = 'premium_for_all';
-- Turn off: update chilibowl.site_settings set value = 'false' where key = 'premium_for_all';
-- The comp list (member_access) is kept either way. Members still only ever see their own (or shared) sheets and notes.
create table if not exists chilibowl.site_settings (key text primary key, value text not null);
alter table chilibowl.site_settings enable row level security;
insert into chilibowl.site_settings values ('premium_for_all', 'false') on conflict (key) do nothing;
revoke all on chilibowl.site_settings from anon, authenticated;
grant all on chilibowl.site_settings to service_role;

create or replace function chilibowl.is_premium() returns boolean
language sql stable security definer set search_path = '' as $$
  select chilibowl.my_email() <> '' and (
    chilibowl.is_admin()
    or exists (select 1 from chilibowl.site_settings s where s.key = 'premium_for_all' and s.value = 'true')
    or exists (select 1 from chilibowl.member_access m
               where m.email = chilibowl.my_email() and (m.expires_at is null or m.expires_at > now())))
$$;
revoke execute on function chilibowl.is_premium() from public, anon;
grant execute on function chilibowl.is_premium() to authenticated, service_role;
