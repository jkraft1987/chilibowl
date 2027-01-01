import 'server-only';
import { fetchAll, recentDb as liveDb } from './db';
import { makeResolver } from './resolve';
import type { ShootoutRun } from './shootout';

export type LiveRow = { pool_year: number; race_date: string; division_key: string; race_label: string; race_type: ShootoutRun['race_type'];
  main_letter: string | null; race_order: number; finish_pos: number; start_pos: number | null; field_size: number; status: string;
  car: string | null; name_raw: string; hometown: string | null; driver_id: string | null };

export async function liveResults(poolYear: number): Promise<LiveRow[]> {
  const rows = await fetchAll<LiveRow>((a, b) => liveDb.from('shootout_live_results')
    .select('pool_year,race_date,division_key,race_label,race_type,main_letter,race_order,finish_pos,start_pos,field_size,status,car,name_raw,hometown,driver_id')
    .eq('pool_year', poolYear).order('race_order').order('finish_pos').range(a, b)).catch(() => [] as LiveRow[]);
  // unlinked rows, and any row whose name belongs to more than one driver, are matched again on read with the current
  // rules (full name, the pool's car number, pool, hometown, car history), so fixes apply without re-posting
  const resolve = await makeResolver();
  for (const r of rows) {
    const m = resolve(r.name_raw, { division: r.division_key, car: r.car, hometown: r.hometown });
    if (!r.driver_id || m.shared) r.driver_id = m.id;
  }
  return rows;
}

/** MRP class name -> our division. Order matters: "Stock Non-Wing" before "Non-Wing Outlaw". */
export function divisionFromClass(line: string): string | null {
  const l = line.toLowerCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ');
  if (/restricted|junior|jr\.? sprint|micro youth|youth/.test(l)) return null;   // classes the pool doesn't cover (Restricted A Class is NOT Winged A-Class)
  const nonwing = /non ?wing|nonwing|no wing/.test(l);
  if (nonwing && !/outlaw/.test(l)) return 'stock_nonwing';                  // "Stock Non-Wing" or plain "Non-Wing"
  if (/outlaw/.test(l) && nonwing) return 'nonwing_outlaw';
  if (/a ?class/.test(l)) return 'winged_aclass';
  if (/outlaw/.test(l) && /wing/.test(l)) return 'winged_outlaw';
  return null;
}

/** "Heat 1", "Qualifier 3", "B-Main 2", "B Main 2", "B2", "LCQ", "Last Chance", "A-Main", "A Feature" -> type, letter, sort order. */
export function raceKind(label: string): { race_type: ShootoutRun['race_type']; main_letter: string | null; order: number; label: string } {
  const l = label.trim(), low = l.toLowerCase();
  const num = Number(low.match(/(\d+)\s*$/)?.[1] ?? low.match(/(\d+)/)?.[1] ?? 0);
  if (/heat/.test(low)) return { race_type: 'heat', main_letter: null, order: 1000 + num, label: `Heat ${num}` };
  if (/lcq|last chance/.test(low)) return { race_type: 'lcq', main_letter: null, order: 5000, label: 'LCQ' };
  if (/qual/.test(low)) return { race_type: 'qualifier', main_letter: null, order: 2000 + num, label: `Qualifier ${num}` };
  const m = low.match(/^([a-z])(?:\s*-?\s*(?:main|feature))?\s*-?\s*(\d*)$/) ?? low.match(/^([a-z])\s*-?\s*(?:main|feature)\s*(\d*)$/);
  if (m || /feature|a main|a-main/.test(low)) {
    const letter = (m?.[1] ?? 'a').toUpperCase(), n = Number(m?.[2] || 0);
    if (letter === 'A') return { race_type: 'main', main_letter: 'A', order: 6000, label: 'A Main' };
    const order = letter === 'B' ? 4000 + n : 3000 + (90 - letter.charCodeAt(0)) * 20 + n;
    return { race_type: 'main', main_letter: letter, order, label: `${letter}${n || ''} Main` };
  }
  return { race_type: 'heat', main_letter: null, order: 1000 + num, label: l };
}

