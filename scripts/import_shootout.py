"""Load Tulsa Shootout results from the TulsaShootout workbook (one tab per year, results pasted from MyRacePass).

Usage (PowerShell):
    python scripts/import_shootout.py TulsaShootout.xlsx --dry-run --report shootout_review.txt
    python scripts/import_shootout.py TulsaShootout.xlsx

Each tab is named for its year (2026, 2025, ...). Races can be pasted in any order: they are sorted by race number.
A race block is: class line, "Race N" or "Race N | Qualifier 3 / LCQ / A Main / B1 / C2 ...", the Finish/Start header,
result rows, then "N Laps". "Top 2 transfer" lines mark who moved up. Unlabeled races are heats.

Drivers are matched to Chili Bowl drivers by name (every spelling the Chili Bowl import knows). A name that matches a
Chili Bowl driver from another state is kept as a separate driver unless they share a car number; the report lists each
case. To link one anyway, add "Name,Hometown" to scripts/shootout_same.csv; to split a same-state match, add it to
scripts/shootout_separate.csv. Then re-run.
Re-running replaces each year's races, so fixing the sheet and importing again is safe. The workbook is the whole record:
a year whose tab is gone (or renamed) is removed from the database. Years are the year the Shootout started (December).
.env needs SUPABASE_URL and SUPABASE_SERVICE_KEY, or pass --pg with a Postgres URL.
"""
import argparse, collections, csv, json, os, re, sys, urllib.request, uuid
from pathlib import Path
import openpyxl
sys.path.insert(0, str(Path(__file__).resolve().parent))
from names import normalize, key

NS = uuid.UUID('6f0a7c1e-3b8d-4c52-9f1e-c41b0b0b1987')   # same namespace as the Chili Bowl import, so driver IDs agree
def uid(*parts): return str(uuid.uuid5(NS, '|'.join(str(p) for p in parts)))
SEPARATE = Path(__file__).with_name('shootout_separate.csv')   # Name,Hometown: a different person from the Chili Bowl driver
SAME = Path(__file__).with_name('shootout_same.csv')           # Name,Hometown: the same person, even from another state

# Division from the class line; sponsors change every year, so only the words that say what the car is count.
def division(cls):
    c = cls.upper()
    nonwing = bool(re.search(r'NON[- ]?WING|WINGLESS', c))
    if '600' in c and 'MICRO' in c and 'OUTLAW' not in c:   # 2023 names: 600cc Winged Micros = A-Class, Non Winged = Stock
        return ('stock_nonwing', 'Stock Non-Wing', 'non-wing', False) if nonwing else ('winged_aclass', 'Winged A-Class', 'winged', False)
    if 'JUNIOR' in c or 'JR SPRINT' in c: return 'junior_sprint', 'Junior Sprints', 'non-wing' if nonwing else 'winged', True
    if 'RESTRICTED' in c: return 'restricted_aclass', 'Restricted A-Class', 'non-wing' if nonwing else 'winged', False
    if 'STOCK' in c: return 'stock_nonwing', 'Stock Non-Wing', 'non-wing', False
    if 'OUTLAW' in c: return ('nonwing_outlaw', 'Non-Wing Outlaw', 'non-wing', False) if nonwing else ('winged_outlaw', 'Winged Outlaw', 'winged', False)
    if 'A-CLASS' in c or 'A CLASS' in c:
        return ('nonwing_aclass', 'Non-Wing A-Class', 'non-wing', False) if nonwing else ('winged_aclass', 'Winged A-Class', 'winged', False)
    return None

# Races MyRacePass lists under a sponsor's name instead of their label: (year, race number) -> label.
LABEL_FIX = {(2024, 321): 'B2'}   # "The Delty Race 321", between B1 (320) and B3 (322) in Stock Non-Wing

def race_kind(suffix):
    s = suffix.strip()
    if not s: return 'heat', None, 'Heat'
    m = re.match(r'(?i)^qualifier\s*(\d+)$', s)
    if m: return 'qualifier', None, f'Qualifier {m.group(1)}'
    if re.match(r'(?i)^lcq', s): return 'lcq', None, 'LCQ'
    m = re.match(r'(?i)^([a-f])\s*(?:main|feature)?\s*(\d*)$', s)
    if m: return 'main', m.group(1).upper(), f'{m.group(1).upper()} Main' if not m.group(2) else f'{m.group(1).upper()}{m.group(2)}'
    return None

FIN = re.compile(r'^(\d+)?\s*(DNF|DNS|DQ)?$', re.I)
def finish(v):
    s = (str(int(v)) if isinstance(v, float) else str(v)).strip().upper()
    m = FIN.match(s)
    if not m or not s: return None
    pos = int(m.group(1)) if m.group(1) else None
    st = (m.group(2) or 'finished').lower()
    return pos, st

