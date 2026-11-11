"""Group pool entries into people across years, and suggest likely matches for review.

An entry's base name drops entry numbers and punctuation: 'Trevor Cline 2', 'Trevor Cline1' -> 'trevor cline'.
Entries with the same base are the same person. player_merges.csv (alias,person) joins bases the rule misses;
the script lists likely candidates in player_suggestions.csv for you to mark y/n.
"""
import csv, difflib, re, sys, collections, unicodedata
from pathlib import Path

def norm(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()
    s = re.sub(r"[’'`]", '', s)
    s = re.sub(r'[^a-z0-9 ]+', ' ', s); return re.sub(r'\s+', ' ', s).strip()

def join_key(s): return norm(s).replace(' ', '')

def base(s):
    b = norm(s)
    b = re.sub(r'(?:\s*(?:entry|#|no)?\s*\d{1,2})$', '', b).strip()     # trailing entry number: 'x 2', 'x2', 'x #3'
    return (b or norm(s)).replace(' ', '')                                   # 'Cherry Bomb' = 'CherryBomb'

def load_merges(folder):
    p = Path(folder) / 'player_merges.csv'; m = {}
    if p.exists():
        for r in csv.DictReader(open(p, encoding='utf-8')):
            if r.get('alias') and r.get('person'): m[base(r['alias'])] = base(r['person'])
    return m

def people(folder):
    S = list(csv.DictReader(open(Path(folder) / 'standings.csv', encoding='utf-8')))
    merges = load_merges(folder)
    n = collections.Counter(r['year'] for r in S)
    for r in S:
        r['pct'] = 1 - (int(r['rank']) - 1) / (n[r['year']] - 1)        # 1.0 = won, 0.0 = last
        b = base(r['entry']); r['person'] = merges.get(b, b); r['key'] = join_key(r['entry'])
    return S

def suggest(S, folder):
    years = collections.defaultdict(set); names = collections.defaultdict(set)
    for r in S: years[r['person']].add(r['year']); names[r['person']].add(r['entry'])
    ps = sorted(years); out = []
    first2 = collections.defaultdict(list)
    for p in ps:
        if len(p) >= 10: first2[p[:10]].append(p)                    # long shared start: 'bardsleybbq...'
    seen = set()
    for grp in first2.values():                       # 'bardsley bbq' / 'bardsley bbq featuring osky rabbit'
        for i, a in enumerate(grp):
            for b in grp[i + 1:]: seen.add((a, b))
    for i, a in enumerate(ps):                         # near-identical spellings
        for b in difflib.get_close_matches(a, ps[i + 1:], n=3, cutoff=0.88): seen.add((a, b))
    for a, b in sorted(seen):
        both = years[a] & years[b]
        out.append({'person_a': a, 'person_b': b, 'years_a': ' '.join(sorted(years[a])), 'years_b': ' '.join(sorted(years[b])),
                    'same_year': ' '.join(sorted(both)), 'names': ' | '.join(sorted(names[a] | names[b]))[:200], 'link': ''})
    with open(Path(folder) / 'player_suggestions.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, list(out[0])); w.writeheader(); w.writerows(out)
    return out

if __name__ == '__main__':
    S = people(sys.argv[1])
    byp = collections.defaultdict(set)
    for r in S: byp[r['person']].add(r['year'])
    c = collections.Counter(len(v) for v in byp.values())
    print(f'{len(S)} entries -> {len(byp)} people;', ', '.join(f'{k} yr: {c[k]}' for k in sorted(c)))
    out = suggest(S, sys.argv[1])
    print(f'{len(out)} suggested matches -> player_suggestions.csv')
