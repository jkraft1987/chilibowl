"""Prototype race grades: credit for beating drivers you weren't expected to beat.

Every race is broken into head-to-head pairs. For each pair a model fitted on history gives the chance
driver i finishes ahead of driver j, from their pool groups and starting spots. A driver's race score is
the sum over his pairs of (actual - expected), with weights for DNFs, transfer lines and passing points.

Usage:  py scripts/race_grades.py --pg "<connection string>" --out grades
Writes grades/results.csv (every scored result), grades/model.txt (fitted numbers) and prints highlights.
"""
import argparse, collections, csv, json, math, os
from pathlib import Path
import numpy as np
from scipy.optimize import minimize

GROUPS = list(range(1, 9))            # 1 (incl. Golden/Platinum) .. 8 (at large); no group -> 8
CATS = ['heat', 'qualifier', 'prelim lower main', 'prelim A main', 'Saturday lower main', 'Saturday A main']
NC = len(CATS)

SQL = """
with g as (
  select pe.driver_id, e.year,
         min(case when pg.kind in ('golden','platinum') then 1
                  when pg.label ~ '^\\d' then substring(pg.label from '^\\d+')::int end) as grp
  from chilibowl.pool_entries pe
  join chilibowl.pool_groups pg on pg.id = pe.pool_group_id
  join chilibowl.events e on e.id = pg.event_id
  group by 1, 2)
select r.id::text race, e.year, n.day, r.label, r.race_type, r.main_letter,
       rr.driver_id::text driver, d.display_name, rr.start_pos, rr.finish_pos, rr.status, rr.transferred, g.grp
from chilibowl.race_results rr
join chilibowl.races r on r.id = rr.race_id
join chilibowl.nights n on n.id = r.night_id
join chilibowl.events e on e.id = n.event_id
join chilibowl.drivers d on d.id = rr.driver_id
left join g on g.driver_id = rr.driver_id and g.year = e.year
where e.year >= 2018 and r.race_type <> 'exhibition' and rr.status <> 'dns' and rr.start_pos is not null
"""

def category(r):
    if r['race_type'] != 'feature': return r['race_type']
    night = 'Saturday' if r['day'] == 'sat' else 'prelim'
    return f"{night} A main" if r['main_letter'] == 'A' else f"{night} lower main"

def load(pg):
    import psycopg2
    cur = psycopg2.connect(pg).cursor(); cur.execute(SQL)
    cols = [c[0] for c in cur.description]
    rows = [dict(zip(cols, row)) for row in cur.fetchall()]
    known = collections.defaultdict(dict)                  # driver -> year -> group
    for r in rows:
        if r['grp'] is not None: known[r['driver']][r['year']] = r['grp']
    races = collections.defaultdict(list)
    for r in rows:
        r['grp_known'] = r['grp'] is not None; r['grp_src'] = 'pool'
        if r['grp'] is None:
            # not in that year's pool (late entry): use his group from the nearest year, earlier year first on ties
            ys = sorted(known[r['driver']], key=lambda y: (abs(y - r['year']), y > r['year']))
            if ys: r['grp'], r['grp_src'] = known[r['driver']][ys[0]], f'from {ys[0]}'
            else: r['grp'], r['grp_src'] = 8, 'none (8)'
        r['cat'] = category(r); races[r['race']].append(r)
    return races

def finished_order(r):
    """Finish rank used for pair outcomes. DNFs rank behind every finisher."""
    return r['finish_pos'] if r['finish_pos'] is not None else 999

def pairs_for_fit(races):
    """Clean pairs only (both finished, both have a known group): (gi, gj, start diff, cat, i_won)."""
    out = []
    for rs in races.values():
        ok = [r for r in rs if r['status'] == 'finished' and r['grp_known'] and r['finish_pos']]
        for a in range(len(ok)):
            for b in range(a + 1, len(ok)):
                i, j = ok[a], ok[b]
                out.append((i['grp'], j['grp'], j['start_pos'] - i['start_pos'], CATS.index(i['cat']),
                            1.0 if i['finish_pos'] < j['finish_pos'] else 0.0))
    return np.array(out)

# ---- the model ------------------------------------------------------------------------------------
# logit P(i ahead of j) = s[gi] - s[gj] + a[cat]*sign(dstart) + b[cat]*dstart
# where dstart = start_j - start_i (positive = i started ahead). s[8] fixed at 0.