def num(v):
    if v is None or v == '' or v == '-': return None
    try: return int(float(v))
    except (TypeError, ValueError): return None

def car(v):
    if v is None: return None
    return str(int(v)) if isinstance(v, float) and v.is_integer() else str(v).strip()

def parse_tab(ws):
    """Race blocks from one year's tab, plus problems found."""
    races, cur, problems = [], None, []
    for i, r in enumerate(ws.iter_rows(values_only=True), 1):
        r = list(r) + [None] * 7
        a = r[0]; s = str(a).strip() if a is not None else ''
        if not s and all(v is None for v in r[:7]): continue
        rest_empty = all(v is None for v in r[1:7])
        if rest_empty and re.match(r'(?i)^(race\s+\d+|.{1,40}\brace\s+\d+$)', s) and cur is not None and cur.get('no') is None:
            named = re.match(r'(?i)^(.{1,40}?)\s+race\s+(\d+)$', s)
            if named and not s.lower().startswith('race'): cur['no'] = int(named.group(2)); cur['suffix'] = named.group(1).strip(); continue
            if cur is None or cur.get('no') is not None: problems.append(f'row {i}: race line without a class line above'); continue
            m = re.match(r'(?i)^race\s+(\d+)\s*(?:[|\-–:]\s*(.*))?$', s)
            if not m: problems.append(f'row {i}: could not read race line {s!r}'); continue
            cur['no'] = int(m.group(1)); cur['suffix'] = (m.group(2) or '').strip(); continue
        if s.lower() == 'finish': continue
        if rest_empty and re.match(r'(?i)^\d+\s+laps?$', s):
            if cur: cur['laps'] = int(s.split()[0])
            continue
        if rest_empty and re.match(r'(?i)^top\s+\d+\s+transfers?$', s):
            if cur: cur['transfer_cut'] = len(cur['rows'])
            continue
        if rest_empty:
            cur = {'cls': s, 'no': None, 'suffix': '', 'laps': None, 'rows': [], 'line': i, 'transfer_cut': None}; races.append(cur); continue
        if cur is None: problems.append(f'row {i}: result row before any class line'); continue
        # Pasted rows: Finish, Start, #, name, name again, hometown, +/-   (name shows twice from the page's picture text)
        if isinstance(r[3], str) and r[3] == r[4]: name, hometown = r[3], r[5]     # name twice (picture text + name)
        else: name, hometown = r[3], r[4]                                            # name once
        name = name.strip() if isinstance(name, str) else None
        hometown = hometown if isinstance(hometown, str) else None
        fs = finish(a)
        if not name or not fs: problems.append(f'row {i}: could not read result row {r[:7]}'); continue
        cur['rows'].append({'line': i, 'finish': fs[0], 'status': fs[1], 'start': num(r[1]), 'car': car(r[2]),
                            'name': re.sub(r'\s+', ' ', name), 'hometown': (hometown or '').strip() or None})
    return races, problems

def known_drivers(pg=None, url=None, key_=None):
    """normalized alias -> (driver_id, hometown, display_name, has Chili Bowl results, alias source, Chili Bowl car numbers)."""
    if pg:
        import psycopg2
        cur = psycopg2.connect(pg).cursor()
        cur.execute("select normalized_alias, driver_id::text, hometown, display_name, cb, source, cars from chilibowl.shootout_known_drivers()")
        rows = cur.fetchall()
    else:
        rows = []
        for frm in range(0, 100000, 1000):
            req = urllib.request.Request(f'{url}/rest/v1/rpc/shootout_known_drivers?offset={frm}&limit=1000', method='POST', data=b'{}',
                headers={'apikey': key_, 'Authorization': f'Bearer {key_}', 'Content-Type': 'application/json', 'Content-Profile': 'chilibowl'})
            got = json.loads(urllib.request.urlopen(req).read())
            rows += [(g['normalized_alias'], g['driver_id'], g['hometown'], g['display_name'], g['cb'], g['source'], g.get('cars') or []) for g in got]
            if len(got) < 1000: break
    return {r[0]: r[1:] for r in rows}

def state(ht): return (ht or '').rsplit(',', 1)[-1].strip().upper()

