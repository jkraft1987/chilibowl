"""Parse pool final-standings PDFs into rows: year, rank, entry, total.

Each line is: rank, entry name, Mon..Sat scores, total, then extras. Entry names can end in numbers
("Jules 3131"), so the name ends where six numbers start that are followed by a number equal to their sum.
"""
import re, subprocess, sys, csv

NUM = re.compile(r'-?[\d,]+(?:\.\d+)?$')

def num(t): return float(t.replace(',', '')) if NUM.match(t) else None

def parse_line(line):
    line = re.sub(r'([A-Za-z])(\d{3,}(?:\.\d+)?)(\s{2,}\d)', r'\1  \2\3', line)   # 'Night529   466' -> 'Night 529   466'
    t = line.split()
    if len(t) < 9 or not t[0].isdigit(): return None
    for i in range(2, len(t) - 6):
        days = [num(x) for x in t[i:i + 6]]
        if None in days: continue
        for x in t[i + 6:i + 8]:
            n = num(x)
            if n is not None and abs(n - sum(days)) < 1:
                return int(t[0]), ' '.join(t[1:i]), n
    return None

def parse(path, year):
    txt = subprocess.run(['pdftotext', '-layout', path, '-'], capture_output=True, text=True).stdout
    out, bad = [], []
    for line in txt.splitlines():
        if not re.match(r'^\s*\d{1,4}\s+\S', line): continue
        p = parse_line(line)
        if p: out.append({'year': year, 'rank': p[0], 'entry': p[1], 'total': p[2]})
        else: bad.append(line)
    return out, bad

if __name__ == '__main__':
    w = csv.DictWriter(sys.stdout, ['year', 'rank', 'entry', 'total']); w.writeheader()
    for y in sys.argv[2:]:
        rows, bad = parse(f'{sys.argv[1]}/standings_{y}.pdf', int(y))
        w.writerows(rows)
        print(f'{y}: {len(rows)} entries, {len(bad)} unparsed', file=sys.stderr)
        for b in bad[:8]: print('   ?', b, file=sys.stderr)
