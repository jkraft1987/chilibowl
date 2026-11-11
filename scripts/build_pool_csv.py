"""Turn the pool PDFs into data/pool_groups.csv, matching every PDF driver to a results driver.

Run where pdftotext is installed (done once per new PDF; the CSV is what gets imported):
    python scripts/build_pool_csv.py <folder of poolYYYY.txt files> cbresults.xlsx
Matching order: same year + same car number + similar name (tells apart drivers sharing a name),
then exact name / alias, then driver_merges.csv; anything else becomes a new driver and is listed.
"""
import csv, collections, difflib, re, sys
from pathlib import Path
from parse_pool_pdf import parse
from names import key
import import_results as m

def main(txt_dir, workbook, out='data/pool_groups.csv'):
    rows, _, _ = m.build(workbook)
    races = {r['id']: r for r in rows['races']}; nights = {n['id']: n for n in rows['nights']}
    year = {e['id']: e['year'] for e in rows['events']}; name = {d['id']: d['display_name'] for d in rows['drivers']}
    alias = {a['normalized_alias']: name[a['driver_id']] for a in rows['driver_aliases']}
    bycar = collections.defaultdict(set)
    for x in rows['race_results']:
        n = nights[races[x['race_id']]['night_id']]
        bycar[(year[n['event_id']], x['car_number'].upper())].add(name[x['driver_id']])
    merges = m.load_merges()
    split_names = {k for k in m.load_splits()}
    out_rows, report = [], collections.defaultdict(list)
    for f in sorted(Path(txt_dir).glob('pool*.txt')):
        y = int(re.search(r'(\d{4})', f.name).group(1))
        entries, problems = parse(f.read_text(encoding='utf-8'), y)
        for p in problems: report['unread'].append(f'{y} {p}')
        for e in entries:
            pdf_name = e['driver']; nm = merges.get(key(pdf_name), pdf_name)
            cands = [d for d in bycar.get((y, e['car'].upper()), ())
                     if difflib.SequenceMatcher(None, key(d).split('|')[0], key(nm).split('|')[0]).ratio() > 0.6]
            if len(cands) == 1: driver, how = cands[0], 'car+name' if key(cands[0]) != key(nm) else 'name'
            elif key(nm) in alias and key(nm) not in split_names: driver, how = alias[key(nm)], 'name'   # a shared plain name needs the car
            elif key(nm) in split_names: driver, how = nm, 'new'; report['ambiguous'].append(f'{y} {pdf_name} #{e["car"]}: shared name, no car match')
            else: driver, how = nm, 'new'
            if how == 'car+name': report['car'].append(f'{y} {pdf_name} #{e["car"]} -> {driver}')
            if how == 'new': report['new'].append(f'{y} {pdf_name} #{e["car"]}')
            out_rows.append({'year': y, 'group': e['group'], 'kind': e['kind'], 'night': e['night'] or '',
                             'car': e['car'], 'name_in_pdf': pdf_name, 'rookie': 'y' if e['rookie'] else '',
                             'driver': driver, 'match': how})
    Path(out).parent.mkdir(exist_ok=True)
    with open(out, 'w', newline='', encoding='utf-8') as fh:
        w = csv.DictWriter(fh, fieldnames=list(out_rows[0])); w.writeheader(); w.writerows(out_rows)
    print(f'{len(out_rows)} pool entries -> {out}')
    for k in ('unread', 'ambiguous', 'car', 'new'): print(f'  {k}: {len(report[k])}')
    return out_rows, report

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], *(sys.argv[3:4]))
