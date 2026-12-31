import 'server-only';
import { db, fetchAll, recentDb as liveDb } from './db';

export type LineupRow = { race_date: string; division_key: string; race_type: string; race_label: string; race_order: number;
  start_pos: number; car: string | null; name_raw: string; driver_id: string | null };

/** Nights that have lineups, newest first. */
export async function lineupDates(): Promise<string[]> {
  const rows = await fetchAll<{ race_date: string }>((a, b) => liveDb.from('shootout_lineups').select('race_date').order('race_date', { ascending: false }).range(a, b));
  return [...new Set(rows.map(r => r.race_date))];
}

export async function lineups(date: string): Promise<LineupRow[]> {
  return fetchAll<LineupRow>((a, b) => liveDb.from('shootout_lineups')
    .select('race_date,division_key,race_type,race_label,race_order,start_pos,car,name_raw,driver_id')
    .eq('race_date', date).order('division_key').order('race_order').order('start_pos').range(a, b));
}

/** "Jerry Coons Jr." -> "jerry coons": same rules as scripts/names.py, so it lines up with drivers.normalized_name. */
export function normName(name: string) {
  let s = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  s = s.replace(/[.'’`]/g, '').replace(/[,-]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.replace(/\b(jr|sr|ii|iii|iv)\b\.?$/, '').trim();
}

/** Every known name (display names and aliases) -> driver ids. */
export async function driverIndex() {
  const [drivers, aliases] = await Promise.all([
    fetchAll<{ id: string; normalized_name: string }>((a, b) => db.from('drivers').select('id,normalized_name').range(a, b)),
    fetchAll<{ driver_id: string; normalized_alias: string }>((a, b) => db.from('driver_aliases').select('driver_id,normalized_alias').range(a, b)),
  ]);
  const idx = new Map<string, Set<string>>();
  const add = (k: string, id: string) => { if (!k) return; const s = idx.get(k) ?? new Set(); s.add(id); idx.set(k, s); };
  for (const d of drivers) add(normName(d.normalized_name), d.id);
  for (const a of aliases) add(normName(a.normalized_alias), a.driver_id);
  return idx;
}

const TYPE_ORDER: Record<string, number> = { heat: 1000, qualifier: 2000, 'lower main': 3000, 'B main': 4000, LCQ: 5000, 'A main': 6000 };

/** Race type from a label like "Heat 4", "Qualifier 2", "C3 Main", "B1", "LCQ", "A Main". */
export function raceType(label: string): string {
  const l = label.toLowerCase().trim();
  if (/qual/.test(l)) return 'qualifier';
  if (/lcq|last chance/.test(l)) return 'LCQ';
  if (/^a(\s|-)?(main|feature)?$|^a main|feature/.test(l)) return 'A main';
  if (/^b\s?\d*(\s|-)?(main)?$|^b\d*\s?main/.test(l)) return 'B main';
  if (/^[c-z]\s?\d*(\s|-)?(main)?$|^[c-z]\d*\s?main/.test(l)) return 'lower main';
  return 'heat';
}

/** Parse a pasted lineup. Accepts "race|pos|car|name" lines (what we transcribe from screenshots), where race is a
 *  number ("7" = Heat 7) or a label ("B3", "Qualifier 2"), or blocks under a header line ("Heat 7", "B3 Main") with
 *  "pos car name", "car name" or "pos. car - name" lines below. */
export function parseLineup(text: string) {
  const out: { race_label: string; race_type: string; race_order: number; start_pos: number; car: string | null; name_raw: string }[] = [];
  const problems: string[] = [];
  const counter = new Map<string, number>();
  const order = new Map<string, number>();
  const labelFor = (raw: string) => {
    const t = raw.trim();
    if (/^\d+$/.test(t)) return `Heat ${t}`;
    const r = t.replace(/^race\s+(\d+)$/i, 'Heat $1');
    return r.replace(/\b\w/g, c => c.toUpperCase());
  };
  const push = (label: string, pos: number | null, car: string | null, name: string) => {
    if (!order.has(label)) {
      const m = label.match(/(\d+)/); const t = raceType(label);
      // lower mains run deepest letter first (E before D before C), then by number
      const letter = t === 'lower main' ? (90 - label.toUpperCase().charCodeAt(0)) * 20 : 0;
      order.set(label, TYPE_ORDER[t] + letter + (m ? Number(m[1]) : 0));
    }
    const p = pos ?? (counter.get(label) ?? 0) + 1; counter.set(label, p);
    out.push({ race_label: label, race_type: raceType(label), race_order: order.get(label)!, start_pos: p, car, name_raw: name.trim() });
  };
  let current: string | null = null;
  for (const line0 of text.split(/\r?\n/)) {
    const line = line0.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split('|').map(x => x.trim());
    if (parts.length === 4 && /^\d+$/.test(parts[1])) { push(labelFor(parts[0]), Number(parts[1]), parts[2] || null, parts[3]); continue; }
    if (/^(race|heat|qualifier|qual|lcq|last chance|[a-z]\d*\s*main|[a-z]\s?main|[b-z]\d+|a feature|feature)\b[\s\d]*$/i.test(line)) { current = labelFor(line); continue; }
    if (!current) { problems.push(`No race header before: ${line}`); continue; }
    const m = line.match(/^(?:(\d+)[.)]?\s+)?(\$?[0-9]{1,3}[A-Za-z$]{0,2}|[A-Za-z][0-9]{1,3})\s*[-–]?\s+(.+)$/);
    if (!m) { problems.push(`Couldn't read: ${line}`); continue; }
    push(current, m[1] ? Number(m[1]) : null, m[2], m[3]);
  }
  return { rows: out, problems };
}
