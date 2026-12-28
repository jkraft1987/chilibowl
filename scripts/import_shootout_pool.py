"""Load Tulsa Shootout pool groups from the pool operator's workbook (e.g. "2027 Tulsa Shootout Pool.xlsx").

Usage (PowerShell):
    py scripts/import_shootout_pool.py "2027 Tulsa Shootout Pool.xlsx" --dry-run
    py scripts/import_shootout_pool.py "2027 Tulsa Shootout Pool.xlsx"
Several files at once is fine (one per year). The year comes from the file name or the sheet's title line; the site labels a
Shootout by the year it starts (December), so give --year when the file is named for the year it ends:
    py scripts/import_shootout_pool.py "2027 Tulsa Shootout Pool.xlsx" --year 2026
--remove-year Y deletes a pool year loaded under the wrong label.

Each section starts with a title line (Quadruple Picks, Winged Outlaws, Non-Wing Outlaws, Winged "A" Class,
Stock Non-Wing), then a "Group 1 ... Group 6" row, then picks written like "10J/31-Jett Yantis" under each group.

Names are matched like the results import. A pool spelling that doesn't match anyone is listed with the closest names:
if it's the same driver, add "Pool name,Name as in the results" to scripts/shootout_pool_names.csv and run again.
Otherwise he's added as a new driver (rookies, drivers with no Shootout results on file).
"""
import argparse, csv, difflib, json, os, re, sys, urllib.request
from pathlib import Path
import openpyxl
sys.path.insert(0, str(Path(__file__).resolve().parent))
from names import normalize, key
from import_shootout import known_drivers, uid

NAMES = Path(__file__).with_name('shootout_pool_names.csv')
SECTIONS = [  # (key, words that start the section title)
    ('quad', r'QUADRUPLE'), ('nonwing_outlaw', r'NON[- ]?WING OUTLAW'), ('winged_outlaw', r'WING(ED)? OUTLAW'),
    ('winged_aclass', r'WING(ED)? "?A"? ?-?CLASS'), ('stock_nonwing', r'STOCK'),
]
PICK = re.compile(r'^\s*([0-9A-Za-z/]+)\s*-\s*(\S.*?)\s*$')

def section_of(text):
    t = text.upper()
    for k, pat in SECTIONS:
        if re.search(pat, t) and ('SELECT' in t or 'PICK' in t or len(t) < 40): return k
    return None