export type ParsedRace = { division_key: string; kind: ReturnType<typeof raceKind>;
  rows: { finish_pos: number; start_pos: number | null; status: string; car: string | null; name_raw: string; hometown: string | null }[] };

/** Parse MRP's unofficial results as copied from the site: a class line ("Sawyer Chassis Winged Outlaw"), a race line
 *  ("Race 1 | Heat 1"), a header, then tab-separated rows: Finish, Start, #, Competitor (often twice), Hometown, +/-.
 *  Several races (and classes) can be pasted at once. */
export function parseResults(text: string) {
  const races: ParsedRace[] = [], problems: string[] = [];
  let division: string | null = null, cur: ParsedRace | null = null, skipClass = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\u00a0/g, ' ').trim();
    if (!line || /^\d+\s+laps?$/i.test(line) || /^finish\b/i.test(line)) continue;
    const race = line.match(/^race\s*\d+\s*[|:-]\s*(.+)$/i);
    if (race) {
      cur = null;
      if (skipClass || !division) { if (!skipClass) problems.push(`No class line before "${line}"`); continue; }
      cur = { division_key: division, kind: raceKind(race[1]), rows: [] }; races.push(cur); continue;
    }
    const cells = (raw.includes('\t') ? raw.split('\t') : raw.split(/\s{2,}/)).map(c => c.replace(/\u00a0/g, ' ').trim()).filter(Boolean);
    const FIN = /^(\d+)?\s*(dnf|dns|dq|ns)?$/i;   // "9", "9 DNF", "DNF", "DNS"
    const looksRow = cells.length >= 4 && FIN.test(cells[0]) && cells[0] !== '';
    if (!looksRow) {
      const d = divisionFromClass(line);
      if (d) { division = d; skipClass = false; cur = null; continue; }
      if (!/^race\b/i.test(line) && cells.length <= 3 && /[a-z]/i.test(line) && !/^\d/.test(line)) { division = null; skipClass = true; cur = null; problems.push(`Skipped a class we don't track: ${line}`); continue; }
      problems.push(`Couldn't read: ${line}`); continue;
    }
    if (!cur) { if (!skipClass) problems.push(`No race line before: ${line}`); continue; }
    const [fin, start, car, ...rest] = cells;
    // rest: name, (name again), hometown, +/-
    let name = rest[0] ?? '', i = 1;
    if (rest[1] && rest[1].toLowerCase() === name.toLowerCase()) i = 2;
    const tail = rest.slice(i);
    const hometown = tail.find(c => /,/.test(c) || /[a-z]/i.test(c) && !/^[-+]?\d+$|^-$/.test(c)) ?? null;
    name = name.replace(/\s+/g, ' ');
    const fm = fin.match(FIN)!, tag = (fm[2] ?? '').toLowerCase();
    const status = !tag ? 'finished' : tag === 'dq' ? 'dq' : tag === 'dnf' ? 'dnf' : 'dns';
    cur.rows.push({ finish_pos: fm[1] ? Number(fm[1]) : cur.rows.length + 1, start_pos: /^\d+$/.test(start) ? Number(start) : null,
      status, car: car || null, name_raw: name, hometown });
  }
  return { races: races.filter(r => r.rows.length), problems };
}

/** Share of pool entries that picked each driver: `${section}|${driver}` -> 0..1. Empty until 0024 has been run. */
export async function pickShares(poolYear: number): Promise<Record<string, number>> {
  const rows = await fetchAll<{ section: string; driver_id: string; picks: number; entries: number }>((a, b) => liveDb.from('shootout_pick_pct')
    .select('section,driver_id,picks,entries').eq('year', poolYear).range(a, b)).catch(() => []);
  return Object.fromEntries(rows.filter(r => r.entries > 0).map(r => [`${r.section}|${r.driver_id}`, r.picks / r.entries]));
}
