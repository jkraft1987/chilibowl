"""Who the sharps are, what they lean on, and whether it pays.

For each year with picks:
- sharps = players with 2+ OTHER years in the standings whose average finish percentile (pulled toward the
  middle) is in the top SHARP_FRAC of those eligible. Their own year is left out so a lucky year can't make them
  a sharp for that same year.
- each driver's sharp lean = share of sharp entries picking him minus share of everyone else, within his group.
- each driver's pick value = his pool points minus the average of his group.
Writes driver_leans.csv and prints whether the lean predicts value beyond our rating, plus your gaps.
"""
import argparse, collections, csv, sys
from pathlib import Path
import numpy as np
from scipy.stats import spearmanr

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from players import people, join_key, base
from reliability import Pairs

SHARP_FRAC = 0.05
SHRINK = 1.0          # pull each player's average toward 0.5 as if they had this many extra average years

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('folder'); ap.add_argument('--grades', required=True)
    ap.add_argument('--me', default='John Kraft'); a = ap.parse_args(); F = Path(a.folder)
    S = people(F)
    person_of = {(r['year'], r['key']): r['person'] for r in S}
    yearly = collections.defaultdict(list)
    for r in S: yearly[(r['person'], int(r['year']))].append(r['pct'])
    yearly = {k: float(np.mean(v)) for k, v in yearly.items()}
    pts = {(r['driver_id'], int(r['year'])): float(r['points']) for r in csv.DictReader(open(F / 'driver_points.csv'))}
    names = {}
    picks = collections.defaultdict(list)          # (year, group) -> [(person, entry, driver)]
    members = collections.defaultdict(set)         # (year, group) -> drivers in group (from everyone's picks)
    for r in csv.DictReader(open(F / 'picks.csv', encoding='utf-8')):
        if not r['driver_id']: continue
        y = int(r['year']); g = (r['night'], r['group'])
        p = person_of.get((r['year'], join_key(r['entry'])), base(r['entry']))
        picks[(y, g)].append((p, r['entry'], r['driver_id'])); members[(y, g)].add(r['driver_id'])
    P = Pairs(a.grades)
    me = base(a.me)
    leans, summary = [], []
    for y in sorted({y for y, _ in picks}):
        others = collections.defaultdict(list)
        for (p, yy), v in yearly.items():
            if yy != y: others[p].append(v)
        score = {p: (sum(v) + 0.5 * SHRINK) / (len(v) + SHRINK) for p, v in others.items() if len(v) >= 2}
        cut = np.quantile(list(score.values()), 1 - SHARP_FRAC)
        sharps = {p for p, s in score.items() if s >= cut}
        summary.append((y, len(score), len(sharps)))
        for (yy, g), lst in picks.items():
            if yy != y: continue
            # weight each person's entries so a person with 3 entries counts once
            n_ent = collections.Counter(p for p, _, _ in lst)
            sh = collections.Counter(); pu = collections.Counter(); shn = pun = 0.0
            mine = collections.Counter()
            for p, e, d in lst:
                w = 1 / n_ent[p]
                if p in sharps: sh[d] += w; shn += w
                else: pu[d] += w; pun += w
                if p == me: mine[d] += w
            grp_pts = [pts.get((d, y), 0.0) for d in members[(y, g)]]
            avg = float(np.mean(grp_pts))
            gnum = 1 if g[0] == 'golden' else 8 if g[0] == 'at_large' else int(g[1])
            for d in members[(y, g)]:
                L, n = P.level(d, y, P.s[gnum - 1], 0.8, 0.5)
                leans.append({'year': y, 'night': g[0], 'group': g[1], 'driver_id': d,
                              'sharp_pct': round(100 * sh[d] / shn, 1) if shn else 0, 'public_pct': round(100 * pu[d] / pun, 1) if pun else 0,
                              'lean': round(100 * (sh[d] / shn - pu[d] / pun), 1) if shn and pun else 0,
                              'mine': round(mine[d], 2), 'rating': round(L - P.s[gnum - 1], 3), 'history': round(n, 1),
                              'points': pts.get((d, y), 0.0), 'value': round(pts.get((d, y), 0.0) - avg, 1)})
    keys = list(leans[0])
    with open(F / 'driver_leans.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, keys); w.writeheader(); w.writerows(leans)
    for y, n, k in summary: print(f'{y}: {k} sharps out of {n} players with 2+ other years')
    return leans

if __name__ == '__main__':
    main()
