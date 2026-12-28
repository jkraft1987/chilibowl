"""Load video reference links from the cbvidref workbook.

One tab per year (26, 25, ...). Each row is a race: column A names the night and race
("Monday Heat 5", "Thursday Qual 2", "Saturday A Main"), column B is the timestamped link.
Rows with no link are skipped. Every run replaces all links with what is in the workbook.

Usage (PowerShell), after supabase/migrations/0010_videos.sql has been run once:
    py scripts/import_videos.py cbvidref.xlsx --dry-run
    py scripts/import_videos.py cbvidref.xlsx
The dry run checks each race name against the results already loaded and lists any it can't find.
"""
import argparse, json, os, re, sys, urllib.request
import openpyxl
from parse_night import cell, canonical_label
import import_results as m

DAYS = {'mon': 'mon', 'monday': 'mon', 'tue': 'tue', 'tues': 'tue', 'tuesday': 'tue', 'wed': 'wed', 'wednesday': 'wed',
        'thu': 'thu', 'thur': 'thu', 'thurs': 'thu', 'thursday': 'thu', 'fri': 'fri', 'friday': 'fri',
        'sat': 'sat', 'saturday': 'sat'}

def build(path):
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    rows, problems, skipped = [], [], 0
    for ws in wb.worksheets:
        if not re.fullmatch(r'\d\d', ws.title.strip()): continue
        yy = int(ws.title); year = 1900 + yy if yy >= 87 else 2000 + yy
        for i, r in enumerate(ws.iter_rows(values_only=True), 1):
            name, url = cell(r[0] if r else None), cell(r[1] if r and len(r) > 1 else None)
            if not url: skipped += 1; continue
            parts = name.split(None, 1)
            day = DAYS.get(parts[0].lower()) if parts else None
            if not day or len(parts) < 2:
                problems.append(f'{ws.title} row {i}: {name!r} should start with a night, like "Monday Heat 5"'); continue
            if not re.match(r'^https?://', url):
                problems.append(f'{ws.title} row {i}: {url!r} is not a link'); continue
            label = canonical_label(parts[1].strip())
            rows.append({'race_id': m.uid('race', year, day, label), 'url': url,
                         'where': f'{ws.title} row {i}', 'name': name, 'year': year, 'day': day, 'label': label})
    seen = {}
    for x in rows:
        if x['race_id'] in seen: problems.append(f"{x['where']}: {x['name']!r} is the same race as {seen[x['race_id']]}; the later row wins")
        seen[x['race_id']] = x['where']
    rows = list({x['race_id']: x for x in rows}.values())
    return rows, problems, skipped

def known_races(a):
    """Race ids already loaded, so names that match nothing can be reported."""
    if a.pg:
        import psycopg2
        cur = psycopg2.connect(a.pg).cursor(); cur.execute('select id::text from chilibowl.races')
        return {r[0] for r in cur.fetchall()}
    url, key_ = env()
    ids, start = set(), 0
    while True:
        req = urllib.request.Request(f'{url}/rest/v1/races?select=id&order=id', headers={
            'apikey': key_, 'Authorization': f'Bearer {key_}', 'Accept-Profile': 'chilibowl', 'Range': f'{start}-{start + 999}'})
        page = json.loads(urllib.request.urlopen(req).read())
        ids |= {r['id'] for r in page}
        if len(page) < 1000: return ids
        start += 1000

def env():
    from dotenv import load_dotenv; load_dotenv()
    return os.environ['SUPABASE_URL'].rstrip('/'), os.environ['SUPABASE_SERVICE_KEY']

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('workbook'); ap.add_argument('--dry-run', action='store_true'); ap.add_argument('--pg')
    a = ap.parse_args(); rows, problems, skipped = build(a.workbook)
    races = known_races(a)
    for x in rows:
        if x['race_id'] not in races:                 # 'A Feature' and 'A Feature 1' are the same race; try the other spelling
            mm = re.fullmatch(r'([A-Z] Feature)( 1)?', x['label'])
            if mm:
                alt = mm.group(1) if mm.group(2) else mm.group(1) + ' 1'
                if m.uid('race', x['year'], x['day'], alt) in races: x['race_id'] = m.uid('race', x['year'], x['day'], alt)
        if x['race_id'] not in races:
            problems.append(f"{x['where']}: no {x['year']} {x['day']} race called {x['label']!r} in the results (from {x['name']!r})")
    good = [{'race_id': x['race_id'], 'url': x['url']} for x in rows if x['race_id'] in races]
    print(f'  {len(good)} links matched to races ({skipped} rows with no link skipped)')
    for p in problems: print('  -', p)
    if a.dry_run: return
    if a.pg:
        import psycopg2
        con = psycopg2.connect(a.pg); cur = con.cursor()
        cur.execute('select chilibowl.load_videos(%s::jsonb)', (json.dumps(good),))
        con.commit(); print('Loaded into', a.pg, f'({cur.fetchone()[0]} links)'); return
    url, key_ = env()
    req = urllib.request.Request(f'{url}/rest/v1/rpc/load_videos', method='POST', data=json.dumps({'rows': good}).encode(),
        headers={'apikey': key_, 'Authorization': f'Bearer {key_}', 'Content-Type': 'application/json', 'Content-Profile': 'chilibowl'})
    try: n = json.loads(urllib.request.urlopen(req).read() or '0')
    except urllib.error.HTTPError as e:
        sys.exit(f'load_videos: HTTP {e.code} {e.read().decode()[:300]}\nRun supabase/migrations/0010_videos.sql in the SQL Editor, then re-run.')
    print(f'Done. {n} links loaded.')

if __name__ == '__main__':
    main()
    if not any(x in sys.argv for x in ('--dry-run', '--pg', '--backtest')):
        from refresh_site import refresh_site; refresh_site()