def parse(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    m = re.search(r'(20\d\d)', Path(path).name)
    year = int(m.group(1)) if m else None
    picks, problems = [], []
    for ws in wb.worksheets:
        sec, cols = None, {}
        for i, row in enumerate(ws.iter_rows(values_only=True), 1):
            cells = [c.strip() if isinstance(c, str) else c for c in row]
            texts = [c for c in cells if isinstance(c, str) and c]
            if year is None:
                for t in texts:
                    mm = re.match(r'^(20\d\d)\s+Tulsa Shootout', t)
                    if mm: year = int(mm.group(1))
            groups = {j: int(re.match(r'(?i)group\s*(\d+)', c).group(1)) for j, c in enumerate(cells)
                      if isinstance(c, str) and re.match(r'(?i)^group\s*\d+$', c)}
            if groups:
                if sec: cols = groups
                continue
            title = next((section_of(t) for t in texts if section_of(t)), None)
            if title and not any(PICK.match(t) and not section_of(t) for t in texts):
                sec, cols = title, {}
                continue
            if not sec or not cols: continue
            for j, c in enumerate(cells):
                if not isinstance(c, str) or j not in cols: continue
                mm = PICK.match(c)
                if not mm: problems.append(f'{ws.title} row {i}: could not read pick {c!r}'); continue
                picks.append({'section': sec, 'group_no': cols[j], 'car_label': mm.group(1), 'name_raw': mm.group(2)})
    return year, picks, problems

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('workbooks', nargs='+'); ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--pg'); ap.add_argument('--year', type=int, help='label for this file (one file only)')
    ap.add_argument('--remove-year', type=int, action='append', default=[])
    a = ap.parse_args()
    url = key_ = None
    if not a.pg:
        from dotenv import load_dotenv; load_dotenv()
        url, key_ = os.environ['SUPABASE_URL'].rstrip('/'), os.environ['SUPABASE_SERVICE_KEY']
    known = known_drivers(a.pg, url, key_)
    manual = {}
    if NAMES.exists():
        for row in csv.reader(open(NAMES, encoding='utf-8')):
            if len(row) >= 2 and row[0].strip() and not row[0].startswith('#'): manual[key(row[0])] = key(row[1])
    years, aliases = {}, {}
    for path in a.workbooks:
        year, picks, problems = parse(path)
        if a.year:
            if len(a.workbooks) > 1: sys.exit('--year works with one file at a time')
            year = a.year
        if not year: sys.exit(f'{path}: no year in the file name or title')
        drivers, entries, unmatched, sort = {}, [], [], {}
        for p in picks:
            k = key(p['name_raw'])
            target = manual.get(k, k)
            match = known.get(target)
            if match: did = match[0]
            else:
                did = uid('driver', target)
                base, suf = normalize(p['name_raw'])
                drivers[did] = {'id': did, 'display_name': p['name_raw'], 'normalized_name': base, 'suffix': suf, 'hometown': None}
                close = difflib.get_close_matches(k, list(known), n=2, cutoff=0.75)
                unmatched.append(f"{p['name_raw']} ({p['car_label']})" + (f" - closest: {', '.join(known[c][2] for c in close)}" if close else ''))
            if not match or match[4] == 'shootout_pool':
                aliases[k] = {'driver_id': did, 'alias': p['name_raw'], 'normalized_alias': k}
            g = (p['section'], p['group_no'])
            if any(e['driver_id'] == did and e['section'] == p['section'] for e in entries):
                problems.append(f"{p['name_raw']} listed twice in {p['section']}"); continue
            sort[g] = sort.get(g, 0) + 1
            entries.append({'year': year, 'section': p['section'], 'group_no': p['group_no'], 'sort': sort[g], 'driver_id': did,
                            'car_label': p['car_label'], 'name_raw': p['name_raw']})
        years[year] = (drivers, entries)
        counts = {}
        for e in entries: counts[e['section']] = counts.get(e['section'], 0) + 1
        print(f'{year}: {len(entries)} picks ' + ', '.join(f'{k} {v}' for k, v in counts.items()))
        print(f'  Problems ({len(problems)}):'); [print('   -', x) for x in problems]
        print(f'  Not matched to anyone on file ({len(set(unmatched))}) - new drivers unless you map them in {NAMES.name}:')
        for u in sorted(set(unmatched)): print('   -', u)
    if a.dry_run: return
    for y in a.remove_year:
        if a.pg:
            import psycopg2
            con = psycopg2.connect(a.pg); cur = con.cursor(); cur.execute('delete from chilibowl.shootout_pool_entries where year = %s', (y,)); con.commit()
        else:
            urllib.request.urlopen(urllib.request.Request(f'{url}/rest/v1/shootout_pool_entries?year=eq.{y}', method='DELETE',
                headers={'apikey': key_, 'Authorization': f'Bearer {key_}', 'Content-Profile': 'chilibowl'})).read()
        print(f'Removed pool year {y}')
    keep = sorted(aliases)
    order = sorted(years)
    for i, y in enumerate(order):
        drivers, entries = years[y]
        ids = {e['driver_id'] for e in entries}
        args = {'p_year': y, 'p_drivers': list(drivers.values()), 'p_aliases': [v for v in aliases.values() if v['driver_id'] in ids],
                'p_entries': entries, 'p_keep_aliases': keep if i == len(order) - 1 else None}
        if a.pg:
            import psycopg2
            con = psycopg2.connect(a.pg); cur = con.cursor()
            cur.execute('select chilibowl.load_shootout_pool(%s, %s::jsonb, %s::jsonb, %s::jsonb, %s::text[])',
                        (y, json.dumps(args['p_drivers']), json.dumps(args['p_aliases']), json.dumps(entries), args['p_keep_aliases']))
            out = cur.fetchone()[0]; con.commit()
        else:
            req = urllib.request.Request(f'{url}/rest/v1/rpc/load_shootout_pool', method='POST', data=json.dumps(args).encode(),
                headers={'apikey': key_, 'Authorization': f'Bearer {key_}', 'Content-Type': 'application/json', 'Content-Profile': 'chilibowl'})
            try: out = json.loads(urllib.request.urlopen(req).read())
            except urllib.error.HTTPError as e: sys.exit(f'{y}: HTTP {e.code} {e.read().decode()[:500]}')
        print(f'Loaded {y}: {out}')

if __name__ == '__main__':
    main()
    if not any(x in sys.argv for x in ('--dry-run', '--pg', '--backtest')):
        from refresh_site import refresh_site; refresh_site()
