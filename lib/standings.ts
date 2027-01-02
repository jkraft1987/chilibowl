import 'server-only';
import { fetchAll, recentDb as liveDb } from './db';
import { liveResults } from './liveResults';
import { POOL_SECTIONS, type ShootoutRun } from './shootout';
import { runPoints } from './shootoutPoints';

export type StandingPick = { section: string; group: number; driver: string; name: string; points: number; quals: number };
export type Standing = { rank: number; entrant: string; tiebreaker: string | null; total: number; quals: number; bySection: Record<string, number>; picks: StandingPick[] };

/** Every pool entry scored with the live (unofficial) results: pool points per pick, per section, and in total. */
export async function standings(year: number): Promise<{ rows: Standing[]; races: number }> {
  const [picks, results, names] = await Promise.all([
    fetchAll<{ entrant: string; tiebreaker: string | null; section: string; group_no: number; driver_id: string }>((a, b) =>
      liveDb.from('shootout_pool_picks').select('entrant,tiebreaker,section,group_no,driver_id').eq('year', year).range(a, b)).catch(() => []),
    liveResults(year),
    fetchAll<{ driver_id: string; display_name: string; section: string; group_no: number }>((a, b) =>
      liveDb.from('shootout_pool_board').select('driver_id,display_name,section,group_no').eq('year', year).range(a, b)).catch(() => []),
  ]);
  const name = new Map(names.map(n => [`${n.section}|${n.driver_id}`, n.display_name]));
  // pool points per driver per division from the posted results
  const byDiv = new Map<string, number>();
  const inQual = new Set<string>();   // driver|division pairs that ran a qualifier
  for (const r of results) {
    if (!r.driver_id) continue;
    const k = `${r.driver_id}|${r.division_key}`;
    if (r.race_type === 'qualifier') inQual.add(k);
    byDiv.set(k, (byDiv.get(k) ?? 0) + runPoints({ race_type: r.race_type, main_letter: r.main_letter, status: r.status, finish_pos: r.finish_pos, field_size: r.field_size } as ShootoutRun));
  }
  const divisionsOf = new Map(POOL_SECTIONS.map(s => [s.key, s.divisions]));
  const ptsFor = (section: string, driver: string) => (divisionsOf.get(section) ?? []).reduce((t, d) => t + (byDiv.get(`${driver}|${d}`) ?? 0), 0);
  const qualsFor = (section: string, driver: string) => (divisionsOf.get(section) ?? []).filter(d => inQual.has(`${driver}|${d}`)).length;
  const entries = new Map<string, Standing>();
  for (const p of picks) {
    const e = entries.get(p.entrant) ?? { rank: 0, entrant: p.entrant, tiebreaker: p.tiebreaker, total: 0, quals: 0, bySection: {}, picks: [] };
    const pts = ptsFor(p.section, p.driver_id), quals = qualsFor(p.section, p.driver_id);
    e.picks.push({ section: p.section, group: p.group_no, driver: p.driver_id, name: name.get(`${p.section}|${p.driver_id}`) ?? '?', points: pts, quals });
    e.quals += quals;
    e.bySection[p.section] = (e.bySection[p.section] ?? 0) + pts; e.total += pts;
    entries.set(p.entrant, e);
  }
  const order = POOL_SECTIONS.map(s => s.key);
  const rows = [...entries.values()].sort((a, b) => b.total - a.total || a.entrant.localeCompare(b.entrant));
  rows.forEach((r, i) => { r.rank = i > 0 && r.total === rows[i - 1].total ? rows[i - 1].rank : i + 1;
    r.picks.sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section) || a.group - b.group); });
  return { rows, races: new Set(results.map(r => `${r.division_key}|${r.race_label}`)).size };
}
