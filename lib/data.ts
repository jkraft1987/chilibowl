import 'server-only';
import { db, fetchAll } from './db';

export type Night = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';
export const NIGHT_NAME: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
export const NIGHT_SHORT: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat' };

export type BoardRow = {
  year: number; pool_group: string; pool_kind: 'night' | 'golden' | 'platinum' | 'at_large'; pool_night: Night | null;
  section_order: number; night_order: number; driver_id: string; display_name: string; car_number: string;
  rookie: boolean; listed_night: Night | null;
};

export type DriverYear = {
  driver_id: string; display_name: string; year: number;
  pool_group: string | null; pool_kind: string | null; pool_night: Night | null; rookie: boolean; car_number: string | null;
  raced_night: Night | null; prelim_main: string | null; prelim_finish: number | null; prelim_start: number | null; prelim_status: string | null;
  sat_main: string | null; sat_finish: number | null; sat_start: number | null; sat_status: string | null; no_show: boolean;
};

export type RaceRow = {
  year: number; day: Night; is_prelim: boolean; label: string; race_type: string; main_letter: string | null; race_order: number;
  laps: number | null; car_number: string; start_pos: number; finish_pos: number | null; status: string; positions_gained: number | null; transferred: boolean;
  video_url: string | null;
};

export type Entry = {
  driver_id: string; year: number; car_number: string; rookie: boolean; owner: string | null;
  chassis: string | null; engine: string | null; engine_builder: string | null; engine_make: string | null; sponsors: string[];
};

/** Entry-list rows for one year, keyed by driver (a driver with two cars keeps the first). */
export async function entriesForYear(year: number) {
  const rows = await fetchAll<Entry>((a, b) => db.from('driver_entries').select('*').eq('year', year).order('driver_id').range(a, b));
  const out = new Map<string, Entry>();
  for (const r of rows) if (!out.has(r.driver_id)) out.set(r.driver_id, r);
  return out;
}

export async function poolYears(): Promise<number[]> {
  const rows = await fetchAll<{ year: number }>((a, b) => db.from('events').select('year').order('year', { ascending: false }).range(a, b));
  return rows.map(r => r.year);
}

export async function board(year: number) {
  return fetchAll<BoardRow>((a, b) => db.from('pool_board').select('*').eq('year', year)
    .order('section_order').order('night_order').order('pool_group').order('display_name').range(a, b));
}

/** Every driver-year from `fromYear` to `toYear` (inclusive), keyed by driver then year. */
export async function driverYears(fromYear: number, toYear: number) {
  const rows = await fetchAll<DriverYear>((a, b) => db.from('driver_years').select('*')
    .gte('year', fromYear).lte('year', toYear).order('driver_id').order('year').range(a, b));
  const byDriver = new Map<string, Map<number, DriverYear>>();
  for (const r of rows) {
    if (!byDriver.has(r.driver_id)) byDriver.set(r.driver_id, new Map());
    byDriver.get(r.driver_id)!.set(r.year, r);
  }
  return byDriver;
}

export async function driver(id: string) {
  const { data, error } = await db.from('drivers').select('id, display_name, hometown').eq('id', id).maybeSingle();
  if (error) throw new Error(JSON.stringify(error));
  return data as { id: string; display_name: string; hometown: string | null } | null;
}

export async function driverHistory(id: string) {
  const years = await fetchAll<DriverYear>((a, b) => db.from('driver_years').select('*').eq('driver_id', id).order('year', { ascending: false }).range(a, b));
  const races = await fetchAll<RaceRow>((a, b) => db.from('driver_race_history')
    .select('year, day, is_prelim, label, race_type, main_letter, race_order, laps, car_number, start_pos, finish_pos, status, positions_gained, transferred, video_url')
    .eq('driver_id', id).order('year', { ascending: false }).order('race_order').range(a, b));
  const entries = await fetchAll<Entry>((a, b) => db.from('driver_entries').select('*').eq('driver_id', id).order('year', { ascending: false }).range(a, b));
  return { years, races, entries };
}

export type TeamCar = {
  operation_id: string; operation_name: string; year: number; entered_as: string | null; team_name: string;
  driver_id: string; driver: string; car_number: string; rookie: boolean; chassis: string | null; engine: string | null;
  engine_builder: string | null; engine_make: string | null; raced_night: Night | null;
  prelim_main: string | null; prelim_finish: number | null; prelim_start: number | null; prelim_status: string | null;
  sat_main: string | null; sat_finish: number | null; sat_start: number | null; sat_status: string | null;
  no_show: boolean | null; did_not_race: boolean;
};

