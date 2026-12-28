"""Build the Pool view's numbers and load them into chilibowl.driver_year_metrics.

For every pool driver-year: pool points and finish within his group, points vs the group's average and best,
the level he ran at that year, his rating coming in (from the 3 years before), and how much of the pool picked
him (only for years whose pick sheets are in --picks).

Run after any results or pool import, once supabase/migrations/0011_prelim_and_metrics.sql has been run:
    py scripts/build_metrics.py --picks "C:\\path\\to\\pool picks folder" --dry-run
    py scripts/build_metrics.py --picks "C:\\path\\to\\pool picks folder"
--picks is the folder with the pool's pick-response workbooks (any .xlsx with a year and "Responses" or "picks"
in the name, e.g. "2025 Chili Bowl Pool (Responses).xlsx"). Leave it out to skip pick %.
Connects with SUPABASE_DB_URL from .env (Supabase: Connect > Session pooler > URI), or --pg.
"""
import argparse, collections, csv, json, math, os, re, shutil, sys, tempfile
from pathlib import Path
import numpy as np
import psycopg2

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE)); sys.path.insert(0, str(HERE / 'pool'))
import race_grades
from reliability import Pairs
from pool_points import points as pool_points
import parse_picks
from players import join_key

def pool_entries(cur):
    cur.execute("""select pe.driver_id::text, e.year, g.kind, g.label, coalesce(n.day, g.kind)
                   from chilibowl.pool_entries pe join chilibowl.pool_groups g on g.id = pe.pool_group_id
                   join chilibowl.events e on e.id = g.event_id left join chilibowl.nights n on n.id = g.night_id""")
    out, seen = [], set()
    prefer = {'night': 0, 'golden': 1, 'platinum': 1, 'at_large': 2}     # listed twice in a year: keep his night group
    for d, y, kind, label, where in sorted(cur.fetchall(), key=lambda r: prefer.get(r[2], 3)):
        if (d, y) in seen: continue
        seen.add((d, y))
        num = 1 if kind in ('golden', 'platinum') else int(re.match(r'\d+', label).group())
        out.append({'driver_id': d, 'year': y, 'group': num, 'gkey': (y, where, label)})
    return out

def first_years(cur):
    cur.execute("""select rr.driver_id::text, array_agg(distinct e.year) from chilibowl.race_results rr
                   join chilibowl.races r on r.id = rr.race_id join chilibowl.nights n on n.id = r.night_id
                   join chilibowl.events e on e.id = n.event_id group by 1""")
    return {d: set(ys) for d, ys in cur.fetchall()}

def pick_shares(folder, pg):
    """(driver, year) -> share of full pick sheets that took him.
    Reads every .xlsx in the folder whose name has a year and 'pick' or 'response' in it,
    e.g. '2025 Chili Bowl Pool (Responses).xlsx' or 'picks_2025.xlsx'."""
    folder = Path(folder); work = Path(tempfile.mkdtemp(prefix='cb_picks_')); years = []
    for f in sorted(folder.glob('*.xlsx')):
        m = re.search(r'(20\d\d)', f.name)
        if m and re.search(r'pick|response', f.name, re.I):
            y = int(m.group(1)); shutil.copy(f, work / f'picks_{y}.xlsx'); years.append(y); print(f'  picks {y}: {f.name}')
    if not years: print('  no pick sheets found in', folder); return {}
    parse_picks.main(str(work), sorted(set(years)), pg)          # writes picks.csv in the work folder
    sheets = collections.defaultdict(lambda: collections.defaultdict(set))
    for r in csv.DictReader(open(work / 'picks.csv', encoding='utf-8')):
        if r['driver_id']: sheets[int(r['year'])][join_key(r['entry'])].add(r['driver_id'])
    out = {}
    for y, ents in sheets.items():
        full = [ds for ds in ents.values() if len(ds) >= 35]
        c = collections.Counter(d for ds in full for d in ds)
        for d, n in c.items(): out[(d, y)] = n / len(full)
    return out

def num(x, nd=2):
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else round(float(x), nd)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--picks'); ap.add_argument('--pg'); ap.add_argument('--dry-run', action='store_true')
    a = ap.parse_args()
    if not a.pg:
        try:
            from dotenv import load_dotenv; load_dotenv(HERE.parent / '.env')
        except ImportError: pass
        a.pg = os.environ.get('SUPABASE_DB_URL')
    if not a.pg: sys.exit('Set SUPABASE_DB_URL in .env (Supabase: Connect > Session pooler > URI) or pass --pg.')
    con = psycopg2.connect(a.pg); cur = con.cursor()

    print('Grading every race...')
    tmp = Path(tempfile.mkdtemp(prefix='cb_grades_'))
    race_grades.run(a.pg, tmp, quiet=True)
    P = Pairs(tmp)

    entries = pool_entries(cur)
    years = sorted({e['year'] for e in entries})
    print('Pool points...')
    pts = pool_points(a.pg, years)
    raced = first_years(cur)
    shares = pick_shares(a.picks, a.pg) if a.picks else {}

    groups = collections.defaultdict(list)
    for e in entries: groups[e['gkey']].append(e)
    rows = []
    for gkey, es in groups.items():
        y = gkey[0]
        scored = [pts.get((e['driver_id'], y)) for e in es]
        has = any(v for v in scored if v)                         # year with results (not an upcoming pool)
        vals = [v or 0.0 for v in scored]
        avg, best = (float(np.mean(vals)), max(vals)) if has else (None, None)
        for e, v in zip(es, vals):
            d, g = e['driver_id'], e['group']
            prior = P.s[g - 1]
            L, n = P.level(d, y, prior, 0.8, 0.5)                 # coming in: last 3 years
            Ly, ny = P.level(d, y + 1, prior, 1.0, 0.5, back=1)   # that year alone
            before = {x for x in raced.get(d, set()) if x < y}
            tag = 'rookie' if not before else 'returning' if not any(x >= y - 3 for x in before) else 'thin' if n < 30 else None
            rows.append({
                'driver_id': d, 'year': y,
                'pool_points': num(v, 1) if has else None,
                'group_rank': (1 + sum(x > v for x in vals)) if has else None, 'group_size': len(es),
                'vs_avg': num(v - avg, 1) if has else None, 'vs_leader': num(v - best, 1) if has else None,
                'ran_like': num(P.as_group(Ly)) if ny > 0 else None,
                'edge_in': num(g - P.as_group(L)) if n > 0 else None,
                'runs_like_in': num(P.as_group(L)) if n > 0 else None,
                'history_in': num(n, 1), 'history_tag': tag,
                'pick_pct': num(100 * shares[(d, y)], 1) if (d, y) in shares else (0.0 if any(k[1] == y for k in shares) else None),
            })
    print(f'{len(rows)} driver-years: {sum(r["pool_points"] is not None for r in rows)} with pool points, '
          f'{sum(r["edge_in"] is not None for r in rows)} with a rating coming in, {sum(r["pick_pct"] is not None for r in rows)} with pick %')
    if a.dry_run: return
    cur.execute('select chilibowl.load_metrics(%s::jsonb)', (json.dumps(rows),)); n = cur.fetchone()[0]
    con.commit(); print(f'Loaded {n} rows into driver_year_metrics.')

if __name__ == '__main__':
    main()
    if not any(x in sys.argv for x in ('--dry-run', '--pg', '--backtest')):
        from refresh_site import refresh_site; refresh_site()
