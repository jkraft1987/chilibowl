"""Split an entry list's 'Owner / Chassis / Engine / Sponsors' column into its parts.

The first piece is the owner or team. Chassis and engine are found by name, wherever they sit,
using data/builders.csv (kind, match, name). Everything else is a sponsor.
"""
import csv, re
from pathlib import Path

BUILDERS = Path(__file__).resolve().parent.parent / 'data' / 'builders.csv'

def norm(s):
    return re.sub(r'\s+', ' ', s.lower().replace('’', "'")).strip(' .,')

def load_builders(path=BUILDERS):
    out = {'chassis': [], 'engine': [], 'make': []}
    for r in csv.DictReader(open(path, encoding='utf-8')):
        out[r['kind']].append((norm(r['match']), r['name']))
    for k in out: out[k].sort(key=lambda t: -len(t[0].lstrip('=')))   # longest match first
    return out

def _find(text, table):
    """A match starting with '=' must be the whole piece ('=speedway' won't touch 'Ohsweken Speedway')."""
    t = norm(text)
    for m, name in table:
        if m.startswith('='):
            if t == m[1:]: return name
        elif re.search(r'(?<![a-z0-9])' + re.escape(m) + r'(?![a-z0-9])', t): return name
    return None

def split(owner_column, builders):
    segs = [s.strip() for s in str(owner_column or '').split('/') if s.strip()]
    out = {'owner': segs[0] if segs else None, 'chassis': None, 'engine': None,
           'engine_builder': None, 'engine_make': None, 'sponsors': [], 'unsure': []}
    for i, s in enumerate(segs[1:], 1):
        eb, em = _find(s, builders['engine']), _find(s, builders['make'])
        ch = _find(s, builders['chassis'])
        is_engine = (eb or em) and not (ch and not eb and not em)
        if i <= 4 and out['engine'] is None and (eb or em) and not (ch and norm(s) in {m.lstrip('=') for m, _ in builders['chassis']}):
            out['engine'], out['engine_builder'], out['engine_make'] = s, eb, em
        elif i <= 4 and out['chassis'] is None and ch:
            out['chassis'] = ch
        else:
            if i <= 2 and out['chassis'] is None and not is_engine: out['unsure'].append(s)
            out['sponsors'].append(s)
    return out
