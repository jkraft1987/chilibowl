"""Parse one Chili Bowl night tab (rows of cells) into races and results."""
import html, re

LAPS = re.compile(r'^(\d+)\s+Laps?$', re.I)
RACE = re.compile(r'^([A-Z] Feature( \d+)?|Qualifier \d+|Heat \d+|RoC.*|.*Race of Champions.*|VIROC.*|Dash.*|Last Chance.*|.*Hot Laps.*)$', re.I)
EXHIBITION = re.compile(r'RoC|Race of Champions|Hot Laps|VIROC', re.I)

def canonical_label(name):
    """Older tabs name races differently; map them to one spelling. Standard names pass through unchanged.
    'A-Main' -> 'A Feature', 'B-Main 2' -> 'B Feature 2', 'Q3' / 'Qualifying Race 3' -> 'Qualifier 3'."""
    m = re.match(r'^([A-Z])[- ]Main(?:\s+(\d+))?$', name, re.I)
    if m: return f'{m.group(1).upper()} Feature' + (f' {m.group(2)}' if m.group(2) else '')
    m = re.match(r'^(?:Q|Qual(?:ifying|ifier)?(?: Race)?)\s*(\d+)$', name, re.I)
    if m: return f'Qualifier {m.group(1)}'
    m = re.match(r'^Heat(?: Race)?\s*(\d+)$', name, re.I)
    if m: return f'Heat {m.group(1)}'
    return name
FIN = re.compile(r'^(?:(\d+)\s*)?(DNF|DNS|DQ)?$', re.I)
TRANSFER = re.compile(r'^Top (\d+) transfer', re.I)
CLASSES = {'midgets'}

def cell(v):
    if v is None: return ''
    if isinstance(v, float) and v.is_integer(): v = int(v)
    return html.unescape(str(v)).strip()          # O&#39;Dell -> O'Dell (left over from web scraping)

def parse_rows(rows):
    rows = [[cell(c) for c in (list(r) + [None] * 7)[:7]] for r in rows]
    cls, races, pending, cur, flags = None, [], [], None, []
    for i, r in enumerate(rows, 1):
        a = r[0]
        if not a: continue
        if a.lower() in CLASSES:
            cls = cls or a; continue
        if a == 'Finish':
            info = {'laps': None, 'name': None, 'sponsor': None, 'row': i, 'timed': r[5].lower() == 'time'}
            for p in pending:
                p = canonical_label(p)
                m = LAPS.match(p)
                if m: info['laps'] = int(m.group(1))
                elif RACE.match(p): info['name'] = p
                elif info['sponsor'] is None: info['sponsor'] = p
                else: flags.append(f'row {i}: extra info row {p!r}')
            if not info['name']: flags.append(f'row {i}: race with no recognized name, info rows {pending}')
            info['exhibition'] = bool(info['name'] and EXHIBITION.search(info['name']))
            cur = {**info, 'results': []}; races.append(cur); pending = []
            continue
        m = FIN.match(a)
        if m and (m.group(1) or m.group(2)) and cur is not None and (r[1].isdigit() or (not r[1] and r[3])):
            g = r[6]; gained = time = None
            if cur['timed']:
                try: time = float(g) if g else None
                except ValueError: flags.append(f'row {i}: lap time {g!r}')
            else:
                try: gained = None if g in ('-', '') else int(g)
                except ValueError: flags.append(f'row {i}: positions gained {g!r}')
            cur['results'].append({
                'row': i, 'finish': int(m.group(1)) if m.group(1) else None,
                'status': (m.group(2) or 'finished').upper(), 'start': int(r[1]) if r[1] else None,
                'car': r[2], 'driver': r[3], 'hometown': r[5], 'gained': gained, 'time': time,
                'transferred': False})
        elif TRANSFER.match(a):
            if cur is None: flags.append(f'row {i}: transfer line before any race'); continue
            n = int(TRANSFER.match(a).group(1))
            for x in cur['results'][:n]: x['transferred'] = True
        else:
            pending.append(a)
    if pending: flags.append(f'trailing rows with no race: {pending}')
    for r in [r for r in races if not r['results']]:
        flags.append(f"{r['name']} (row {r['row']}) has no complete result rows; skipped")
    races = [r for r in races if r['results']]
    races.sort(key=run_order)
    return cls, races, flags

def run_order(r):
    """Order races by what they are, not where they sit on the tab: heats, qualifiers, exhibitions,
    then mains from the deepest letter up to the A (Feature 1 before Feature 2)."""
    name = r['name'] or ''
    n = int(re.search(r'(\d+)\s*$', name).group(1)) if re.search(r'(\d+)\s*$', name) else 0
    if r.get('exhibition'): return (3, 0, r['row'])
    if name.lower().startswith('heat'): return (1, n, 0)
    if name.lower().startswith('qualifier'): return (2, n, 0)
    m = re.match(r'^([A-Z]) Feature', name, re.I)
    if m: return (4, -ord(m.group(1).upper()), n)
    return (3, 1, r['row'])

def check(races):
    out = []
    for r in races:
        res = r['results']; n = len(res); nm = r['name']
        if n == 0: out.append(f'{nm}: no results'); continue
        fins = [x['finish'] for x in res if x['finish'] is not None]
        if fins != list(range(1, len(fins) + 1)): out.append(f'{nm}: finishes not 1..n {fins}')
        starts = sorted(x['start'] for x in res if x['start'] is not None)
        no_start = [x['driver'] for x in res if x['start'] is None and x['status'] != 'DNS']
        if no_start: out.append(f'{nm}: no start position for {no_start}')
        n = len(starts)
        if starts and starts != list(range(1, n + 1)):
            missing = sorted(set(range(1, max(starts) + 1)) - set(starts))
            out.append(f'{nm}: starting spots missing {missing}' if missing and len(set(starts)) == n else f'{nm}: starts not 1..n {starts}')
        for x in res:
            if x['finish'] and x['start'] and x['gained'] is not None and x['start'] - x['finish'] != x['gained']:
                out.append(f"{nm}: {x['driver']} start {x['start']} finish {x['finish']} but gained {x['gained']}")
            if not x['driver']: out.append(f'{nm}: row {x["row"]} has no driver')
        drivers = [x['driver'] for x in res]
        dup = {d for d in drivers if drivers.count(d) > 1}
        if dup: out.append(f'{nm}: driver listed twice {dup}')
        if r['laps'] is None and not r['exhibition']: out.append(f'{nm}: no lap count')
    return out
