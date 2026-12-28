import 'server-only';
import { db, fetchAll } from './db';
import { tierRank } from '@/components/ShootoutChip';

/** Divisions in the order the Shootout page lists them. */
export const DIVISIONS: { key: string; name: string }[] = [
  { key: 'winged_outlaw', name: 'Winged Outlaw' },
  { key: 'nonwing_outlaw', name: 'Non-Wing Outlaw' },
  { key: 'winged_aclass', name: 'Winged A-Class' },
  { key: 'nonwing_aclass', name: 'Non-Wing A-Class' },
  { key: 'stock_nonwing', name: 'Stock Non-Wing' },
  { key: 'restricted_aclass', name: 'Restricted A-Class' },
  { key: 'junior_sprint', name: 'Junior Sprints' },
];
export const divisionOrder = (k: string) => { const i = DIVISIONS.findIndex(d => d.key === k); return i < 0 ? 99 : i; };

export type ShootoutDriverYear = {
  driver_id: string; display_name: string; year: number; division: string; division_key: string; youth: boolean;
  car_number: string | null; hometown: string | null; races: number;
  heat_start: number | null; heat_finish: number | null; heat_status: string | null;
  qual_start: number | null; qual_finish: number | null; qual_status: string | null;
  best_main: string | null; main_start: number | null; main_finish: number | null; main_status: string | null;
  transfers_in: number; chili_bowl_driver: boolean;
};

export type ShootoutRun = {
  year: number; race_no: number; division: string; division_key: string; wing: string; youth: boolean;
  race_type: 'heat' | 'qualifier' | 'lcq' | 'main'; main_letter: string | null; race_label: string; laps: number | null;
  field_size: number; car_number: string | null; start_pos: number | null; finish_pos: number | null; status: string;
  positions_gained: number | null; transferred: boolean;
};

/** Until supabase/migrations/0013_shootout.sql has been run, the Shootout tables don't exist: show nothing rather than fail. */
function missing(e: unknown) {
  const s = e instanceof Error ? e.message : JSON.stringify(e);
  return /PGRST205|42P01|does not exist|Could not find the table/i.test(s);
}
async function safe<T>(read: () => Promise<T[]>): Promise<T[]> {
  try { return await read(); } catch (e) { if (missing(e)) return []; throw e; }
}

export async function shootoutYears(): Promise<number[]> {
  const rows = await safe(() => fetchAll<{ year: number }>((a, b) => db.from('shootout_races').select('year')
    .eq('race_type', 'main').eq('main_letter', 'A').order('year', { ascending: false }).range(a, b)));
  return [...new Set(rows.map(r => r.year))];
}

/** Every driver in one year's Shootout, one row per division he ran. */
export async function shootoutBoard(year: number) {
  return safe(() => fetchAll<ShootoutDriverYear>((a, b) => db.from('shootout_driver_years').select('*').eq('year', year)
    .order('division_key').order('driver_id').range(a, b)));
}

/** All of one driver's Shootout races, newest year first, in race order. */
export async function shootoutHistory(driverId: string) {
  return safe(() => fetchAll<ShootoutRun>((a, b) => db.from('driver_shootout_history').select('*').eq('driver_id', driverId)
    .order('year', { ascending: false }).order('race_no').range(a, b)));
}

/** Furthest main first (A, then LCQ, then B...), then finish in it; drivers who never made a main go last, by heat finish. */
export function byFurthest(a: ShootoutDriverYear, b: ShootoutDriverYear) {
  const ra = tierRank(a.best_main), rb = tierRank(b.best_main);
  if (ra !== rb) return ra - rb;
  const fa = a.best_main ? (a.main_status === 'finished' || a.main_status === 'dnf' ? a.main_finish ?? 99 : 98) : (a.heat_finish ?? 99);
  const fb = b.best_main ? (b.main_status === 'finished' || b.main_status === 'dnf' ? b.main_finish ?? 99 : 98) : (b.heat_finish ?? 99);
  return fa - fb || a.display_name.localeCompare(b.display_name);
}

/* ---------- Pool ---------- */

