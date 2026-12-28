"""Load Chili Bowl night tabs (e.g. 26mon, 21sat, 98fri; 87-99 = 1900s) from the results workbook into the chilibowl schema.

Usage (PowerShell):
    python -m pip install openpyxl python-dotenv
    python scripts/import_results.py cbresults.xlsx --dry-run     # parse + check only, writes nothing
    python scripts/import_results.py cbresults.xlsx               # load into Supabase

.env needs SUPABASE_URL and SUPABASE_SERVICE_KEY (service role key; never ship it to the browser).
Safe to re-run: every row has a fixed ID built from what it is, so a rerun updates instead of duplicating.
"""
import argparse, collections, csv, json, os, re, sys, urllib.request, uuid
from pathlib import Path
import openpyxl
from parse_night import parse_rows, check
from names import normalize, key

NS = uuid.UUID('6f0a7c1e-3b8d-4c52-9f1e-c41b0b0b1987')   # fixed namespace for Chili Bowl IDs
def uid(*parts): return str(uuid.uuid5(NS, '|'.join(str(p) for p in parts)))

NIGHT_TAB = re.compile(r'^(\d\d)(mon|tue|wed|thu|fri|sat)$')
DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat']
MERGES = Path(__file__).with_name('driver_merges.csv')   # alias,canonical  (John's decisions)
ACCEPTED = Path(__file__).with_name('accepted_problems.txt')   # reviewed problems, not shown again
SPLITS = Path(__file__).with_name('driver_splits.csv')         # name,hometown,driver  (two people, one name)
SKIP = Path(__file__).with_name('skip_races.txt')              # tab + race name of races that aren't real

def race_type(label, exhibition):
    if exhibition: return 'exhibition', None
    l = label.lower()
    if l.startswith('heat'): return 'heat', None
    if l.startswith('qualifier'): return 'qualifier', None
    m = re.match(r'^([a-z]) feature', l)
    if m: return 'feature', m.group(1).upper()
    raise ValueError(f'unknown race label {label!r}')

def load_merges():
    out = {}
    if MERGES.exists():
        for row in csv.DictReader(open(MERGES, encoding='utf-8')):
            if row.get('alias') and row.get('canonical'):
                out[key(row['alias'])] = row['canonical'].strip()
    return out

def load_splits():
    """name -> [(hometown rule, driver)]. A rule is a full hometown ('Sacramento, CA') or a state ('OH')."""
    out = collections.defaultdict(list)
    if SPLITS.exists():
        for row in csv.DictReader(open(SPLITS, encoding='utf-8')):
            if row.get('name') and row.get('hometown') and row.get('driver'):
                out[key(row['name'])].append((row['hometown'].strip().lower(), row['driver'].strip()))
    return out

def split_driver(splits, raw, hometown, car=''):
    """Which person a same-name row belongs to: (driver name, problem or None).
    A rule is a full hometown ('Sacramento, CA'), a state ('OH'), or a car number ('#87C')."""
    rules = splits.get(key(raw))
    if not rules: return raw, None
    town = (hometown or '').strip().lower()
    state = town.rsplit(',', 1)[-1].strip() if ',' in town else town
    for rule, driver in rules:
        if rule.startswith('#') and rule[1:] == str(car).strip().lower(): return driver, None
        if town == rule or (len(rule) == 2 and state == rule): return driver, None
    return raw, f'{raw} from {hometown!r} in #{car} matches none of the rules in driver_splits.csv'

