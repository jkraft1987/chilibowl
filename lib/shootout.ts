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
