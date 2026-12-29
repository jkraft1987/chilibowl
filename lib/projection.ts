import 'server-only';
import { passingPoints } from './passing';

/** Monte Carlo projection of one division of the Shootout, 2026-27 format (Outlaw, Non-Wing Outlaw, A-Class, Non-Wing):
 *  heats (drawn lineups, passing points) -> top 128 to 8 qualifiers of 16 with a four-car inversion -> top 16 in combined
 *  passing points lock into the A; 17th-128th to 8 B Mains. 129th-240th after heats to C Mains, 241st-336th to D, 337th-432nd
 *  to E, the rest to F; top 2 of each F/E/D/C main move up one level. Top 2 of each B to the LCQ (winners start 1-8,
 *  runners-up 9-16, each by combined points); top 8 of the LCQ to the A Main.
 *  Posted results are used as they are; anything not yet run is simulated from the driver ratings and starting spots. */

export type ProjDriver = { id: string; rating: number };
export type ProjHeat = { drivers: { id: string; start: number }[] };
export type ProjResult = { id: string; type: 'heat' | 'qualifier' | 'lcq' | 'main'; letter: string | null; label: string;
  start: number | null; finish: number; field: number; status: string };
export type Projection = { pQual: number; pLock: number; pLcq: number; pA: number; exp: number; qualKnown: boolean; lockKnown: boolean; aKnown: boolean };

const K = 2.5;                                                   // skill spread, tuned so top drivers make the A as often as they have
const B = { heat: 0.181, qualifier: 0.205, lower: 0.112, b: 0.181, lcq: 0.306, a: 0.077 };   // per-position start effect (rating model)
const A_PTS = [150, 135, 130, 125, 120, 115, 110, 105, 100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 50, 45, 42, 39, 36, 33];
const N_QUAL = 128, PER_QUAL = 16, LOCKS = 16;

