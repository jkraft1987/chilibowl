"""Group team names into operations and load them.

Reads the entry tabs and the 'teamlinks' tab of the entries workbook. Names that differ only in spelling
are grouped automatically; rows marked y in teamlinks join two groups into one operation.

Usage (PowerShell), after supabase/migrations/0008_teams.sql has been run once:
    python scripts/import_teams.py cbentries.xlsx --dry-run
    python scripts/import_teams.py cbentries.xlsx
Run it after import_entries.py. Change a y or n in teamlinks and re-run to regroup.
"""
import argparse, collections, json, os, re, sys, urllib.request
import openpyxl
from parse_night import cell
from entry_parts import split, load_builders
from team_names import team_key
import import_results as m

def build(path):
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    builders = load_builders()
    spellings = collections.defaultdict(collections.Counter)    # key -> spelling -> entries
    years = collections.defaultdict(collections.Counter)        # key -> year -> entries
    for ws in wb.worksheets:
        if not re.fullmatch(r'\d\d', ws.title.strip()): continue
        yy = int(ws.title); y = 1900 + yy if yy >= 87 else 2000 + yy
        for r in list(ws.iter_rows(values_only=True))[1:]:
            if not r or len(r) < 4 or not cell(r[1]) or cell(r[1]).upper() == 'TBA': continue
            owner = split(cell(r[3]), builders)['owner']; k = team_key(owner)
            if k: spellings[k][owner] += 1; years[k][y] += 1
    links, problems = [], []
    if 'teamlinks' in wb.sheetnames:
        rows = list(wb['teamlinks'].iter_rows(values_only=True))
        hdr = [str(c or '').strip().lower() for c in rows[0]]
        for i, r in enumerate(rows[1:], 2):
            d = dict(zip(hdr, r))
            ans = str(d.get('link') or '').strip().lower()
            if ans not in ('y', 'n', ''): problems.append(f'teamlinks row {i}: link is {d.get("link")!r}, expected y or n')
            if ans != 'y': continue
            a, b = team_key(cell(d.get('team_a'))), team_key(cell(d.get('team_b')))
            for name, k in ((d.get('team_a'), a), (d.get('team_b'), b)):
                if k not in spellings: problems.append(f'teamlinks row {i}: {name!r} is not on any entry list')
            if a in spellings and b in spellings: links.append((a, b))
    parent = {k: k for k in spellings}
    def find(x):
        while parent[x] != x: parent[x] = parent[parent[x]]; x = parent[x]
        return x
    for a, b in links: parent[find(a)] = find(b)
    comps = collections.defaultdict(list)
    for k in spellings: comps[find(k)].append(k)
    ops, names = [], []
    for keys in comps.values():
        # the operation is named after the name it raced under most recently (most entries that year)
        rep = max(keys, key=lambda k: (max(years[k]), years[k][max(years[k])], sum(years[k].values())))
        oid = m.uid('operation', rep)
        ops.append({'id': oid, 'name': spellings[rep].most_common(1)[0][0]})
        for k in keys: names.append({'key': k, 'name': spellings[k].most_common(1)[0][0], 'operation_id': oid})
    return ops, names, links, problems

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('entries'); ap.add_argument('--dry-run', action='store_true'); ap.add_argument('--pg')
    a = ap.parse_args(); ops, names, links, problems = build(a.entries)
    multi = sum(1 for o in ops if sum(1 for n in names if n['operation_id'] == o['id']) > 1)
    print(f'  {len(names)} team names -> {len(ops)} operations ({multi} combine more than one name, from {len(links)} y links)')
    for p in problems: print('  -', p)
    if a.dry_run: return
    if a.pg:
        import psycopg2
        con = psycopg2.connect(a.pg); cur = con.cursor()
        cur.execute('select chilibowl.load_teams(%s::jsonb, %s::jsonb)', (json.dumps(ops), json.dumps(names)))
        con.commit(); print('Loaded into', a.pg, f'({cur.fetchone()[0]} operations)'); return
    from dotenv import load_dotenv; load_dotenv()
    url, key_ = os.environ['SUPABASE_URL'].rstrip('/'), os.environ['SUPABASE_SERVICE_KEY']
    req = urllib.request.Request(f'{url}/rest/v1/rpc/load_teams', method='POST', data=json.dumps({'ops': ops, 'names': names}).encode(),
        headers={'apikey': key_, 'Authorization': f'Bearer {key_}', 'Content-Type': 'application/json', 'Content-Profile': 'chilibowl'})
    try: n = json.loads(urllib.request.urlopen(req).read() or '0')
    except urllib.error.HTTPError as e:
        sys.exit(f'load_teams: HTTP {e.code} {e.read().decode()[:300]}\nRun supabase/migrations/0008_teams.sql in the SQL Editor, then re-run.')
    print(f'Done. {n} operations loaded.')

if __name__ == '__main__':
    main()
    if not any(x in sys.argv for x in ('--dry-run', '--pg', '--backtest')):
        from refresh_site import refresh_site; refresh_site()