def build(path, known):
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    def pairs(f):
        out = set()
        if f.exists():
            for row in csv.reader(open(f, encoding='utf-8')):
                if len(row) >= 2 and row[0] and not row[0].startswith('#'):
                    out.add((key(row[0]), ','.join(row[1:]).strip().upper()))
        return out
    separate, same = pairs(SEPARATE), pairs(SAME)
    years, problems, review = {}, [], []
    new_drivers, aliases, seen_review = {}, {}, set()
    for ws in wb.worksheets:
        if not re.match(r'^(19|20)\d\d$', ws.title.strip()): problems.append(f'tab {ws.title!r} skipped (tabs are named for the year)'); continue
        year = int(ws.title.strip())
        blocks, probs = parse_tab(ws)
        problems += [f'{year} {p}' for p in probs]
        races, results, nums = [], [], collections.Counter()
        for b in blocks:
            if b['no'] is None: problems.append(f"{year} row {b['line']}: class line {b['cls']!r} has no race number under it"); continue
            nums[b['no']] += 1
            d = division(b['cls']); k = race_kind(LABEL_FIX.get((year, b['no']), b['suffix']))
            if not d: problems.append(f"{year} race {b['no']}: unknown class {b['cls']!r} (add it to division() in this script)"); continue
            if not k: problems.append(f"{year} race {b['no']}: unknown race label {b['suffix']!r}"); continue
            if not b['rows']: problems.append(f"{year} race {b['no']}: no results"); continue
            rid = uid('shootout', year, b['no'])
            races.append({'id': rid, 'year': year, 'race_no': b['no'], 'division': d[1], 'division_key': d[0], 'class_raw': b['cls'],
                          'wing': d[2], 'youth': d[3], 'race_type': k[0], 'main_letter': k[1], 'race_label': k[2],
                          'laps': b['laps'], 'field_size': len(b['rows'])})
            in_race = set()
            for j, x in enumerate(b['rows']):
                kk = key(x['name'])
                ht, st_ = (x['hometown'] or '').upper(), state(x['hometown'])
                match = known.get(kk)
                if match and match[3] and match[1] and x['hometown'] and state(match[1]) != st_:
                    # Same name as a Chili Bowl driver from another state: the same person only if they share a car number
                    # (or shootout_same.csv says so); otherwise a different driver with his own page.
                    shared = x['car'] and x['car'].upper() in set(match[5] or [])
                    together = (kk, ht) in same or (kk, st_) in same or ((kk, ht) not in separate and (kk, st_) not in separate and shared)
                    if (kk, x['hometown']) not in seen_review:
                        seen_review.add((kk, x['hometown']))
                        review.append(f"{x['name']} ({x['hometown']}, {d[1]} {year}, #{x['car']}) vs Chili Bowl {match[2]} ({match[1]}): "
                                      + ('linked (same car number)' if shared and together else 'linked (shootout_same.csv)' if together else 'kept separate'))
                    if not together: match = None; did = uid('driver', kk, 'shootout', st_)
                    else: did = match[0]
                elif (kk, ht) in separate or (kk, st_) in separate:
                    match = None; did = uid('driver', kk, 'shootout', st_)
                else:
                    did = match[0] if match else uid('driver', kk)
                if not match:
                    base, suf = normalize(x['name'])
                    new_drivers.setdefault(did, {'id': did, 'display_name': x['name'], 'normalized_name': base, 'suffix': suf, 'hometown': x['hometown']})
                if (not match or match[4] == 'shootout') and did == uid('driver', kk):   # spellings only the Shootout knows: keep them
                    aliases.setdefault(kk, {'driver_id': did, 'alias': x['name'], 'normalized_alias': kk})
                if did in in_race: problems.append(f"{year} race {b['no']}: {x['name']} listed twice"); continue
                in_race.add(did)
                gained = x['start'] - x['finish'] if x['start'] and x['finish'] else None
                transferred = b['transfer_cut'] is not None and j < b['transfer_cut']
                results.append({'id': uid('shootout_result', year, b['no'], did), 'race_id': rid, 'driver_id': did, 'car_number': x['car'],
                                'start_pos': x['start'], 'finish_pos': x['finish'], 'status': x['status'], 'positions_gained': gained,
                                'transferred': transferred, 'driver_name_raw': x['name'], 'hometown_raw': x['hometown']})
        dup = sorted(n for n, c in nums.items() if c > 1)
        if dup: problems.append(f'{year}: race numbers pasted twice: {dup}')
        if nums:
            gaps = sorted(set(range(1, max(nums) + 1)) - set(nums))
            if gaps: problems.append(f'{year}: race numbers missing (not pasted yet?): {gaps[:40]}{" ..." if len(gaps) > 40 else ""}')
        years[year] = (races, results)
    return years, new_drivers, aliases, problems, review

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('workbook'); ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--pg', help='Postgres URL to load directly instead of the REST API'); ap.add_argument('--report')
    a = ap.parse_args()
    url = key_ = None
    if not a.pg:
        from dotenv import load_dotenv; load_dotenv()
        url, key_ = os.environ['SUPABASE_URL'].rstrip('/'), os.environ['SUPABASE_SERVICE_KEY']
    known = known_drivers(a.pg, url, key_)
    years, new_drivers, aliases, problems, review = build(a.workbook, known)
    for y, (races, results) in sorted(years.items(), reverse=True):
        div = collections.Counter(r['division'] for r in races)
        drivers = {x['driver_id'] for x in results}
        cbids = {v[0] for v in known.values() if v[3]}
        new = sum(1 for d in drivers if d in new_drivers)
        print(f'{y}: {len(races)} races, {len(results)} results, {len(drivers)} drivers '
              f'({len(drivers & cbids)} with Chili Bowl starts, {new} new to the database)')
        for k, v in sorted(div.items()): print(f'    {k:<20} {v} races')
    print(f'Problems ({len(problems)}):'); [print('  -', p) for p in problems]
    print(f'Same name as a Chili Bowl driver from another state ({len(review)}):')
    for r in review[:15]: print('  -', r)
    if len(review) > 15: print(f'  ... {len(review) - 15} more' + (' (all in the report)' if a.report else ' (use --report FILE to see all)'))
    if a.report:
        with open(a.report, 'w', encoding='utf-8') as f:
            f.write('PROBLEMS\n' + ''.join(f'- {p}\n' for p in problems))
            f.write('\nSAME NAME AS A CHILI BOWL DRIVER FROM ANOTHER STATE (to link one: "Name,Hometown" in scripts/shootout_same.csv)\n')
            f.write(''.join(f'- {r}\n' for r in review))
        print('Report written to', a.report)
    gone = sorted(set(existing_years(a.pg, url, key_)) - set(years))
    if gone: print(f'Years in the database with no tab in this workbook, to be removed: {gone}')
    if a.dry_run: return
    keep = sorted(aliases)
    order = sorted(years)
    for i, y in enumerate(order):
        races, results = years[y]
        ids = {x['driver_id'] for x in results}
        args = {'p_year': y, 'p_drivers': [d for d in new_drivers.values() if d['id'] in ids],
                'p_aliases': [al for al in aliases.values() if al['driver_id'] in ids],
                'p_races': races, 'p_results': results, 'p_keep_aliases': keep if i == len(order) - 1 else None}
        if a.pg:
            import psycopg2
            con = psycopg2.connect(a.pg); cur = con.cursor()
            cur.execute('select chilibowl.load_shootout(%s, %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb, %s::text[])',
                        (y, json.dumps(args['p_drivers']), json.dumps(args['p_aliases']), json.dumps(races), json.dumps(results), args['p_keep_aliases']))
            out = cur.fetchone()[0]; con.commit()
        else:
            req = urllib.request.Request(f'{url}/rest/v1/rpc/load_shootout', method='POST', data=json.dumps(args).encode(),
                headers={'apikey': key_, 'Authorization': f'Bearer {key_}', 'Content-Type': 'application/json', 'Content-Profile': 'chilibowl'})
            try: out = json.loads(urllib.request.urlopen(req).read())
            except urllib.error.HTTPError as e: sys.exit(f'{y}: HTTP {e.code} {e.read().decode()[:500]}')
        print(f'Loaded {y}: {out}')
    if gone: remove_years(gone, a.pg, url, key_); print(f'Removed {gone}')