# logit P(i ahead of j) = k[cat]*(s[gi] - s[gj]) + a[cat]*sign(dstart) + b[cat]*dstart
# dstart = start_j - start_i (positive = i started ahead). s[8] = 0 and k[heat] = 1 fix the scale.
# k[cat] < 1 means groups matter less in that kind of race (more chaos, more luck).

def unpack(theta):
    s = np.concatenate([theta[:7], [0.0]])
    k = np.concatenate([[1.0], theta[7:7 + NC - 1]])
    a = theta[6 + NC:6 + 2 * NC]; b = theta[6 + 2 * NC:6 + 3 * NC]
    return s, k, a, b

def logit(theta, gi, gj, ds, cat):
    s, k, a, b = unpack(theta)
    return k[cat] * (s[gi - 1] - s[gj - 1]) + a[cat] * np.sign(ds) + b[cat] * ds

def fit(P):
    gi, gj, ds, cat, y = P[:, 0].astype(int), P[:, 1].astype(int), P[:, 2], P[:, 3].astype(int), P[:, 4]
    def nll(theta):
        s, k, a, b = unpack(theta)
        z = logit(theta, gi, gj, ds, cat)
        p = 1 / (1 + np.exp(-z))
        ll = y * np.log(p + 1e-12) + (1 - y) * np.log(1 - p + 1e-12)
        r = p - y
        s_grad = np.zeros(8)
        np.add.at(s_grad, gi - 1, r * k[cat]); np.add.at(s_grad, gj - 1, -r * k[cat])
        k_grad = np.zeros(NC); np.add.at(k_grad, cat, r * (s[gi - 1] - s[gj - 1]))
        a_grad = np.zeros(NC); b_grad = np.zeros(NC)
        np.add.at(a_grad, cat, r * np.sign(ds)); np.add.at(b_grad, cat, r * ds)
        return -ll.sum(), np.concatenate([s_grad[:7], k_grad[1:], a_grad, b_grad])
    x0 = np.concatenate([np.linspace(3, 0.4, 7), np.ones(NC - 1), np.zeros(2 * NC)])
    res = minimize(nll, x0, jac=True, method='L-BFGS-B')
    return res.x

def prob(theta, i, j):
    z = logit(theta, np.array([i['grp']]), np.array([j['grp']]), np.array([j['start_pos'] - i['start_pos']]),
              np.array([CATS.index(i['cat'])]))[0]
    return 1 / (1 + math.exp(-z))

# ---- weights ---------------------------------------------------------------------------------------
DNF_SELF = 0.3        # a DNF still costs the driver who DNF'd, at reduced weight
DNF_OPP = 0.0         # nobody gets credit for finishing ahead of a DNF
TRANSFER_SAME = 0.5   # in transfer mains: both transferred, or both missed
SATISFIED_GAIN = 5    # heats/quals: once a driver has gained this many spots...
SATISFIED_W = 0.5     # ...losses to cars that started ahead of him count this much

def pair_weight(i, j, has_transfer):
    """Weight of pair (i, j) in i's score."""
    i_dnf, j_dnf = i['status'] != 'finished', j['status'] != 'finished'
    if i_dnf and j_dnf: return 0.0
    if j_dnf: return DNF_OPP
    w = DNF_SELF if i_dnf else 1.0
    if has_transfer and i['transferred'] == j['transferred']: w *= TRANSFER_SAME
    if (i['cat'] in ('heat', 'qualifier') and not i_dnf and i['start_pos'] - (i['finish_pos'] or 99) >= SATISFIED_GAIN
            and j['start_pos'] < i['start_pos'] and finished_order(j) < finished_order(i)):
        w *= SATISFIED_W
    return w

def par_mains(races):
    """Par Saturday main for each (group, year): the median best main that group reached that year (A = 1)."""
    best = {}
    for rs in races.values():
        for r in rs:
            if r['day'] == 'sat' and r['race_type'] == 'feature':
                k = (r['driver'], r['year']); best[k] = (min(best.get(k, (99, 0))[0], ord(r['label'][0]) - 64), r['grp'])
    by = collections.defaultdict(list)
    for (d, y), (L, g) in best.items(): by[(g, y)].append(L)
    return {k: int(np.median(v)) for k, v in by.items()}

BELOW_PAR_W = {0: 1.0, 1: 0.5}   # letters below par -> weight; 2 or more below doesn't count

def par_weight(r, par):
    if r['cat'] != 'Saturday lower main': return 1.0
    below = (ord(r['label'][0]) - 64) - par.get((r['grp'], r['year']), 99)
    return 1.0 if below <= 0 else BELOW_PAR_W.get(below, 0.0)

