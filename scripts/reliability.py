"""Reliability rating: what level a driver has actually been running at, compared with his group now.

For each driver, finds the one strength that best explains every head-to-head he ran in the 3 years before
--year (against the drivers actually in those races, from wherever he started), then puts it on the pool-group
scale: "runs like a 2.4". Edge = his current group minus that, so +0.6 means he runs like a driver 0.6 of a
group better than where he's been put. Heats/quals count most, recent years more, and drivers with little
history are pulled toward their current group.

Built from race_grades.py output (results.csv and pairs.npz in the same folder).
Usage: py scripts/reliability.py grades --pg "<connection>" --year 2026 --out reliability_2026.csv
"""
import argparse, collections, csv, math, re
from pathlib import Path
import numpy as np
from scipy.stats import spearmanr

TYPE_W = {'heat': 1.0, 'qualifier': 1.0, 'Saturday lower main': 0.6, 'Saturday A main': 0.6,
          'prelim lower main': 0.4, 'prelim A main': 0.4}
CATS = ['heat', 'qualifier', 'prelim lower main', 'prelim A main', 'Saturday lower main', 'Saturday A main']
CAT_W = np.array([TYPE_W[c] for c in CATS])

class Pairs:
    def __init__(self, folder):
        z = np.load(Path(folder) / 'pairs.npz')
        self.s = z['s']; self.year = z['year']; self.base = z['base']; self.k = z['k']; self.won = z['won']
        self.w = z['w'] * CAT_W[z['cat']]
        self.idx = collections.defaultdict(list)
        for n, d in enumerate(z['driver']): self.idx[d].append(n)
        self.idx = {d: np.array(v) for d, v in self.idx.items()}

    def level(self, driver, year, prior, decay, lam, back=3):
        """Strength (logit scale) that best explains his last `back` years, pulled toward `prior` with weight lam."""
        ix = self.idx.get(driver)
        L = prior
        if ix is None: return L, 0.0
        ys = self.year[ix]; m = (ys < year) & (ys >= year - back)
        if not m.any(): return L, 0.0
        ix = ix[m]; f = self.w[ix] * decay ** (year - 1 - self.year[ix])
        b, k, won = self.base[ix], self.k[ix], self.won[ix]
        for _ in range(40):
            p = 1 / (1 + np.exp(-(b + k * L)))
            g = (f * k * (won - p)).sum() - lam * (L - prior)
            h = -(f * k * k * p * (1 - p)).sum() - lam
            step = g / h; L -= step
            if abs(step) < 1e-6: break
        return L, float(f.sum())

    def as_group(self, L):
        s = self.s                                   # s[0] = G1 (strongest) ... s[7] = G8 = 0
        if L >= s[0]: return 1 - (L - s[0]) / (s[0] - s[1])
        if L <= s[7]: return 8 + (s[7] - L) / (s[6] - s[7])
        for g in range(7):
            if s[g] >= L >= s[g + 1]: return g + 1 + (s[g] - L) / (s[g] - s[g + 1])

def year_groups(results):
    grp, actual, name, sat = {}, collections.defaultdict(lambda: [0.0, 0.0]), {}, {}
    for r in csv.DictReader(open(results, encoding='utf-8')):
        k = (r['driver'], int(r['year'])); grp[k] = int(r['grp']); name[r['driver']] = r['display_name']
        actual[k][0] += float(r['raw']); actual[k][1] += float(r['pairs'])
        if r['cat'].startswith('Saturday'): sat[k] = min(sat.get(k, 'Z'), r['label'][0])
    return grp, actual, name, sat

def backtest(P, grp, actual, years, decay, lam):
    xs, ys = [], []
    for (d, y), g in grp.items():
        if y not in years or actual[(d, y)][1] < 4: continue
        L, n = P.level(d, y, P.s[g - 1], decay, lam)
        if n == 0: continue
        xs.append(L - P.s[g - 1]); ys.append(actual[(d, y)][0] / actual[(d, y)][1])
    return spearmanr(xs, ys)[0]

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('grades'); ap.add_argument('--pg', required=True)
    ap.add_argument('--year', type=int, default=2026); ap.add_argument('--out', default='reliability.csv')
    a = ap.parse_args()
    P = Pairs(a.grades); grp, actual, name, sat = year_groups(Path(a.grades) / 'results.csv')
    years = set(range(2019, a.year))
    grid = [(backtest(P, grp, actual, years, d, l), d, l) for d in (0.6, 0.8, 1.0) for l in (0.5, 2, 5, 10, 20)]
    rho, decay, lam = max(grid)
    print(f'Backtest {min(years)}-{max(years)}: decay {decay}, pull-to-group {lam}, rho {rho:+.3f}')
    import psycopg2
    cur = psycopg2.connect(a.pg).cursor()
    cur.execute("""select pe.driver_id::text, pg.kind, pg.label, n.day
                   from chilibowl.pool_entries pe join chilibowl.pool_groups pg on pg.id = pe.pool_group_id
                   join chilibowl.events e on e.id = pg.event_id left join chilibowl.nights n on n.id = pg.night_id
                   where e.year = %s""", (a.year,))
    order = {'mon': 1, 'tue': 2, 'wed': 3, 'thu': 4, 'fri': 5}
    rows = []
    for d, kind, label, day in cur.fetchall():
        g = 1 if kind in ('golden', 'platinum') else int(re.match(r'\d+', label).group())
        L, n = P.level(d, a.year, P.s[g - 1], decay, lam)
        runs_like = P.as_group(L)
        act = actual.get((d, a.year))
        past = sorted({grp[(d, y)] for y in range(a.year - 3, a.year) if (d, y) in grp}, key=lambda x: x)
        rows.append({'night': day or kind, 'group': label, 'driver': name.get(d, '?'),
                     'runs_like': round(runs_like, 2), 'edge': round(g - runs_like, 2), 'h2h_history': round(n, 1),
                     'past_groups': ' '.join(f"{y % 100:02d}:G{grp[(d, y)]}" for y in range(a.year - 3, a.year) if (d, y) in grp),
                     f'{a.year}_score': round(100 * act[0] / act[1], 1) if act and act[1] else '',
                     f'{a.year}_sat_main': sat.get((d, a.year), ''), 'sort': (order.get(day, 9), label)})
    rows.sort(key=lambda r: (r['sort'], -r['edge']))
    keys = [k for k in rows[0] if k != 'sort']
    with open(a.out, 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, keys, extrasaction='ignore'); w.writeheader(); w.writerows(rows)
    g = collections.defaultdict(list)
    for r in rows:
        if r['h2h_history'] > 0 and r[f'{a.year}_score'] != '': g[r['sort']].append(r)
    top = bot = 0.0; n = 0
    for grp_rows in g.values():
        if len(grp_rows) < 4: continue
        grp_rows.sort(key=lambda r: -r['edge']); h = len(grp_rows) // 2
        top += np.mean([r[f'{a.year}_score'] for r in grp_rows[:h]]); bot += np.mean([r[f'{a.year}_score'] for r in grp_rows[-h:]]); n += 1
    print(f'{a.year}: in {n} groups, top-rated half averaged {top/n:+.1f} vs bottom half {bot/n:+.1f} (per 100 head-to-heads vs group)')
    print('Wrote', a.out)

if __name__ == '__main__':
    main()
