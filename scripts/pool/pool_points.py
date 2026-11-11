"""Pool points each driver earned, from results, using the 2026 scoring table.

Prelim nights: heats and qualifiers pay 10/8/6/4/2 for 1st-5th; D/C/B/A mains pay by finish (transfer spots pay
nothing there, the driver scores in the next main). Saturday: A and B-F mains pay by finish (transfer spots
nothing), G-R mains pay a flat amount, +4 for each feature win from Q through B.
"""
import collections, csv, sys
import psycopg2

HEAT = {1: 10, 2: 8, 3: 6, 4: 4, 5: 2}
PRE = {
    'D': {3: 3, 4: 2, **{p: 1 for p in range(5, 19)}},
    'C': {p: 20 - p for p in range(5, 17)},
    'B': {p: 32 - p for p in range(5, 17)},
    'A': {1: 125, 2: 115, 3: 110, 4: 105, 5: 100, 6: 96, 7: 92, 8: 88, 9: 84, 10: 80, 11: 76, 12: 72, 13: 68, 14: 64,
          15: 60, 16: 57, 17: 54, 18: 51, 19: 48, 20: 45, 21: 43, 22: 41, 23: 39, 24: 37},
}
SAT_A = {1: 250, 2: 235, 3: 225, 4: 215, 5: 205, **{p: 200 - 5 * (p - 6) for p in range(6, 25)}}
SAT_LOW = {L: {p: top - 0.5 * (p - 6) for p in range(6, 21)} for L, top in (('F', 45), ('E', 55), ('D', 65), ('C', 75))}
SAT_LOW['B'] = {p: 90 - (p - 8) for p in range(8, 21)}
SAT_FLAT = dict(zip('GHIJKLMNOPQR', [36, 32, 28, 24, 20, 17, 14, 11, 8, 5, 2, 1]))

def race_points(day, rtype, letter, fin, transferred=False, status='finished', field=None):
    """Points for one race. A driver who transferred scores nothing in that main (he scores in the next one).
    A Saturday no-show scores as last place in the main he was in."""
    if day == 'sat' and status == 'dns' and rtype == 'feature': fin = field
    if fin is None: return 0.0
    if rtype in ('heat', 'qualifier'): return HEAT.get(fin, 0)
    if rtype != 'feature' or not letter: return 0.0
    win = 4 if day == 'sat' and letter != 'A' and fin == 1 else 0
    if transferred: return win
    if day != 'sat': return PRE.get(letter, {}).get(fin, 0)
    if letter == 'A': return SAT_A.get(fin, SAT_A[24])
    if letter in SAT_LOW:
        t = SAT_LOW[letter]; return t.get(fin, t[min(t)] if fin < min(t) else t[max(t)]) + win
    return SAT_FLAT.get(letter, 0) + win

def points(pg, years):
    cur = psycopg2.connect(pg).cursor()
    cur.execute("""select rr.driver_id::text, e.year, n.day, r.race_type, r.main_letter, rr.finish_pos, rr.transferred, rr.status,
                          count(*) over (partition by r.id)
                   from chilibowl.race_results rr join chilibowl.races r on r.id = rr.race_id
                   join chilibowl.nights n on n.id = r.night_id join chilibowl.events e on e.id = n.event_id
                   where e.year = any(%s) and r.race_type <> 'exhibition'""", (list(years),))
    tot = collections.defaultdict(float)
    for d, y, day, rtype, letter, fin, tr, st, n in cur.fetchall(): tot[(d, y)] += race_points(day, rtype, letter, fin, tr, st, n)
    return tot

if __name__ == '__main__':
    pts = points('host=/tmp port=5433 dbname=postgres user=postgres', range(2018, 2027))
    w = csv.writer(sys.stdout); w.writerow(['driver_id', 'year', 'points'])
    for (d, y), p in sorted(pts.items(), key=lambda x: (x[0][1], -x[1])): w.writerow([d, y, p])