def score(races, theta, pair_log=None):
    s, kk, _, _ = unpack(theta)
    par = par_mains(races)
    out = []
    for race, rs in races.items():
        has_transfer = any(r['transferred'] for r in rs)
        top = sorted((s[r['grp'] - 1] for r in rs), reverse=True)[:5]
        field = float(np.mean(top))
        for i in rs:
            tot = exp = wsum = 0.0; big = []; pw = par_weight(i, par)
            for j in rs:
                if j is i: continue
                w = pair_weight(i, j, has_transfer) * pw
                if w == 0: continue
                p = prob(theta, i, j); won = 1.0 if finished_order(i) < finished_order(j) else 0.0
                tot += w * (won - p); exp += w * p; wsum += w
                if pair_log is not None:     # for reliability: the pair's logit with i's own group strength taken out
                    c = CATS.index(i['cat']); z = math.log(p / (1 - p))
                    pair_log.append((i['driver'], i['year'], c, w, z - kk[c] * s[i['grp'] - 1], kk[c], won))
                if won and p < 0.35: big.append(f"{j['display_name']} (G{j['grp']}, {p:.0%})")
            out.append({**i, 'field': field, 'raw': tot, 'pairs': wsum,
                        'score': tot / wsum if wsum else 0.0, 'par_w': pw, 'big_wins': '; '.join(big), 'n': len(rs)})
    # grades: percentile within category
    by = collections.defaultdict(list)
    for r in out: by[r['cat']].append(r['score'])
    for c in by: by[c].sort()
    fby = collections.defaultdict(list)
    for r in {r['race']: r for r in out}.values(): fby[r['cat']].append(r['field'])
    for c in fby: fby[c].sort()
    for r in out:
        r['pct'] = np.searchsorted(by[r['cat']], r['score'], side='right') / len(by[r['cat']])
        r['grade'] = letter(r['pct'])
        r['field_pct'] = np.searchsorted(fby[r['cat']], r['field'], side='right') / len(fby[r['cat']])
    return out

def letter(p):
    for cut, g in ((.98, 'A+'), (.93, 'A'), (.85, 'A-'), (.75, 'B+'), (.62, 'B'), (.50, 'B-'), (.38, 'C+'),
                   (.25, 'C'), (.15, 'C-'), (.07, 'D'), (0, 'F')):
        if p >= cut: return g

def run(pg, out, quiet=False):
    """Fit the model and grade every result; writes model.json, model.txt, pairs.npz and results.csv to `out`."""
    out = Path(out); out.mkdir(parents=True, exist_ok=True)
    races = load(pg)
    P = pairs_for_fit(races)
    theta = fit(P); s, kk, aa, bb = unpack(theta)
    with open(out / 'model.json', 'w') as f: json.dump({'theta': theta.tolist()}, f)
    lines = [f'{len(races)} races, {len(P)} clean pairs', 'Group strength (logit, group 8 = 0):']
    lines += [f'  G{g}: {s[g-1]:+.2f}' for g in GROUPS]
    lines += ['By race type: how much groups count (heat = 1), start-ahead bonus, per-spot start effect:']
    lines += [f'  {c:20s} groups x{kk[k]:.2f}  {aa[k]:+.2f}  {bb[k]:+.3f}/spot' for k, c in enumerate(CATS)]
    (out / 'model.txt').write_text('\n'.join(lines))
    if not quiet: print('\n'.join(lines))
    log = []
    res = score(races, theta, log)
    np.savez_compressed(out / 'pairs.npz', driver=np.array([x[0] for x in log]), year=np.array([x[1] for x in log]),
                        cat=np.array([x[2] for x in log]), w=np.array([x[3] for x in log]), base=np.array([x[4] for x in log]),
                        k=np.array([x[5] for x in log]), won=np.array([x[6] for x in log]), s=unpack(theta)[0])
    keys = ['year', 'day', 'label', 'cat', 'display_name', 'grp', 'grp_src', 'start_pos', 'finish_pos', 'status',
            'score', 'raw', 'pairs', 'par_w', 'pct', 'grade', 'field', 'field_pct', 'n', 'big_wins', 'race', 'driver']
    with open(out / 'results.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, keys, extrasaction='ignore'); w.writeheader(); w.writerows(res)
    if not quiet: print(f'{len(res)} results scored -> {out / "results.csv"}')
    return out

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--pg', required=True); ap.add_argument('--out', default='grades')
    a = ap.parse_args(); run(a.pg, a.out)

if __name__ == '__main__':
    main()
