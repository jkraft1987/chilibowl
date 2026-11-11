-- Pool spellings that no longer point where the latest pool import says (after a name fix is
-- added or removed). Removing them lets the old, now-empty driver be cleaned up.
create or replace function chilibowl.prune_pool_aliases(keep_aliases text[], keep_drivers uuid[])
returns integer
language sql security invoker set search_path = chilibowl as $$
  with keep as (select * from unnest(keep_aliases, keep_drivers) as k(normalized_alias, driver_id)),
  gone as (
    delete from chilibowl.driver_aliases a
     where a.source = 'pool_pdf'
       and not exists (select 1 from keep k where k.normalized_alias = a.normalized_alias and k.driver_id = a.driver_id)
    returning 1)
  select count(*)::integer from gone;
$$;
revoke execute on function chilibowl.prune_pool_aliases(text[], uuid[]) from public, anon, authenticated;
grant execute on function chilibowl.prune_pool_aliases(text[], uuid[]) to service_role;
