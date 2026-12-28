"""Shootout driver ratings, per division: how strong each driver runs, from every head-to-head he's had at the Shootout.

Every race is broken into pairs of drivers. The model:
    logit P(i finishes ahead of j) = (r_i,d - r_j,d) + a[type] * sign(dstart) + b[type] * dstart
    r_i,d = overall_i + adjust_i,d
dstart = start_j - start_i (positive = i started ahead). Each driver has an overall strength and a smaller adjustment per
division (Winged Outlaw, Non-Wing Outlaw, ...). Adjustments are pulled toward 0 harder than overall strength, so a driver
with only a few starts in a division leans on his overall level until he has shown a real difference there.
Heats and qualifiers count most; recent Shootouts count more (each year back counts DECAY as much). Junior Sprints are left out.

Usage:
    py scripts/shootout_ratings.py --backtest            # how well ratings from earlier years predict the next Shootout
    py scripts/shootout_ratings.py --dry-run             # fit on every year and print the top of each division
    py scripts/shootout_ratings.py                       # fit and load into chilibowl.shootout_ratings
Reads and writes through the API with SUPABASE_URL / SUPABASE_SERVICE_KEY from .env, or --pg for a direct connection.
Run after every Shootout results import.
"""
import argparse, collections, json, math, os, sys, urllib.request
import numpy as np
from scipy.optimize import minimize

TYPES = ['heat', 'qualifier', 'lower main', 'B main', 'LCQ', 'A main']
TYPE_W = np.array([1.0, 1.0, 0.4, 0.6, 0.7, 0.7])
DNF_W = 0.3          # a DNF counts as a loss to every finisher, at this weight
DECAY = 0.7          # weight of a Shootout one year older
LAM_ALL = 0.5        # pull of overall strength toward 0 (an average Shootout driver); tuned by --backtest
LAM_DIV = 3.0        # pull of a division adjustment toward 0; tuned by --backtest
SKIP = {'junior_sprint'}

def rtype(r):
    if r['race_type'] in ('heat', 'qualifier'): return r['race_type']
    if r['race_type'] == 'lcq': return 'LCQ'
    return 'A main' if r['main_letter'] == 'A' else 'B main' if r['main_letter'] == 'B' else 'lower main'

def read(pg, url, key):
    cols = 'driver_id,year,race_no,division_key,race_type,main_letter,start_pos,finish_pos,status'
    if pg:
        import psycopg2
        cur = psycopg2.connect(pg).cursor(); cur.execute(f'select {cols} from chilibowl.driver_shootout_history')
        rows = [dict(zip(cols.split(','), r)) for r in cur.fetchall()]
    else:
        rows = []
        for frm in range(0, 10 ** 6, 1000):
            req = urllib.request.Request(f'{url}/rest/v1/driver_shootout_history?select={cols}&order=year,race_no,driver_id&offset={frm}&limit=1000',
                                         headers={'apikey': key, 'Authorization': f'Bearer {key}', 'Accept-Profile': 'chilibowl'})
            got = json.loads(urllib.request.urlopen(req).read()); rows += got
            if len(got) < 1000: break
    races = collections.defaultdict(list)
    for r in rows:
        if r['division_key'] in SKIP or r['status'] == 'dns' or r['start_pos'] is None: continue
        races[(r['year'], r['race_no'])].append(r)
    return races

def pairs(races, years):
    """(i, j, division, type, dstart, i_won, weight, year) for every pair in races of the given years."""
    out = []
    for (y, _), rs in races.items():
        if y not in years: continue
        t = TYPES.index(rtype(rs[0])); d = rs[0]['division_key']
        for a in range(len(rs)):
            for b in range(a + 1, len(rs)):
                i, j = rs[a], rs[b]
                fi, fj = i['status'] == 'finished', j['status'] == 'finished'
                if not fi and not fj: continue
                won = 1.0 if (fi and not fj) or (fi and fj and (i['finish_pos'] or 99) < (j['finish_pos'] or 99)) else 0.0
                w = (1.0 if fi and fj else DNF_W) / (len(rs) - 1)     # each race counts about once per driver
                out.append((i['driver_id'], j['driver_id'], d, t, j['start_pos'] - i['start_pos'], won, w, y))
    return out

