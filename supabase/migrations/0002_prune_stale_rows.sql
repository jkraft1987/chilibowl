-- When a re-import changes how rows are identified (a driver merge or split, a renamed race),
-- the old copies are left behind. These functions remove what the latest run no longer produces.
-- Only the import script (service role) may call them. Safe to run this file more than once.

-- Rows from one import batch (one tab) that the latest run did not produce.
create or replace function chilibowl.prune_batch(batch uuid, keep_races uuid[], keep_results uuid[])
returns integer
language plpgsql security invoker set search_path = chilibowl as $$
declare n_results integer; n_races integer;
begin
  delete from chilibowl.race_results
   where import_batch_id = batch and not (id = any (keep_results));
  get diagnostics n_results = row_count;
  delete from chilibowl.races
   where import_batch_id = batch and not (id = any (keep_races));
  get diagnostics n_races = row_count;
  return n_results + n_races;
end;
$$;

-- Name spellings the results import created that it no longer produces (e.g. after a split).
-- Aliases from other sources (groups, entries, manual fixes) are never touched.
create or replace function chilibowl.prune_import_aliases(keep text[])
returns integer
language sql security invoker set search_path = chilibowl as $$
  with gone as (
    delete from chilibowl.driver_aliases
     where source = 'results_import' and not (normalized_alias = any (keep))
    returning 1)
  select count(*)::integer from gone;
$$;

revoke execute on function chilibowl.prune_batch(uuid, uuid[], uuid[]) from public, anon, authenticated;
revoke execute on function chilibowl.prune_import_aliases(text[]) from public, anon, authenticated;
grant execute on function chilibowl.prune_batch(uuid, uuid[], uuid[]) to service_role;
grant execute on function chilibowl.prune_import_aliases(text[]) to service_role;
