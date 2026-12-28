"""Load data/pool_groups.csv (pool groups from the operator's PDFs) into the chilibowl schema.

Usage (PowerShell), after supabase/migrations/0003_pool_groups.sql has been run once:
    python scripts/import_pool.py --dry-run
    python scripts/import_pool.py
Uses the same .env as import_results.py. Safe to re-run.
"""
import argparse, collections, csv, json, os, sys, urllib.request
from pathlib import Path
from names import normalize, key
import import_results as m

CSV = Path(__file__).resolve().parent.parent / 'data' / 'pool_groups.csv'

def build(path=CSV):
    rows = collections.defaultdict(list)
    splits = set(m.load_splits()); merges = m.load_merges()
    drivers, aliases, groups, events, nights = {}, {}, {}, {}, {}
    for r in csv.DictReader(open(path, encoding='utf-8')):
        y = int(r['year']); night = r['night'] or None
        events[y] = {'id': m.uid('event', y), 'year': y}
        batch = m.uid('batch', 'pool_groups.csv', y)
        rows['import_batches'].append({'id': batch, 'source_file': 'pool_groups.csv', 'source_tab': str(y), 'row_count': None})
        gnight = night if r['kind'] == 'night' else None
        if gnight: nights[(y, gnight)] = {'id': m.uid('night', y, gnight), 'event_id': events[y]['id'], 'day': gnight}
        gid = m.uid('pool_group', y, r['group'], gnight or '')
        groups[gid] = {'id': gid, 'event_id': events[y]['id'], 'label': r['group'], 'kind': r['kind'],
                       'night_id': nights[(y, gnight)]['id'] if gnight else None}
        if r['match'] != 'car+name':   # re-check the name fixes, so adding or deleting a line in driver_merges.csv takes effect
            fixed = merges.get(key(r['name_in_pdf']), r['name_in_pdf'])
            if key(fixed) != key(r['driver']): r['driver'] = fixed
        base, suffix = normalize(r['driver'])
        did = m.uid('driver', key(r['driver']))
        drivers[did] = {'id': did, 'display_name': r['driver'], 'normalized_name': base, 'suffix': suffix}
        for nm in (r['driver'], r['name_in_pdf']):
            k = key(nm)
            if k in splits or k in aliases: continue            # a shared plain name can't point at one driver
            aliases[k] = {'driver_id': did, 'alias': nm, 'normalized_alias': k, 'source': 'pool_pdf'}
        rows['pool_entries'].append({
            'id': m.uid('pool_entry', y, r['group'], gnight or '', key(r['driver'])), 'pool_group_id': gid,
            'driver_id': did, 'car_number': r['car'], 'name_in_pdf': r['name_in_pdf'], 'listed_night': night,
            'rookie': r['rookie'] == 'y', 'match_method': r['match'], 'import_batch_id': batch})
    rows['import_batches'] = list({b['id']: b for b in rows['import_batches']}.values())
    for b in rows['import_batches']: b['row_count'] = sum(1 for e in rows['pool_entries'] if e['import_batch_id'] == b['id'])
    rows['events'] = list(events.values()); rows['nights'] = list(nights.values())
    rows['drivers'] = list(drivers.values()); rows['driver_aliases'] = list(aliases.values())
    rows['pool_groups'] = list(groups.values())
    return rows

ORDER = ['import_batches', 'events', 'nights', 'drivers', 'driver_aliases', 'pool_groups', 'pool_entries']
# existing rows win for these (don't overwrite a results driver's name, hometown or aliases)
KEEP_EXISTING = {'events': 'id', 'nights': 'id', 'drivers': 'id', 'driver_aliases': 'normalized_alias'}

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--dry-run', action='store_true'); ap.add_argument('--pg')
    a = ap.parse_args(); rows = build()
    for t in ORDER: print(f'  {t:<15} {len(rows[t]):>6} rows')
    if a.dry_run: return
    keep = collections.defaultdict(list)
    for e in rows['pool_entries']: keep[e['import_batch_id']].append(e['id'])
    if a.pg:
        import psycopg2, psycopg2.extras
        con = psycopg2.connect(a.pg); cur = con.cursor()
        al = rows['driver_aliases']
        cur.execute('select chilibowl.prune_pool_aliases(%s::text[], %s::uuid[])',
                    ([x['normalized_alias'] for x in al], [x['driver_id'] for x in al])); moved = cur.fetchone()[0]
        for t in ORDER:
            cols = list(rows[t][0]); conflict = KEEP_EXISTING.get(t, 'id')
            action = 'do nothing' if t in KEEP_EXISTING else 'do update set ' + ', '.join(f'{c} = excluded.{c}' for c in cols if c != 'id')
            psycopg2.extras.execute_values(cur, f'insert into chilibowl.{t} ({", ".join(cols)}) values %s on conflict ({conflict}) {action}',
                                           [tuple(r[c] for c in cols) for r in rows[t]], page_size=1000)
        pruned = 0
        for b, ids in keep.items():
            cur.execute('select chilibowl.prune_pool_batch(%s, %s::uuid[])', (b, ids)); pruned += cur.fetchone()[0]
        cur.execute('select chilibowl.cleanup_orphan_drivers()'); removed = cur.fetchone()[0]
        con.commit(); print('Loaded into', a.pg, f'(removed {pruned} stale entries, {moved} old spellings, {removed} empty drivers)'); return
    from dotenv import load_dotenv; load_dotenv()
    url, key_ = os.environ['SUPABASE_URL'].rstrip('/'), os.environ['SUPABASE_SERVICE_KEY']
    hdr = {'apikey': key_, 'Authorization': f'Bearer {key_}', 'Content-Type': 'application/json', 'Content-Profile': 'chilibowl'}
    def rpc(fn, body):
        req = urllib.request.Request(f'{url}/rest/v1/rpc/{fn}', method='POST', data=json.dumps(body).encode(), headers=hdr)
        try: return json.loads(urllib.request.urlopen(req).read() or '0')
        except urllib.error.HTTPError as e:
            sys.exit(f'{fn}: HTTP {e.code} {e.read().decode()[:300]}\nRun the newest files in supabase/migrations in the SQL Editor, then re-run.')
    al = rows['driver_aliases']
    moved = rpc('prune_pool_aliases', {'keep_aliases': [x['normalized_alias'] for x in al], 'keep_drivers': [x['driver_id'] for x in al]})
    for t in ORDER:
        res = 'ignore-duplicates' if t in KEEP_EXISTING else 'merge-duplicates'
        q = f'?on_conflict={KEEP_EXISTING[t]}' if t in KEEP_EXISTING else ''
        for i in range(0, len(rows[t]), 500):
            req = urllib.request.Request(f'{url}/rest/v1/{t}{q}', method='POST', data=json.dumps(rows[t][i:i + 500]).encode(),
                                         headers={**hdr, 'Prefer': f'resolution={res},return=minimal'})
            try: urllib.request.urlopen(req).read()
            except urllib.error.HTTPError as e: sys.exit(f'{t} rows {i}+: HTTP {e.code} {e.read().decode()[:500]}')
        print(f'  loaded {t}')
    pruned = sum(rpc('prune_pool_batch', {'batch': b, 'keep': ids}) for b, ids in keep.items())
    removed = rpc('cleanup_orphan_drivers', {})
    print(f'Done. Removed {pruned} stale entries, {moved} old spellings, {removed} empty drivers.')

if __name__ == '__main__':
    main()
    if not any(x in sys.argv for x in ('--dry-run', '--pg', '--backtest')):
        from refresh_site import refresh_site; refresh_site()