export async function teamCars(operationId: string) {
  return fetchAll<TeamCar>((a, b) => db.from('team_cars').select('*').eq('operation_id', operationId)
    .order('year', { ascending: false }).order('car_number').range(a, b));
}

/** driver id -> { operation id, name } for one year (first car if a driver had two). */
export async function driverTeamsForYear(year: number) {
  const rows = await fetchAll<{ driver_id: string; operation_id: string; operation_name: string }>((a, b) =>
    db.from('driver_teams').select('driver_id, operation_id, operation_name').eq('year', year).order('driver_id').range(a, b));
  const out = new Map<string, { operation_id: string; operation_name: string }>();
  for (const r of rows) if (!out.has(r.driver_id)) out.set(r.driver_id, r);
  return out;
}

/** year -> operation for one driver. */
export async function teamsForDriver(driverId: string) {
  const rows = await fetchAll<{ year: number; operation_id: string; operation_name: string }>((a, b) =>
    db.from('driver_teams').select('year, operation_id, operation_name').eq('driver_id', driverId).range(a, b));
  return new Map(rows.map(r => [r.year, r]));
}

export type PrelimYear = {
  driver_id: string; year: number;
  heat_start: number | null; heat_finish: number | null; heat_status: string | null;
  qual_start: number | null; qual_finish: number | null; qual_status: string | null;
  main_letter: string | null; main_start: number | null; main_finish: number | null; main_status: string | null;
  transfers_in: number; heat_field: number | null; qual_field: number | null;
};

export type MetricYear = {
  driver_id: string; year: number; pool_points: number | null; group_rank: number | null; group_size: number | null;
  vs_avg: number | null; vs_leader: number | null; ran_like: number | null;
  edge_in: number | null; runs_like_in: number | null; history_in: number | null; history_tag: string | null; pick_pct: number | null;
};

async function byDriverYear<T extends { driver_id: string; year: number }>(view: string, fromYear: number, toYear: number) {
  const rows = await fetchAll<T>((a, b) => db.from(view).select('*').gte('year', fromYear).lte('year', toYear)
    .order('driver_id').order('year').range(a, b));
  const out = new Map<string, Map<number, T>>();
  for (const r of rows) {
    if (!out.has(r.driver_id)) out.set(r.driver_id, new Map());
    out.get(r.driver_id)!.set(r.year, r);
  }
  return out;
}

/** Prelim night (heat, qualifier, best main) for every driver-year in range. */
export const prelimYears = (fromYear: number, toYear: number) => byDriverYear<PrelimYear>('driver_prelim', fromYear, toYear);

/** Pool metrics (from scripts/build_metrics.py) for every driver-year in range. */
export const metricYears = (fromYear: number, toYear: number) => byDriverYear<MetricYear>('driver_year_metrics', fromYear, toYear);

/** Years that have an entry list, newest first. */
export async function entryYears() {
  const years = await poolYears();
  const have = await Promise.all(years.map(async y => {
    const { data } = await db.from('driver_entries').select('year').eq('year', y).limit(1);
    return (data?.length ?? 0) > 0;
  }));
  return years.filter((_, i) => have[i]);
}

/** One year's entry list (the newest if none is given) in car-number order with each driver's team. */
export async function entryList(want?: number) {
  const years = await entryYears();
  const year = want && years.includes(want) ? want : years[0];
  if (!year) return { year: null, years, rows: [] };
  const [entries, teams, names] = await Promise.all([
    fetchAll<Entry>((a, b) => db.from('driver_entries').select('*').eq('year', year).order('driver_id').range(a, b)),
    driverTeamsForYear(year),
    fetchAll<{ id: string; display_name: string }>((a, b) => db.from('drivers').select('id, display_name').range(a, b)),
  ]);
  const name = new Map(names.map(d => [d.id, d.display_name]));
  const seen = new Set<string>();
  const rows = entries.filter(e => !seen.has(e.driver_id) && seen.add(e.driver_id)).map(e => ({
    driver_id: e.driver_id, display_name: name.get(e.driver_id) ?? '', car_number: e.car_number, rookie: e.rookie,
    team: teams.get(e.driver_id)?.operation_name ?? e.owner ?? null, team_id: teams.get(e.driver_id)?.operation_id ?? null,
  }));
  const carKey = (c: string) => { const m = c.match(/^(\d+)(.*)$/); return m ? [Number(m[1]), m[2]] as const : [9999, c] as const; };
  rows.sort((x, y) => { const a = carKey(x.car_number), b = carKey(y.car_number); return a[0] - b[0] || a[1].localeCompare(b[1]) || x.display_name.localeCompare(y.display_name); });
  return { year, years, rows };
}
