"""Explain a driver's reliability rating race by race.

Usage: py scripts/explain_driver.py grades "Landon Brooks" --year 2026
Shows each race in the years feeding the rating (the 3 before --year), its weight, and what it added or cost.
"""
import argparse, csv
from pathlib import Path
from reliability import TYPE_W, Pairs

DECAY = 0.8

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('results'); ap.add_argument('driver'); ap.add_argument('--year', type=int, default=2026)
    a = ap.parse_args()
    P = Pairs(a.results)
    rows = [r for r in csv.DictReader(open(Path(a.results) / 'results.csv', encoding='utf-8')) if r['display_name'].lower() == a.driver.lower()
            and a.year - 3 <= int(r['year']) < a.year]
    if not rows: print('No races found for', a.driver, 'in', a.year - 3, '-', a.year - 1); return
    order = {'mon': 1, 'tue': 2, 'wed': 3, 'thu': 4, 'fri': 5, 'sat': 6}
    rows.sort(key=lambda r: (-int(r['year']), order[r['day']], r['label']))
    S = Pw = 0.0; year = None
    for r in rows:
        if r['year'] != year:
            year = r['year']; g = int(r['grp'])
            lvl = P.as_group(P.level(r['driver'], int(year) + 1, P.s[g - 1], 1.0, 0.5, back=1)[0])
            print(f"\n{year}  in group {g} ({r['grp_src']}), ran like a {lvl:.1f} that year  (counts x{DECAY ** (a.year - 1 - int(year)):.2f})")
        f = DECAY ** (a.year - 1 - int(r['year'])) * TYPE_W[r['cat']]
        raw, pairs = float(r['raw']), float(r['pairs'])
        S += f * raw; Pw += f * pairs
        fin = r['finish_pos'] if r['status'] == 'finished' else f"{r['finish_pos'] or ''} {r['status'].upper()}".strip()
        print(f"  {r['day']} {r['label']:13s} {r['start_pos']:>2} -> {fin:<6s} grade {r['grade']:2s}  surplus {raw:+5.2f} of {pairs:4.1f} h2h"
              f"  x{TYPE_W[r['cat']]:.1f} = {f * raw:+5.2f}" + (f"   beat: {r['big_wins']}" if r['big_wins'] else ''))
    print(f"\nSurplus wins {S:+.2f} over {Pw:.1f} weighted head-to-heads. See reliability_<year>.csv for his overall level.")

if __name__ == '__main__':
    main()
