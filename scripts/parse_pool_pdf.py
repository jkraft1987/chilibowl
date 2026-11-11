"""Read pool group assignments from a pool PDF's text (pdftotext -layout output).

Handles both layouts seen so far:
  * nights as blocks ("Monday:" then a row of Group 1..7 headings), 2021 onward
  * nights side by side (a row of day names, then Group 1..8 headings stacked down the page), 2018-2020
Each entry is assigned to the heading it sits under, by column position.
"""
import re

DAYS = {'monday': 'mon', 'tuesday': 'tue', 'wednesday': 'wed', 'thursday': 'thu', 'friday': 'fri'}
DAY_WORD = re.compile(r'\b(Monday|Tuesday|Wednesday|Thursday|Friday):', re.I)
NIGHT_TAG = {'mon': 'mon', 'tue': 'tue', 'tues': 'tue', 'wed': 'wed', 'thu': 'thu', 'thur': 'thu', 'thurs': 'thu', 'fri': 'fri'}
# a heading cell: "Group 3", "At Large Group 1 - (Select One)", "At Large Group - (Select", "Platinum Group:"
HEAD = re.compile(r'(At[ -]Large Group(?: (\d))?|Platinum Group|Golden Drivers|Group (\d))', re.I)
ENTRY = re.compile(r"^([0-9A-Za-z][0-9A-Za-z.$]{0,4})(?:\s*-\s*|\s)([A-Za-z][A-Za-z ,.'’\-]*?(?:\s*\((?:OK|OH|[A-Z]{2})\)\s*[A-Za-z.'’\-]+)?)\s*"
                   r"(\((?:R|r)\)|®)?\s*(?:\((Mon|Tues?|Wed|Thu(?:rs?)?|Fri)\))?\s*(®)?\s*$")

def clean_car(c):
    c = c.upper()
    return '0' + c[1:] if c.startswith('O') and len(c) > 1 and c[1].isdigit() else c

def clean_name(n):
    """'Jerry Coons, Jr.' -> 'Jerry Coons Jr'; 'Chris (OK) Andrews' -> 'Chris Andrews (OK)'."""
    tag = re.search(r'\s*\(([A-Z]{2})\)\s*', n)
    if tag: n = (n[:tag.start()] + ' ' + n[tag.end():]).strip() + f' ({tag.group(1)})'
    n = re.sub(r',\s*(Jr|Sr|II|III|IV)\.?(?=\s*(\(|$))', r' \1', n.strip())
    return re.sub(r'\s+', ' ', n).strip(' .-,')

def cells(line):
    """(start column, text) for each chunk separated by 2+ spaces."""
    return [(m.start(), m.group(0).strip()) for m in re.finditer(r'\S(?:.*?\S)?(?=\s{2,}|$)', line)]

def parse(text, year):
    out, problems = [], []
    anchors = {}                       # column start -> group label + night
    nights_across = []                 # 2018-style: day names across the page, in column order
    night = None                       # block-style: current night
    golden = False
    for ln_no, raw in enumerate(text.replace('\f', '\n').splitlines(), 1):
        line = raw.rstrip()
        if not line.strip(): continue
        days_here = DAY_WORD.findall(line)
        if len(days_here) >= 2:                                   # nights side by side
            nights_across = [DAYS[d.lower()] for d in days_here]; golden = False; continue
        m = re.match(r'^\s*(Monday|Tuesday|Wednesday|Thursday|Friday):', line, re.I)
        if m:                                                     # a night block starts
            night = DAYS[m.group(1).lower()]; golden = False; nights_across = []
            line = ' ' * m.end() + line[m.end():]                 # keep columns; drop the label
            if not line.strip(): continue
        if re.search(r'Golden Drivers', line, re.I): golden = True
        heads = [(pos, txt) for pos, txt in cells(line) if HEAD.match(txt)]
        if heads:
            lo, hi = heads[0][0] - 4, heads[-1][0] + len(heads[-1][1]) + 2   # only the columns these headings cover
            large = [h[0] for h in heads if 'large' in h[1].lower()]
            if len(large) >= 2: hi = max(hi, large[-1] + (large[-1] - large[-2]))   # each at-large group spans two columns
            for x in [x for x in anchors if lo <= x <= hi]: del anchors[x]   # headings replace what's under them
            groups_in_row = [h for h in heads if re.match(r'Group \d', h[1], re.I)]
            for i, (pos, txt) in enumerate(heads):
                hm = HEAD.match(txt); t = txt.lower()
                if t.startswith('golden'): continue
                if t.startswith('platinum'): anchors[pos] = ('P', None, 'platinum')
                elif 'large' in t: anchors[pos] = ({'1': '8a', '2': '8b'}.get(hm.group(2) or '', '8'), None, 'at_large')
                elif golden: anchors[pos] = ('G' + hm.group(3), None, 'golden')
                elif nights_across and len(groups_in_row) == len(nights_across):
                    anchors[pos] = (hm.group(3), nights_across[groups_in_row.index((pos, txt))], 'night')
                else: anchors[pos] = (hm.group(3), night, 'night')
            continue
        if not anchors: continue
        for pos, txt in cells(line):
            em = ENTRY.match(txt)
            if em and re.search(r'chili bowl|pool', em.group(2), re.I): continue   # page header, not a driver
            if not em:
                if '-' in txt or re.match(r'^[0-9][0-9A-Za-z]{0,4} [A-Z]', txt): problems.append(f'line {ln_no}: could not read {txt!r}')
                continue
            col = max((x for x in anchors if x <= pos + 3), default=None)
            if col is None: problems.append(f'line {ln_no}: {txt!r} sits left of every heading'); continue
            group, gnight, kind = anchors[col]
            tag = NIGHT_TAG.get((em.group(4) or '').lower())
            out.append({'year': year, 'group': group, 'kind': kind, 'night': gnight or tag, 'car': clean_car(em.group(1)),
                        'driver': clean_name(em.group(2)), 'rookie': bool(em.group(3) or em.group(5)), 'line': ln_no})
    return out, problems
