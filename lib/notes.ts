import 'server-only';
import { db, fetchAll } from './db';

export type CatalogRace = {
  event: 'chilibowl' | 'shootout'; race_id: string; year: number; day: string; label: string;
  race_type: string; main_letter: string | null; race_order: number; video_url: string | null;
};
export type LineupRow = {
  race_id: string; driver_id: string; display_name: string; car_number: string | null;
  start_pos: number | null; finish_pos: number | null; status: string;
};

/** Missing views (before 0018_race_notes.sql is run) read as empty rather than failing the page. */
async function safe<T>(read: () => Promise<T[]>): Promise<T[]> {
  try { return await read(); } catch (e) {
    if (/PGRST205|42P01|does not exist|Could not find/i.test(e instanceof Error ? e.message : String(e))) return [];
    throw e;
  }
}

export async function catalogYears(event: string) {
  const rows = await safe(() => fetchAll<{ year: number }>((a, b) => db.from('race_catalog').select('year').eq('event', event)
    .order('year', { ascending: false }).range(a, b)));
  return [...new Set(rows.map(r => r.year))];
}

export async function catalogRaces(event: string, year: number) {
  return safe(() => fetchAll<CatalogRace>((a, b) => db.from('race_catalog').select('*').eq('event', event).eq('year', year)
    .order('day').order('race_order').range(a, b)));
}

export async function raceLineup(raceId: string) {
  const rows = await safe(() => fetchAll<LineupRow>((a, b) => db.from('race_lineup').select('*').eq('race_id', raceId).range(a, b)));
  return rows.sort((x, y) => (x.start_pos ?? 99) - (y.start_pos ?? 99));
}

/** Labels for a set of races, e.g. "2026 Chili Bowl · Wed · Heat 4". Public race data, read with the service key. */
export async function raceLabels(ids: string[]) {
  const out: Record<string, { label: string; event: string; year: number }> = {};
  for (let i = 0; i < ids.length; i += 150) {
    const rows = await safe(() => fetchAll<CatalogRace>((a, b) => db.from('race_catalog').select('*').in('race_id', ids.slice(i, i + 150)).range(a, b)));
    for (const r of rows) out[r.race_id] = { event: r.event, year: r.year, label: raceTitle(r) };
  }
  return out;
}

const DAYS: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat' };
export function raceTitle(r: CatalogRace) {
  return r.event === 'chilibowl' ? `${r.year} Chili Bowl · ${DAYS[r.day] ?? r.day} · ${r.label}` : `${r.year} Shootout · ${r.label} (Race ${r.race_order})`;   // Shootout heats aren't numbered; the race number tells them apart
}