export const POOL_SECTIONS: { key: string; name: string; divisions: string[] }[] = [
  { key: 'quad', name: 'Quadruple Picks', divisions: ['winged_outlaw', 'nonwing_outlaw', 'winged_aclass', 'stock_nonwing'] },
  { key: 'winged_outlaw', name: 'Winged Outlaw', divisions: ['winged_outlaw'] },
  { key: 'nonwing_outlaw', name: 'Non-Wing Outlaw', divisions: ['nonwing_outlaw'] },
  { key: 'winged_aclass', name: 'Winged A-Class', divisions: ['winged_aclass'] },
  { key: 'stock_nonwing', name: 'Stock Non-Wing', divisions: ['stock_nonwing'] },
];

export type PoolPick = {
  year: number; section: string; group_no: number; sort: number; driver_id: string; display_name: string;
  car_label: string | null; chili_bowl_driver: boolean;
};

export async function shootoutPoolYears(): Promise<number[]> {
  const rows = await safe(() => fetchAll<{ year: number }>((a, b) => db.from('shootout_pool_entries').select('year')
    .order('year', { ascending: false }).range(a, b)));
  return [...new Set(rows.map(r => r.year))];
}

/** Every pick option of the pool years from..to (the selected year's groups, plus earlier years for the Gr column). */
export async function shootoutPool(from: number, to: number) {
  return safe(() => fetchAll<PoolPick>((a, b) => db.from('shootout_pool_board').select('*').gte('year', from).lte('year', to)
    .order('section').order('group_no').order('sort').range(a, b)));
}

/** Shootout runs of these drivers in the years from..to, as driver -> year -> division -> runs. */
export async function shootoutRuns(ids: string[], from: number, to: number) {
  const out = new Map<string, Map<number, Map<string, ShootoutRun[]>>>();
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const rows = await safe(() => fetchAll<ShootoutRun & { driver_id: string }>((a, b) => db.from('driver_shootout_history').select('*')
      .in('driver_id', chunk).gte('year', from).lte('year', to).order('race_no').range(a, b)));
    for (const r of rows) {
      const d = out.get(r.driver_id) ?? new Map(); out.set(r.driver_id, d);
      const y = d.get(r.year) ?? new Map(); d.set(r.year, y);
      const list = y.get(r.division_key) ?? []; y.set(r.division_key, list);
      list.push(r);
    }
  }
  return out;
}

/* ---------- Ratings (scripts/shootout_ratings.py) ---------- */

export type ShootoutRating = { driver_id: string; division_key: string; rating: number; overall: number; evidence: number;
  through_year: number; div_rank: number | null; div_rated: number };

/** Ratings for these drivers, as driver -> division -> rating. Empty until 0019 is run and the ratings are loaded. */
export async function shootoutRatings(ids: string[]) {
  const out = new Map<string, Map<string, ShootoutRating>>();
  for (let i = 0; i < ids.length; i += 150) {
    const rows = await safe(() => fetchAll<ShootoutRating>((a, b) => db.from('shootout_rating_ranks').select('*')
      .in('driver_id', ids.slice(i, i + 150)).range(a, b)));
    for (const r of rows) {
      const m = out.get(r.driver_id) ?? new Map(); out.set(r.driver_id, m);
      m.set(r.division_key, { ...r, rating: Number(r.rating), overall: Number(r.overall), evidence: Number(r.evidence) });
    }
  }
  return out;
}

/** "Runs like group N" by rank: the section's rated drivers are ordered by rating and split into the pool's groups by their
 *  sizes, so a driver who rates 3rd of 51 in a section with groups of about 8 runs like a group 1. (Shootout groups sit too
 *  close together in rating for a straight scale.) Returns driver -> fractional group, e.g. 2.4. */
export function runsLike(rated: { driver: string; group: number; L: number }[]) {
  const out = new Map<string, number>();
  if (rated.length < 2) return out;
  const sizes = new Map<number, number>();
  for (const r of rated) sizes.set(r.group, (sizes.get(r.group) ?? 0) + 1);
  const groups = [...sizes.keys()].sort((a, b) => a - b);
  const sorted = [...rated].sort((a, b) => b.L - a.L);
  sorted.forEach((r, k) => {
    let pos = k + 0.5;                               // place in the order, in drivers
    for (const g of groups) {
      const n = sizes.get(g)!;
      if (pos <= n) { out.set(r.driver, g - 0.5 + pos / n); return; }
      pos -= n;
    }
    out.set(r.driver, groups[groups.length - 1] + 0.5);
  });
  return out;
}