def existing_years(pg, url, key_):
    if pg:
        import psycopg2
        cur = psycopg2.connect(pg).cursor(); cur.execute('select distinct year from chilibowl.shootout_races')
        return [r[0] for r in cur.fetchall()]
    req = urllib.request.Request(f'{url}/rest/v1/shootout_races?select=year&race_no=eq.1',
        headers={'apikey': key_, 'Authorization': f'Bearer {key_}', 'Accept-Profile': 'chilibowl'})
    return sorted({r['year'] for r in json.loads(urllib.request.urlopen(req).read())})

def remove_years(ys, pg, url, key_):
    """Delete whole years (their results go with them); then let the next load tidy drivers left with nothing."""
    if pg:
        import psycopg2
        con = psycopg2.connect(pg); cur = con.cursor()
        cur.execute('delete from chilibowl.shootout_races where year = any(%s)', (ys,))
        cur.execute('select chilibowl.cleanup_orphan_drivers()'); con.commit(); return
    req = urllib.request.Request(f'{url}/rest/v1/shootout_races?year=in.({",".join(map(str, ys))})', method='DELETE',
        headers={'apikey': key_, 'Authorization': f'Bearer {key_}', 'Content-Profile': 'chilibowl'})
    urllib.request.urlopen(req).read()

if __name__ == '__main__':
    main()
    if not any(x in sys.argv for x in ('--dry-run', '--pg', '--backtest')):
        from refresh_site import refresh_site; refresh_site()
