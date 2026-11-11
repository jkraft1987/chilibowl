-- Supabase blocks DELETE without a WHERE clause on API calls; say "every row" explicitly. Safe to run again.
create or replace function chilibowl.load_teams(ops jsonb, names jsonb) returns integer
language plpgsql security invoker set search_path = chilibowl as $$
begin
  delete from chilibowl.team_names where true;
  delete from chilibowl.operations where true;
  insert into chilibowl.operations (id, name)
    select (o->>'id')::uuid, o->>'name' from jsonb_array_elements(ops) o;
  insert into chilibowl.team_names (key, name, operation_id)
    select n->>'key', n->>'name', (n->>'operation_id')::uuid from jsonb_array_elements(names) n;
  return (select count(*) from chilibowl.operations);
end;
$$;
