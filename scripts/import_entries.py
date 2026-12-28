"""Load the entry lists workbook (tabs named 26, 25, ... 15) into chilibowl.entries.

Usage (PowerShell), after supabase/migrations/0007_entries.sql has been run once:
    python scripts/import_entries.py cbentries.xlsx cbresults.xlsx --dry-run
    python scripts/import_entries.py cbentries.xlsx cbresults.xlsx
The results workbook is used to match each entry to the right driver: same year and car number first,
then name. Uses the same .env as the other imports. Safe to re-run.
"""
import argparse, collections, difflib, json, os, re, sys, urllib.request
from pathlib import Path
import openpyxl
from names import normalize, key
from parse_night import cell
from entry_parts import split, load_builders
from team_names import team_key
import import_results as m

def car_and_rookie(v):
    c = cell(v); rookie = bool(re.search(r'\(R\)', c, re.I))
    return re.sub(r'\s*\(R\)\s*', '', c, flags=re.I).strip().upper(), rookie

def build(entries_path, results_path):
    res, _, _ = m.build(results_path)
    races = {r['id']: r for r in res['races']}; nights = {n['id']: n for n in res['nights']}
    year_of = {e['id']: e['year'] for e in res['events']}; name = {d['id']: d['display_name'] for d in res['drivers']}
    alias = {a['normalized_alias']: name[a['driver_id']] for a in res['driver_aliases']}
    bycar = collections.defaultdict(set)
    for x in res['race_results']:
        n = nights[races[x['race_id']]['night_id']]
        bycar[(year_of[n['event_id']], x['car_number'].upper())].add(name[x['driver_id']])
    merges, splits, builders = m.load_merges(), m.load_splits(), load_builders()
    rows = collections.defaultdict(list); drivers, aliases, events = {}, {}, {}
    report = collections.defaultdict(list)
    wb = openpyxl.load_workbook(entries_path, data_only=True, read_only=True)
    for ws in wb.worksheets:
        if not re.fullmatch(r'\d\d', ws.title.strip()):
            if ws.title.strip().lower() != 'teamlinks': report['skipped tabs'].append(ws.title)
            continue
        sheet = list(ws.iter_rows(values_only=True))
        if len(sheet) <= 1: continue
        yy = int(ws.title); y = 1900 + yy if yy >= 87 else 2000 + yy
        events[y] = {'id': m.uid('event', y), 'year': y}
        batch = m.uid('batch', Path(entries_path).name, ws.title)
        rows['import_batches'].append({'id': batch, 'source_file': Path(entries_path).name, 'source_tab': ws.title, 'row_count': len(sheet) - 1})
        for r in sheet[1:]:
            if not r or len(r) < 2 or not cell(r[1]): continue
            listed = cell(r[1]); car, rookie = car_and_rookie(r[0])
            town = ' '.join(cell(r[2]).split()) if len(r) > 2 else ''
            if listed.upper() == 'TBA': report['open seats (TBA)'].append(f'{y} #{car}'); continue
            ident, why = m.split_driver(splits, listed, town, car)
            if why: report['split rule needed'].append(f'{y} {why}')
            nm = merges.get(key(ident), ident)
            cands = [d for d in bycar.get((y, car), ()) if difflib.SequenceMatcher(None, key(d).split('|')[0], key(nm).split('|')[0]).ratio() > 0.6]
            if len(cands) == 1: driver, how = cands[0], ('name' if key(cands[0]) == key(nm) else 'car+name')
            elif key(nm) in alias and key(nm) not in splits: driver, how = alias[key(nm)], 'name'
            else: driver, how = nm, 'new'
            if how == 'car+name': report['matched by car'].append(f'{y} {listed} #{car} -> {driver}')
            base, suffix = normalize(driver); did = m.uid('driver', key(driver))
            drivers[did] = {'id': did, 'display_name': driver, 'normalized_name': base, 'suffix': suffix}
            for n_ in (driver, listed):
                k = key(n_)
                if k not in splits and k not in aliases:
                    aliases[k] = {'driver_id': did, 'alias': n_, 'normalized_alias': k, 'source': 'entry_list'}
            p = split(cell(r[3]) if len(r) > 3 else '', builders)
            rows['entries'].append({
                'id': m.uid('entry', y, key(driver), car), 'event_id': events[y]['id'], 'driver_id': did,
                'car_number': car, 'rookie': rookie, 'hometown': town or None, 'owner': p['owner'],
                'chassis': p['chassis'], 'engine': p['engine'], 'engine_builder': p['engine_builder'],
                'engine_make': p['engine_make'], 'sponsors': p['sponsors'], 'raw': cell(r[3]) if len(r) > 3 else None,
                'team_key': team_key(p['owner']) or None,
                'name_in_list': listed, 'match_method': how, 'import_batch_id': batch})
            if not p['chassis'] or not p['engine']:
                report['no chassis or engine found'].append(f"{y} {listed}: {cell(r[3]) if len(r) > 3 else ''}")
    # one row per (year, driver, car)
    rows['entries'] = list({e['id']: e for e in rows['entries']}.values())
    rows['events'] = list(events.values()); rows['drivers'] = list(drivers.values()); rows['driver_aliases'] = list(aliases.values())
    return rows, report

