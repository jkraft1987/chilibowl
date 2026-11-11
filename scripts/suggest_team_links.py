"""Suggest which team names are the same operation, with the evidence, for John to approve.

    python scripts/suggest_team_links.py cbentries.xlsx cbresults.xlsx

Writes data/team_links.csv: one row per suggested pair. Fill the 'link' column with y or n.
Existing answers are kept; pairs answered n are never suggested again.
"""
import collections, csv, difflib, math, sys
from pathlib import Path
from team_names import team_key, sponsor_key
import import_entries as ie

OUT = Path(__file__).resolve().parent.parent / 'data' / 'team_links.csv'
FIELDS = ['chain', 'link', 'team_a', 'years_a', 'team_b', 'years_b', 'score', 'evidence']
STRONG = 8      # chains are built from links at or above this score; below it, a pair is listed as a 'maybe'

def suggest(entries_path, results_path, min_score=4.0):
    rows, _ = ie.build(entries_path, results_path)
    year_of = {e['id']: e['year'] for e in rows['events']}
    dname = {d['id']: d['display_name'] for d in rows['drivers']}
    teams = collections.defaultdict(lambda: {'names': collections.Counter(), 'years': set(), 'dc': collections.defaultdict(set),
                                             'cars': collections.defaultdict(set), 'sp': collections.Counter(), 'drivers': set()})
    for e in rows['entries']:
        k = team_key(e['owner'])
        if not k: continue
        y = year_of[e['event_id']]; t = teams[k]
        t['names'][e['owner']] += 1; t['years'].add(y); t['drivers'].add(dname[e['driver_id']])
        t['dc'][(dname[e['driver_id']], e['car_number'])].add(y); t['cars'][e['car_number']].add(y)
        for s in e['sponsors']:
            if sponsor_key(s): t['sp'][sponsor_key(s)] += 1
    # how common each sponsor is across teams: common ones count for little
    df = collections.Counter(s for t in teams.values() for s in t['sp'])
    n_teams = len(teams)
    self_named = {k for k, t in teams.items() if any(team_key(d) == k for d in t['drivers'])}
    keys = [k for k, t in teams.items() if sum(t['names'].values()) >= 1]
    by_dc, by_car, by_sp, by_word = (collections.defaultdict(set) for _ in range(4))
    for k in keys:
        t = teams[k]
        for dc in t['dc']: by_dc[dc].add(k)
        for c in t['cars']: by_car[c].add(k)
        for s in t['sp']: by_sp[s].add(k)
        by_word[k.split()[0]].add(k)
    pairs = set()
    for idx in (by_dc, by_car, by_sp, by_word):
        for ks in idx.values():
            if 1 < len(ks) <= 40:
                ks = sorted(ks); pairs.update((a, b) for i, a in enumerate(ks) for b in ks[i + 1:])
    out = []
    for a, b in pairs:
        A, B = teams[a], teams[b]; score = 0.0; why = []
        same_dc = [(d, c) for (d, c) in A['dc'] if (d, c) in B['dc'] and A['dc'][(d, c)] != B['dc'][(d, c)]]
        if same_dc:
            # one driver bringing his own number is weak; several drivers sharing a team's numbers is strong
            score += 2 if len(same_dc) == 1 else 4 * min(len(same_dc), 3)
            why.append('same driver in same car: ' + ', '.join(f'{d} #{c}' for d, c in same_dc[:3]))
        handoff = [c for c in A['cars'] if c in B['cars'] and any(abs(ya - yb) == 1 for ya in A['cars'][c] for yb in B['cars'][c])
                   and not (A['cars'][c] & B['cars'][c])]
        if handoff:
            score += 1.5 * min(len(handoff), 4); why.append('car numbers passed between them: ' + ', '.join('#' + c for c in sorted(handoff)[:5]))
        shared = [s for s in A['sp'] if s in B['sp']]
        sp_w = sum(math.log(n_teams / df[s]) for s in shared if df[s] <= 25)
        if sp_w >= 3:
            score += min(sp_w / 2.5, 6)
            why.append('shared sponsors: ' + ', '.join(sorted((s for s in shared if df[s] <= 25), key=lambda s: df[s])[:4]))
        wa, wb = a.split(), b.split()
        if len(wa) >= 2 and len(wb) >= 2 and (' '.join(wa) in ' '.join(wb) or ' '.join(wb) in ' '.join(wa)):
            score += 3; why.append('one name contains the other')
        sim = difflib.SequenceMatcher(None, a, b).ratio()
        if sim >= 0.8 and not any('contains' in w for w in why):
            score += 4; why.append('similar names')
        overlap = A['years'] & B['years']
        if overlap and not why: continue
        if overlap and sim < 0.8 and not any('contains' in w for w in why):
            # entered side by side in the same years: usually two separate operations
            score -= 3 * len(overlap)
            why.append(f'both entered in {len(overlap)} of the same years')
        if a in self_named or b in self_named:
            score -= 2
            if why: why.append("one is a driver's own name")
        if score >= min_score:
            name = lambda t: t['names'].most_common(1)[0][0]
            yrs = lambda t: f"{min(t['years'])}-{max(t['years'])}" if len(t['years']) > 1 else str(min(t['years']))
            first, second = sorted([(a, A), (b, B)], key=lambda kv: min(kv[1]['years']))
            out.append({'link': '', 'team_a': name(first[1]), 'years_a': yrs(first[1]), 'team_b': name(second[1]),
                        'years_b': yrs(second[1]), 'score': round(score, 1), 'evidence': '; '.join(why)})
    out.sort(key=lambda r: -r['score'])
    return out, teams

def main():
    new, teams = suggest(sys.argv[1], sys.argv[2])
    old = {}
    if OUT.exists():
        for r in csv.DictReader(open(OUT, encoding='utf-8')): old[(team_key(r['team_a']), team_key(r['team_b']))] = r
    merged = []
    for r in new:
        k = (team_key(r['team_a']), team_key(r['team_b']))
        if k in old: r['link'] = old.pop(k)['link']
        merged.append(r)
    merged += [r for r in old.values() if r['link']]          # keep answered pairs even if no longer suggested
    # group strong links into chains so a whole operation is reviewed together
    parent = {}
    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x: parent[x] = parent[parent[x]]; x = parent[x]
        return x
    for r in merged:
        if float(r['score'] or 0) >= STRONG: parent[find(r['team_a'])] = find(r['team_b'])
    groups = collections.defaultdict(list)
    for r in merged:
        groups[find(r['team_a']) if float(r['score'] or 0) >= STRONG else None].append(r)
    ordered, n = [], 0
    for root, rs in sorted(((k, v) for k, v in groups.items() if k), key=lambda kv: -max(float(r['score']) for r in kv[1])):
        n += 1
        for r in sorted(rs, key=lambda r: r['years_a']): r['chain'] = n; ordered.append(r)
    for r in sorted(groups.get(None, []), key=lambda r: -float(r['score'] or 0)): r['chain'] = 'maybe'; ordered.append(r)
    merged = ordered
    with open(OUT, 'w', newline='', encoding='utf-8') as fh:
        w = csv.DictWriter(fh, fieldnames=FIELDS); w.writeheader(); w.writerows(merged)
    chains = len({r['chain'] for r in merged if r['chain'] != 'maybe'})
    print(f'{len(merged)} suggested links in {chains} chains (+ {sum(1 for r in merged if r["chain"] == "maybe")} maybes) -> {OUT}')

if __name__ == '__main__':
    main()