function rng(seed: number) {                                     // mulberry32: same inputs -> same numbers between refreshes
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

export type DivisionProjection = { drivers: Map<string, Projection>; heatCut: number; lockCut: number; heatsDone: boolean; qualsDone: boolean };

export function projectDivision(drivers: ProjDriver[], heats: ProjHeat[], results: ProjResult[], iterations = 600): DivisionProjection {
  const rating = new Map(drivers.map(d => [d.id, d.rating]));
  const R = (id: string) => rating.get(id) ?? -0.15;
  const rand = rng(hash(JSON.stringify([heats.length, results.length, results.map(r => r.id + r.label + r.finish).join()])));
  const gumbel = () => -Math.log(-Math.log(Math.max(rand(), 1e-12)));

  const posted = (t: ProjResult['type'], pred: (r: ProjResult) => boolean = () => true) => results.filter(r => r.type === t && pred(r));
  const heatRes = new Map(posted('heat').map(r => [r.id, r]));
  const qualRes = new Map(posted('qualifier').map(r => [r.id, r]));
  const byLabel = (rs: ProjResult[]) => { const m = new Map<string, ProjResult[]>(); for (const r of rs) m.set(r.label, [...(m.get(r.label) ?? []), r]); for (const v of m.values()) v.sort((a, b) => a.finish - b.finish); return m; };
  const mainsPosted = (letter: string) => byLabel(posted('main', r => r.letter === letter));
  const lcqPosted = byLabel(posted('lcq')).get('LCQ') ?? null;
  const aPosted = mainsPosted('A').get('A Main') ?? null;

  const everyone = [...new Set([...heats.flatMap(h => h.drivers.map(d => d.id)), ...heatRes.keys()])];
  const heatsDone = heats.every(h => h.drivers.some(d => heatRes.has(d.id)));
  const tot = new Map(everyone.map(id => [id, { q: 0, l: 0, c: 0, a: 0, pts: 0 }]));
  const heatCuts: number[] = [], lockCuts: number[] = [];

  /** Simulated finish order of a lineup (ids in starting order). */
  const race = (lineup: string[], b: number, dnf = 0.04) => lineup.map((id, i) => ({ id, p: K * R(id) - b * (i + 1) + gumbel() - (rand() < dnf ? 100 : 0) }))
    .sort((x, y) => y.p - x.p).map(x => x.id);
  const heatPts = (f: number) => (f <= 6 ? 7 - f : 0);

  // standard normal (Box-Muller) for the night-to-night variation below
  const normal = () => Math.sqrt(-2 * Math.log(Math.max(rand(), 1e-12))) * Math.cos(2 * Math.PI * rand());
  for (let it = 0; it < iterations; it++) {
    // each simulated night differs: how hard passing is (track conditions) and how many heat starters scratch
    const bMul = Math.exp(0.3 * normal()), scratch = 0.01 + 0.05 * rand();
    const pts = new Map<string, number>(everyone.map(id => [id, 0]));
    const add = (id: string, n: number) => pts.set(id, (pts.get(id) ?? 0) + n);
    const hp = new Map<string, number>();
    // heats: posted drivers keep their result; the rest race their drawn heat among themselves
    for (const id of everyone) { const r = heatRes.get(id); if (r) { hp.set(id, r.start != null && r.status !== 'dns' ? passingPoints(r.start, r.finish) : 0); add(id, r.status === 'dns' ? 0 : heatPts(r.finish)); } }
    for (const h of heats) {
      // once a heat's results are posted, anyone in its lineup without a result didn't start (scratch, swap, name change)
      if (h.drivers.some(d => heatRes.has(d.id))) { for (const d of h.drivers) if (!heatRes.has(d.id)) hp.set(d.id, 0); continue; }
      const lineup = [...h.drivers].sort((a, b) => a.start - b.start);
      const todo = lineup.filter(d => { if (rand() < scratch) { hp.set(d.id, 0); return false; } return true; });
      if (!todo.length) continue;
      const fin = race(todo.map(d => d.id), B.heat * bMul, 0.066);
      fin.forEach((id, i) => { const st = todo.find(d => d.id === id)!.start; hp.set(id, passingPoints(st, i + 1)); add(id, heatPts(i + 1)); });
    }
    const heatRank = [...everyone].sort((a, b) => (hp.get(b) ?? 0) - (hp.get(a) ?? 0) || rand() - 0.5);
    const Q = heatRank.slice(0, N_QUAL), rest = heatRank.slice(N_QUAL);
    heatCuts.push(hp.get(Q[Q.length - 1]) ?? 0);
    // qualifiers: four-car inversion for the top 32, then straight up from the third row back
    const quals: string[][] = Array.from({ length: 8 }, () => Array(PER_QUAL).fill(''));
    Q.forEach((id, i) => { const q = i % 8, row = Math.floor(i / 8); quals[q][row < 4 ? 3 - row : row] = id; });
    const comb = new Map(hp);
    for (const lineup of quals) {
      const ids = lineup.filter(Boolean);
      const todo = ids.filter(id => !qualRes.has(id));
      for (const id of ids) { const r = qualRes.get(id); if (r) { comb.set(id, (comb.get(id) ?? 0) + (r.start != null && r.status !== 'dns' ? passingPoints(r.start, r.finish) : 0)); add(id, r.status === 'dns' ? 0 : heatPts(r.finish)); } }
      if (todo.length) race(todo, B.qualifier).forEach((id, i) => { comb.set(id, (comb.get(id) ?? 0) + passingPoints(lineup.indexOf(id) + 1, i + 1)); add(id, heatPts(i + 1)); });
    }
    const Qr = [...Q].sort((a, b) => (comb.get(b) ?? 0) - (comb.get(a) ?? 0) || rand() - 0.5);
    const locks = Qr.slice(0, LOCKS), bPool = Qr.slice(LOCKS);
    lockCuts.push(comb.get(locks[locks.length - 1]) ?? 0);
    // lower mains, bottom up: F (433+), E (337-432), D (241-336), C (129-240); top 2 of each move up one level
    const tiers = [rest.slice(0, 112), rest.slice(112, 208), rest.slice(208, 304), rest.slice(304)];   // C, D, E, F
    let up: string[][] = Array.from({ length: 8 }, () => []);
    for (let t = tiers.length - 1; t >= 0; t--) {
      const letter = 'CDEF'[t], done = mainsPosted(letter);
      const next: string[][] = Array.from({ length: 8 }, () => []);
      if (done.size >= 8) { [...done.values()].slice(0, 8).forEach((rs, m) => { next[m] = rs.slice(0, 2).map(r => r.id); }); }
      else tiers[t].forEach((id, i) => { next[i % 8].push(id); });
      if (done.size < 8) for (let m = 0; m < 8; m++) { const lineup = [...next[m], ...up[m]]; next[m] = lineup.length > 2 ? race(lineup, B.lower, 0.12).slice(0, 2) : lineup; }
      up = next;
    }
    // B mains: 17th-128th round-robin by combined points, C transfers at the back; top 2 to the LCQ
    let winners: string[] = [], seconds: string[] = [];
    const bDone = mainsPosted('B');
    if (bDone.size >= 8) for (const rs of bDone.values()) { rs.forEach(r => add(r.id, r.status === 'dns' ? 0 : (r.finish <= 2 ? 0 : Math.max(13 - r.finish, 1)))); if (rs[0]) winners.push(rs[0].id); if (rs[1]) seconds.push(rs[1].id); }
    else for (let m = 0; m < 8; m++) {
      const fin = race([...bPool.filter((_, i) => i % 8 === m), ...up[m]], B.b, 0.05);
      fin.forEach((id, i) => { if (i >= 2) add(id, Math.max(13 - (i + 1), 1)); });
      winners.push(fin[0]); seconds.push(fin[1]);
    }
    const byComb = (a: string, b: string) => (comb.get(b) ?? 0) - (comb.get(a) ?? 0);
    winners = winners.filter(Boolean).sort(byComb); seconds = seconds.filter(Boolean).sort(byComb);
    let lcqFin: string[];
    if (lcqPosted) { lcqFin = lcqPosted.map(r => r.id); lcqPosted.forEach(r => { if (r.finish > 8) add(r.id, Math.max(29 - r.finish, 13)); }); }
    else { lcqFin = race([...winners, ...seconds], B.lcq); lcqFin.forEach((id, i) => { if (i >= 8) add(id, Math.max(29 - (i + 1), 13)); }); }
    const aField = aPosted ? aPosted.map(r => r.id) : [...locks, ...lcqFin.slice(0, 8)];
    const aFin = aPosted ? aPosted.map(r => r.id) : race(aField, B.a, 0.08);
    aFin.forEach((id, i) => add(id, A_PTS[Math.min(i, 23)]));
    for (const id of everyone) {
      const t = tot.get(id); if (!t) continue;
      t.pts += pts.get(id) ?? 0;
    }
    for (const id of Q) tot.get(id)!.q++;
    for (const id of locks) tot.get(id)!.l++;
    for (const id of aField) { const t = tot.get(id); if (t) t.a++; }
    for (const id of (lcqPosted ? lcqPosted.map(r => r.id) : [...winners, ...seconds])) { const t = tot.get(id); if (t) t.c++; }
  }
  const qualDone = Qr0(results);
  const median = (xs: number[]) => { const v = [...xs].sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : 0; };
  const out = new Map<string, Projection>();
  for (const [id, t] of tot) out.set(id, { pQual: t.q / iterations, pLock: t.l / iterations, pLcq: t.c / iterations, pA: t.a / iterations, exp: Math.round(t.pts / iterations),
    qualKnown: heatsDone, lockKnown: heatsDone && qualDone, aKnown: !!aPosted });
  return { drivers: out, heatCut: median(heatCuts), lockCut: median(lockCuts), heatsDone, qualsDone: heatsDone && qualDone };
}

/** Qualifiers are all in once every qualifier race has been posted (8 of them). */
function Qr0(results: ProjResult[]) { return new Set(results.filter(r => r.type === 'qualifier').map(r => r.label)).size >= 8; }