ORDER = ['import_batches', 'events', 'drivers', 'driver_aliases', 'entries']
KEEP_EXISTING = {'events': 'id', 'drivers': 'id', 'driver_aliases': 'normalized_alias'}

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('entries'); ap.add_argument('results')
    ap.add_argument('--dry-run', action='store_true'); ap.add_argument('--pg'); ap.add_argument('--report', help='write the full review lists to this file')
    a = ap.parse_args(); rows, report = build(a.entries, a.results)
    for t in ORDER: print(f'  {t:<15} {len(rows[t]):>6} rows')
    for k, v in report.items(): print(f'  {k}: {len(v)}')
    if a.report:
        with open(a.report, 'w', encoding='utf-8') as fh:
            for k, v in report.items(): fh.write(f'== {k} ({len(v)})\n' + ''.join(f'  {x}\n' for x in v))
        print('Review lists written to', a.report)
    if a.dry_run: return
    keep = collections.defaultdict(list)
    for e in rows['entries']: keep[e['import_batch_id']].append(e['id'])
    al = rows['driver_aliases']
    if a.pg:
        import psycopg2, psycopg2.extras
        con = psycopg2.connect(a.pg); cur = con.cursor()
        cur.execute('select chilibowl.prune_source_aliases(%s, %s::text[], %s::uuid[])',
                    ('entry_list', [x['normalized_alias'] for x in al], [x['driver_id'] for x in al])); moved = cur.fetchone()[0]
        for t in ORDER:
            cols = list(rows[t][0]); conflict = KEEP_EXISTING.get(t, 'id')
            action = 'do nothing' if t in KEEP_EXISTING else 'do update set ' + ', '.join(f'{c} = excluded.{c}' for c in cols if c != 'id')
            psycopg2.extras.execute_values(cur, f'insert into chilibowl.{t} ({", ".join(cols)}) values %s on conflict ({conflict}) {action}',
                                           [tuple(r[c] for c in cols) for r in rows[t]], page_size=1000)
        pruned = 0
        for b, ids in keep.items():
            cur.execute('select chilibowl.prune_entry_batch(%s, %s::uuid[])', (b, ids)); pruned += cur.fetchone()[0]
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
    moved = rpc('prune_source_aliases', {'src': 'entry_list', 'keep_aliases': [x['normalized_alias'] for x in al], 'keep_drivers': [x['driver_id'] for x in al]})
    for t in ORDER:
        res = 'ignore-duplicates' if t in KEEP_EXISTING else 'merge-duplicates'
        q = f'?on_conflict={KEEP_EXISTING[t]}' if t in KEEP_EXISTING else ''
        for i in range(0, len(rows[t]), 500):
            req = urllib.request.Request(f'{url}/rest/v1/{t}{q}', method='POST', data=json.dumps(rows[t][i:i + 500]).encode(),
                                         headers={**hdr, 'Prefer': f'resolution={res},return=minimal'})
            try: urllib.request.urlopen(req).read()
            except urllib.error.HTTPError as e: sys.exit(f'{t} rows {i}+: HTTP {e.code} {e.read().decode()[:500]}')
        print(f'  loaded {t}')
    pruned = sum(rpc('prune_entry_batch', {'batch': b, 'keep': ids}) for b, ids in keep.items())
    removed = rpc('cleanup_orphan_drivers', {})
    print(f'Done. Removed {pruned} stale entries, {moved} old spellings, {removed} empty drivers.')

if __name__ == '__main__':
    main()
    if not any(x in sys.argv for x in ('--dry-run', '--pg', '--backtest')):
        from refresh_site import refresh_site; refresh_site()