class Model:
    def fit(self, P, target_year):
        drivers = sorted({p[0] for p in P} | {p[1] for p in P}); di = {d: n for n, d in enumerate(drivers)}
        divs = sorted({p[2] for p in P}); vi = {d: n for n, d in enumerate(divs)}
        I = np.array([di[p[0]] for p in P]); J = np.array([di[p[1]] for p in P])
        V = np.array([vi[p[2]] for p in P]); T = np.array([p[3] for p in P])
        ds = np.array([p[4] for p in P], float); y = np.array([p[5] for p in P])
        w = np.array([p[6] for p in P]) * TYPE_W[T] * DECAY ** (target_year - 1 - np.array([p[7] for p in P]))
        nD, nV, nT = len(drivers), len(divs), len(TYPES)
        ID, JD = I * nV + V, J * nV + V                       # driver-division index
        def unpack(x):   # one rating scale for every kind of race (a per-type scale ran away in testing)
            o = x[:nD]; adj = x[nD:nD + nD * nV]; k = np.ones(nT)
            a = x[nD + nD * nV:nD + nD * nV + nT]; b = x[nD + nD * nV + nT:]
            return o, adj, k, a, b
        def f(x):
            o, adj, k, a, b = unpack(x)
            diff = o[I] + adj[ID] - o[J] - adj[JD]
            z = k[T] * diff + a[T] * np.sign(ds) + b[T] * ds
            p = 1 / (1 + np.exp(-z))
            nll = -(w * (y * np.log(p + 1e-12) + (1 - y) * np.log(1 - p + 1e-12))).sum() + LAM_ALL / 2 * (o ** 2).sum() + LAM_DIV / 2 * (adj ** 2).sum()
            r = w * (p - y)
            go = np.zeros(nD); np.add.at(go, I, r * k[T]); np.add.at(go, J, -r * k[T]); go += LAM_ALL * o
            ga = np.zeros(nD * nV); np.add.at(ga, ID, r * k[T]); np.add.at(ga, JD, -r * k[T]); ga += LAM_DIV * adj
            gA = np.zeros(nT); np.add.at(gA, T, r * np.sign(ds)); gB = np.zeros(nT); np.add.at(gB, T, r * ds)
            return nll, np.concatenate([go, ga, gA, gB])
        x0 = np.zeros(nD + nD * nV + 2 * nT)
        res = minimize(f, x0, jac=True, method='L-BFGS-B', options={'maxiter': 3000})
        o, adj, k, a, b = unpack(res.x)
        self.drivers, self.divs, self.di, self.vi = drivers, divs, di, vi
        self.overall, self.adj, self.k, self.a, self.b = o, adj.reshape(nD, nV), k, a, b
        ev = np.zeros((nD, nV)); np.add.at(ev, (I, V), w); np.add.at(ev, (J, V), w)
        self.evidence = ev
        return self

    def rating(self, d, div):
        n = self.di.get(d)
        if n is None: return 0.0
        return float(self.overall[n] + (self.adj[n, self.vi[div]] if div in self.vi else 0.0))

    def prob(self, i, j, div, t, ds):
        z = self.k[t] * (self.rating(i, div) - self.rating(j, div)) + self.a[t] * np.sign(ds) + self.b[t] * ds
        return 1 / (1 + math.exp(-z))

def backtest(races):
    years = sorted({y for y, _ in races})
    print('Predicting each Shootout from the ones before it (heats and qualifiers, clean pairs only):')
    print('  year   pairs   start only        with ratings       ratings, no division adjustments')
    global LAM_DIV
    for Y in years[1:]:
        train = pairs(races, set(y for y in years if y < Y))
        test = [p for p in pairs(races, {Y}) if p[3] in (0, 1) and p[6] > DNF_W / 4]
        m = Model().fit(train, Y)
        keep = LAM_DIV; LAM_DIV = 1e6; m0 = Model().fit(train, Y); LAM_DIV = keep
        def score(prob):
            ll = acc = 0.0
            for p in test:
                q = min(max(prob(p), 1e-9), 1 - 1e-9); ll += -(p[5] * math.log(q) + (1 - p[5]) * math.log(1 - q)); acc += (q > .5) == (p[5] == 1)
            return ll / len(test), acc / len(test)
        base = score(lambda p: 1 / (1 + math.exp(-(m.a[p[3]] * np.sign(p[4]) + m.b[p[3]] * p[4]))))
        full = score(lambda p: m.prob(p[0], p[1], p[2], p[3], p[4]))
        nodiv = score(lambda p: m0.prob(p[0], p[1], p[2], p[3], p[4]))
        print(f'  {Y}  {len(test):6d}   loss {base[0]:.3f} acc {base[1]:.1%}   loss {full[0]:.3f} acc {full[1]:.1%}   loss {nodiv[0]:.3f} acc {nodiv[1]:.1%}')

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--pg'); ap.add_argument('--dry-run', action='store_true'); ap.add_argument('--backtest', action='store_true')
    a = ap.parse_args()
    url = key = None
    if not a.pg:
        from dotenv import load_dotenv; load_dotenv()
        url, key = os.environ['SUPABASE_URL'].rstrip('/'), os.environ['SUPABASE_SERVICE_KEY']
    races = read(a.pg, url, key)
    if a.backtest: backtest(races); return
    years = sorted({y for y, _ in races}); last = years[-1]
    m = Model().fit(pairs(races, set(years)), last + 1)
    rows = []
    for d in m.drivers:
        n = m.di[d]
        for div in m.divs:
            ev = float(m.evidence[n, m.vi[div]])
            rows.append({'driver_id': d, 'division_key': div, 'rating': round(m.rating(d, div), 4),
                         'overall': round(float(m.overall[n]), 4), 'evidence': round(ev, 1), 'through_year': last})
    print(f'{len(m.drivers)} drivers, {len(m.divs)} divisions, results through {last}.')
    if a.dry_run:
        names = {}
        if a.pg:
            import psycopg2
            cur = psycopg2.connect(a.pg).cursor(); cur.execute('select id::text, display_name from chilibowl.drivers'); names = dict(cur.fetchall())
        for div in m.divs:
            top = sorted((r for r in rows if r['division_key'] == div and r['evidence'] >= 5), key=lambda r: -r['rating'])[:8]
            print(f'\n{div}: ' + ', '.join(f"{names.get(r['driver_id'], r['driver_id'][:8])} {r['rating']:+.2f}" for r in top))
        return
    if a.pg:
        import psycopg2
        con = psycopg2.connect(a.pg); cur = con.cursor()
        cur.execute('select chilibowl.load_shootout_ratings(%s::jsonb)', (json.dumps(rows),)); print('Loaded', cur.fetchone()[0]); con.commit()
    else:
        req = urllib.request.Request(f'{url}/rest/v1/rpc/load_shootout_ratings', method='POST', data=json.dumps({'rows': rows}).encode(),
            headers={'apikey': key, 'Authorization': f'Bearer {key}', 'Content-Type': 'application/json', 'Content-Profile': 'chilibowl'})
        print('Loaded', json.loads(urllib.request.urlopen(req).read()))

if __name__ == '__main__':
    main()
    if not any(x in sys.argv for x in ('--dry-run', '--pg', '--backtest')):
        from refresh_site import refresh_site; refresh_site()