def build(path):
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    merges, splits = load_merges(), load_splits()
    prelim_nights = collections.defaultdict(set)   # (driver, year) -> prelim nights raced
    rows = collections.defaultdict(list)
    problems, skipped = [], []
    drivers = {}                                   # canonical key -> info
    for ws in wb.worksheets:
        m = NIGHT_TAB.match(ws.title)
        if not m: skipped.append(ws.title); continue
        sheet = list(ws.iter_rows(values_only=True))
        if len(sheet) <= 1: skipped.append(f'{ws.title} (empty)'); continue
        yy = int(m.group(1)); year, day = (1900 + yy if yy >= 87 else 2000 + yy), m.group(2)   # first Chili Bowl: 1987
        cls, races, flags = parse_rows(sheet)
        skip = {l.strip() for l in open(SKIP, encoding='utf-8') if l.strip() and not l.startswith('#')} if SKIP.exists() else set()
        races = [r for r in races if f"{ws.title} {r['name']}" not in skip]
        problems += [f'{ws.title}: {f}' for f in flags + check(races)]
        batch = uid('batch', Path(path).name, ws.title)
        event, night = uid('event', year), uid('night', year, day)
        rows['import_batches'].append({'id': batch, 'source_file': Path(path).name, 'source_tab': ws.title,
                                       'row_count': sum(len(r['results']) for r in races)})
        rows['events'].append({'id': event, 'year': year})
        rows['nights'].append({'id': night, 'event_id': event, 'day': day, 'source_tab': ws.title})
        for order, r in enumerate(races, 1):
            rtype, letter = race_type(r['name'], r['exhibition'])
            race = uid('race', year, day, r['name'])
            rows['races'].append({'id': race, 'night_id': night, 'class': cls or 'Midgets', 'label': r['name'],
                                  'race_type': rtype, 'main_letter': letter, 'race_order': order,
                                  'laps': r['laps'], 'sponsor': r['sponsor'], 'is_timed': r['timed'],
                                  'import_batch_id': batch})
            for x in r['results']:
                raw = x['driver']
                ident, why = split_driver(splits, raw, x['hometown'], x['car'])   # same name, different person
                if why and f'{ws.title}: {why}' not in problems: problems.append(f'{ws.title}: {why}')
                canon = merges.get(key(ident), ident)
                k = key(canon)
                d = drivers.setdefault(k, {'id': uid('driver', k), 'spellings': collections.Counter(),
                                           'canonical': None, 'latest': (0, 0, None)})
                d['spellings'][raw if ident == raw else ident] += 1
                if day != 'sat' and rtype != 'exhibition' and x['status'] != 'DNS': prelim_nights[(canon, year)].add(day)
                if canon != raw: d['canonical'] = canon
                when = (year, DAYS.index(day), x['hometown'] or None)
                if when[:2] >= d['latest'][:2] and when[2]: d['latest'] = when
                # result ID comes from the race + the name as written, so it stays put if the driver is merged later
                rows['race_results'].append({
                    'id': uid('result', race, key(ident)), 'race_id': race, 'driver_id': d['id'],
                    'car_number': x['car'], 'start_pos': x['start'], 'finish_pos': x['finish'],
                    'status': x['status'].lower(), 'positions_gained': x['gained'], 'lap_time': x['time'],
                    'transferred': x['transferred'], 'driver_name_raw': raw, 'hometown_raw': x['hometown'],
                    'import_batch_id': batch})
    for (name, year), days in sorted(prelim_nights.items()):
        if len(days) > 1:
            problems.append(f'{year}: {name} raced {len(days)} prelim nights ({", ".join(sorted(days, key=DAYS.index))}); '
                            'two drivers with one name? Add a line to driver_splits.csv')
    for k, d in drivers.items():
        base, suffix = k.split('|')
        name = d['canonical'] or d['spellings'].most_common(1)[0][0]
        rows['drivers'].append({'id': d['id'], 'display_name': name, 'normalized_name': base,
                                'suffix': suffix, 'hometown': d['latest'][2]})
        if d['canonical']: d['spellings'][d['canonical']] += 0   # preferred name resolves too
        for s in d['spellings']:
            rows['driver_aliases'].append({'driver_id': d['id'], 'alias': s,
                                           'normalized_alias': key(s), 'source': 'results_import'})
    # dedupe events (one per year, several tabs)
    rows['events'] = list({e['id']: e for e in rows['events']}.values())
    return rows, problems, skipped

def keep_lists(rows):
    keep = collections.defaultdict(lambda: {'races': [], 'results': []})
    for r in rows['races']: keep[r['import_batch_id']]['races'].append(r['id'])
    for r in rows['race_results']: keep[r['import_batch_id']]['results'].append(r['id'])
    return keep

ORDER = ['import_batches', 'events', 'nights', 'drivers', 'driver_aliases', 'races', 'race_results']
CONFLICT = {'driver_aliases': 'normalized_alias'}

