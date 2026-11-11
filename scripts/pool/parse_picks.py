"""Parse pool pick responses and match each pick to a driver in that year's pool groups.

Columns: Name, Golden G1, Golden G2, then Group 1-7 for Mon..Fri, then At Large 1 & 2, Tiebreaker.
Picks look like '71W-Buddy Kofoid', '71K Cannon McIntosh', '1K-Kyle Larson (Mon)', 'Gaige Weldon (R)'.
Writes picks.csv: year, entry, night, group, pick_raw, driver_id.
"""
import csv, difflib, re, sys, collections
import openpyxl, psycopg2
sys.path.insert(0, str(__import__('pathlib').Path(__file__).resolve().parents[1]))
from names import key

NIGHTS = ['mon', 'tue', 'wed', 'thu', 'fri']
COLS = [('golden', 'G1'), ('golden', 'G2')] + [(n, str(g)) for n in NIGHTS for g in range(1, 8)] + [('at_large', '8a'), ('at_large', '8b')]

def split_pick(s):
    s = re.sub(r'\([^)]*\)?', '', str(s)).strip()          # drop (Mon), (R), (Thur ...
    m = re.match(r'^#?([0-9]{1,3}[A-Za-z]{0,3}|[A-Za-z][0-9]{1,3}[A-Za-z]?)\s*[-–]?\s*(.+)$', s)
    return (m.group(1).upper(), m.group(2).strip()) if m else ('', s)

def groups(cur, year):
    cur.execute("""select coalesce(n.day, pg.kind), pg.label, pe.driver_id::text, pe.car_number, pe.name_in_pdf, d.display_name
                   from chilibowl.pool_entries pe join chilibowl.pool_groups pg on pg.id = pe.pool_group_id
                   join chilibowl.events e on e.id = pg.event_id join chilibowl.drivers d on d.id = pe.driver_id
                   left join chilibowl.nights n on n.id = pg.night_id where e.year = %s""", (year,))
    g = collections.defaultdict(list)
    for night, label, did, car, pdfname, disp in cur.fetchall():
        g[(night, label)].append({'id': did, 'car': (car or '').upper(), 'keys': {key(pdfname), key(disp)}, 'last': key(disp).split('|')[0].split()[-1]})
    return g

def match(pick, cands):
    car, name = split_pick(pick)
    k = key(name)
    by_name = [c for c in cands if k in c['keys']]
    if len(by_name) == 1: return by_name[0]['id'], 'name'
    by_car = [c for c in cands if car and c['car'] == car]
    if len(by_car) == 1: return by_car[0]['id'], 'car'
    last = k.split('|')[0].split()[-1] if k.split('|')[0] else ''
    by_last = [c for c in cands if last and c['last'] == last]
    if len(by_last) == 1: return by_last[0]['id'], 'last name'
    return None, 'unmatched'

def all_drivers(cur):
    cur.execute("select d.id::text, d.display_name from chilibowl.drivers d")
    out = collections.defaultdict(set)
    for did, n in cur.fetchall(): out[key(n)].add(did)
    cur.execute("select driver_id::text, alias from chilibowl.driver_aliases")
    for did, n in cur.fetchall(): out[key(n)].add(did)
    return out

def main(folder, years, pg):
    cur = psycopg2.connect(pg).cursor()
    everyone = all_drivers(cur)
    w = csv.writer(open(f'{folder}/picks.csv', 'w', newline='', encoding='utf-8'))
    w.writerow(['year', 'entry', 'night', 'group', 'pick_raw', 'driver_id', 'how'])
    for y in years:
        g = groups(cur, y); stats = collections.Counter(); unmatched = collections.Counter()
        rows = list(openpyxl.load_workbook(f'{folder}/picks_{y}.xlsx', read_only=True, data_only=True).worksheets[0].iter_rows(values_only=True))[1:]
        for r in rows:
            if not r or not r[0] or sum(1 for c in r[1:40] if c) < 35: continue
            for (night, label), v in zip(COLS, r[1:40]):
                if not v: stats['blank'] += 1; continue
                did, how = match(v, g[(night, label)])
                if not did:                       # not in our pool groups (added to the form late?): match by name alone
                    ids = everyone.get(key(split_pick(v)[1]), set())
                    if len(ids) == 1: did, how = next(iter(ids)), 'not in pool groups'
                    else:                         # typo ('Larry Brati'): closest name, only if very close
                        near = difflib.get_close_matches(key(split_pick(v)[1]), list(everyone), n=1, cutoff=0.92)
                        if near and len(everyone[near[0]]) == 1: did, how = next(iter(everyone[near[0]])), f'spelling ~ {near[0]}'
                stats[how] += 1
                if how != 'name': unmatched[(night, label, str(v).strip(), how)] += 1
                w.writerow([y, str(r[0]).strip(), night, label, str(v).strip(), did or '', how])
        print(y, dict(stats))
        for (n, l, v, how), c in unmatched.most_common(12):
            if how != 'last name': print(f'   {how}: {n} {l} {v!r} x{c}')

if __name__ == '__main__':
    main(sys.argv[1], [int(y) for y in sys.argv[2:]], 'host=/tmp port=5433 dbname=postgres user=postgres')
