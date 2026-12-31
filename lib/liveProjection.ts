import 'server-only';
import { fetchAll, recentDb as liveDb } from './db';
import { normName } from './lineups';
import type { LiveRow } from './liveResults';
import { passingPoints } from './passing';
import { projectDivision, type DivisionProjection, type Projection, type ProjResult } from './projection';
import { shootoutRatings } from './shootout';
import { makeResolver } from './resolve';

const memo = new Map<string, DivisionProjection>();
/** Heats on the 2026-27 schedule, so a division without posted lineups knows when its heats are complete. */
const SCHEDULED_HEATS: Record<string, number> = { winged_outlaw: 34, stock_nonwing: 53, winged_aclass: 54, nonwing_outlaw: 50 };
const N_QUAL = 128;
export type Cutlines = Record<string, { heat: number; lock: number; heatsDone: boolean; qualsDone: boolean }>;   // per server instance: same data -> no re-simulation

/** Projections for every division with heat lineups or heat results: `${division}|${driver id}` -> projection.
 *  Without lineups, the heats are rebuilt from the posted results; until they are all in, the qualifier line is the
 *  pace estimate (the score at the same share of drivers so far as 128 is of the whole field). */
export async function liveProjections(results: LiveRow[]): Promise<{ drivers: Record<string, Projection>; cuts: Cutlines }> {
  const lineups = await fetchAll<{ race_date: string; division_key: string; race_label: string; race_type: string; start_pos: number; name_raw: string; driver_id: string | null }>(
    (a, b) => liveDb.from('shootout_lineups').select('race_date,division_key,race_label,race_type,start_pos,name_raw,driver_id').eq('race_type', 'heat').range(a, b)).catch(() => []);
  if (lineups.some(l => !l.driver_id)) {
    const resolve = await makeResolver();
    for (const l of lineups) if (!l.driver_id) l.driver_id = resolve(l.name_raw, { division: l.division_key }).id;
  }
  const key = (id: string | null, name: string) => id ?? `n:${normName(name)}`;
  const divisions = [...new Set([...lineups.map(l => l.division_key), ...results.filter(r => r.race_type === 'heat').map(r => r.division_key)])];
  const ids = [...new Set([...lineups, ...results].map(r => r.driver_id).filter((x): x is string => !!x))];
  const ratings = ids.length ? await shootoutRatings(ids) : new Map();
  const out: Record<string, Projection> = {}; const cuts: Cutlines = {};
  for (const div of divisions) {
    const heatsMap = new Map<string, { id: string; start: number }[]>();
    for (const l of lineups.filter(x => x.division_key === div)) {
      const k = `${l.race_date}|${l.race_label}`; heatsMap.set(k, [...(heatsMap.get(k) ?? []), { id: key(l.driver_id, l.name_raw), start: l.start_pos }]);
    }
    const res: ProjResult[] = results.filter(r => r.division_key === div).map(r => ({ id: key(r.driver_id, r.name_raw), type: r.race_type, letter: r.main_letter,
      label: r.race_label, start: r.start_pos, finish: r.finish_pos, field: r.field_size, status: r.status }));
    const fromResults = heatsMap.size === 0;
    if (fromResults) for (const r of res.filter(x => x.type === 'heat')) heatsMap.set(r.label, [...(heatsMap.get(r.label) ?? []), { id: r.id, start: r.start ?? 99 }]);
    const heats = [...heatsMap.values()].map(drivers => ({ drivers }));
    const everyone = new Set([...heats.flatMap(h => h.drivers.map(d => d.id)), ...res.map(r => r.id)]);
    const drivers = [...everyone].map(id => ({ id, rating: ratings.get(id)?.get(div)?.rating ?? -0.15 }));
    const sig = `${div}|${heats.length}|${everyone.size}|${res.map(r => `${r.id}${r.label}${r.finish}${r.status}`).join(',')}`;
    let proj = memo.get(sig);
    if (!proj) { proj = projectDivision(drivers, heats, res); memo.set(sig, proj); if (memo.size > 40) memo.delete(memo.keys().next().value!); }
    for (const [id, p] of proj.drivers) if (!id.startsWith('n:')) out[`${div}|${id}`] = p;
    let heatCut = proj.heatCut, heatsDone = proj.heatsDone;
    if (fromResults && heatsMap.size < (SCHEDULED_HEATS[div] ?? 0)) {
      // heats still running and no lineups: the simulation can't see who's left, so use the pace of the posted heats
      heatsDone = false;
      const scores = res.filter(x => x.type === 'heat').map(x => (x.status === 'dns' || x.start == null ? 0 : passingPoints(x.start, x.finish))).sort((a, b) => b - a);
      const field = Math.round(scores.length / heatsMap.size * SCHEDULED_HEATS[div]);
      const at = Math.min(scores.length - 1, Math.max(0, Math.round(N_QUAL * scores.length / Math.max(field, 1)) - 1));
      heatCut = scores[at] ?? 0;
      for (const [id, p] of proj.drivers) if (!id.startsWith('n:')) out[`${div}|${id}`] = { ...p, qualKnown: false, lockKnown: false };
    }
    cuts[div] = { heat: heatCut, lock: proj.lockCut, heatsDone, qualsDone: heatsDone && proj.qualsDone };
  }
  return { drivers: out, cuts };
}