def rest_upsert(table, data, url, key_):
    for i in range(0, len(data), 500):
        chunk = data[i:i + 500]
        q = f'?on_conflict={CONFLICT[table]}' if table in CONFLICT else ''
        req = urllib.request.Request(f'{url}/rest/v1/{table}{q}', method='POST', data=json.dumps(chunk).encode(),
            headers={'apikey': key_, 'Authorization': f'Bearer {key_}', 'Content-Type': 'application/json',
                     'Content-Profile': 'chilibowl', 'Prefer': 'resolution=merge-duplicates,return=minimal'})
        try: urllib.request.urlopen(req).read()
        except urllib.error.HTTPError as e:
            sys.exit(f'{table} rows {i}-{i + len(chunk)}: HTTP {e.code} {e.read().decode()[:500]}')

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('workbook'); ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--pg', help='Postgres URL to load directly instead of the REST API (testing)')
    a = ap.parse_args()
    rows, problems, skipped = build(a.workbook)
    print('Tabs skipped:', ', '.join(skipped) or 'none')
    for t in ORDER: print(f'  {t:<15} {len(rows[t]):>6} rows')
    accepted = set()
    if ACCEPTED.exists():
        accepted = {l.strip() for l in open(ACCEPTED, encoding='utf-8') if l.strip() and not l.startswith('#')}
    new = [p for p in problems if p not in accepted]
    print(f'Problems for review ({len(new)}, plus {len(problems) - len(new)} already accepted):')
    for p in new: print('  -', p)
    if a.dry_run: return
    if a.pg:
        import psycopg2, psycopg2.extras
        con = psycopg2.connect(a.pg); cur = con.cursor()
        for t in ORDER:
            if not rows[t]: continue
            cols = list(rows[t][0]); conflict = CONFLICT.get(t, 'id')
            upd = ', '.join(f'{c} = excluded.{c}' for c in cols if c != conflict)
            psycopg2.extras.execute_values(cur,
                f'insert into chilibowl.{t} ({", ".join(cols)}) values %s on conflict ({conflict}) do update set {upd}',
                [tuple(r[c] for c in cols) for r in rows[t]], page_size=1000)
        pruned = 0
        for batch, k in keep_lists(rows).items():
            cur.execute('select chilibowl.prune_batch(%s, %s::uuid[], %s::uuid[])', (batch, k['races'], k['results']))
            pruned += cur.fetchone()[0]
        cur.execute('select chilibowl.prune_import_aliases(%s::text[])', ([r['normalized_alias'] for r in rows['driver_aliases']],))
        pruned += cur.fetchone()[0]
        cur.execute('select chilibowl.cleanup_orphan_drivers()'); removed = cur.fetchone()[0]
        con.commit(); print('Loaded into', a.pg, f'(removed {pruned} stale rows, {removed} merged-away drivers)'); return
    from dotenv import load_dotenv; load_dotenv()
    url, key_ = os.environ['SUPABASE_URL'].rstrip('/'), os.environ['SUPABASE_SERVICE_KEY']
    for t in ORDER:
        if rows[t]: rest_upsert(t, rows[t], url, key_); print(f'  loaded {t}')
    def rpc(fn, body):
        req = urllib.request.Request(f'{url}/rest/v1/rpc/{fn}', method='POST', data=json.dumps(body).encode(),
            headers={'apikey': key_, 'Authorization': f'Bearer {key_}', 'Content-Type': 'application/json',
                     'Content-Profile': 'chilibowl'})
        return json.loads(urllib.request.urlopen(req).read() or '0')
    try:
        pruned = sum(rpc('prune_batch', {'batch': b, 'keep_races': k['races'], 'keep_results': k['results']})
                     for b, k in keep_lists(rows).items())
        pruned += rpc('prune_import_aliases', {'keep': [r['normalized_alias'] for r in rows['driver_aliases']]})
        removed = rpc('cleanup_orphan_drivers', {})
        print(f'Done. Removed {pruned} stale rows and {removed} merged-away drivers.')
    except urllib.error.HTTPError as e:
        print(f'Data loaded, but the cleanup step failed (HTTP {e.code}: {e.read().decode()[:300]}).')
        print('Run supabase/migrations/0002_prune_stale_rows.sql in the SQL Editor (again is fine), then rerun this import.')

if __name__ == '__main__':
    main()
    if not any(x in sys.argv for x in ('--dry-run', '--pg', '--backtest')):
        from refresh_site import refresh_site; refresh_site()
