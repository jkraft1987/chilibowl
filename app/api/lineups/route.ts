import { liveDb } from '@/lib/db';
import { parseLineup } from '@/lib/lineups';
import { makeResolver } from '@/lib/resolve';

const DIVS = ['winged_outlaw', 'nonwing_outlaw', 'winged_aclass', 'stock_nonwing'];

/** Admin only: the caller's own login token must belong to an account in chilibowl.admins. */
async function admin(req: Request) {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return false;
  const { data } = await liveDb.auth.getUser(token);
  if (!data.user) return false;
  const { data: row } = await liveDb.from('admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
  return !!row;
}

/** Paste lineups: { date: 'YYYY-MM-DD', division: 'winged_outlaw', text }. Races in the paste replace those races. */
export async function POST(req: Request) {
  if (!(await admin(req))) return Response.json({ error: 'Admins only.' }, { status: 403 });
  const body = await req.json().catch(() => null) as { date?: string; division?: string; text?: string; clear?: boolean } | null;
  const date = body?.date ?? '', division = body?.division ?? '', text = (body?.text ?? '').slice(0, 200_000);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !DIVS.includes(division)) return Response.json({ error: 'Pick a date and a division.' }, { status: 400 });
  if (body?.clear) {
    const { error } = await liveDb.from('shootout_lineups').delete().eq('race_date', date).eq('division_key', division);
    return Response.json(error ? { error: error.message } : { ok: true, cleared: true });
  }
  const { rows, problems } = parseLineup(text);
  if (!rows.length) return Response.json({ error: 'No lineup lines found.', problems }, { status: 400 });
  const resolve = await makeResolver();
  const unmatched: string[] = [], ambiguous: string[] = [];
  const recs = rows.map(r => {
    const m = resolve(r.name_raw, { division, car: r.car });
    if (!m.id && !m.ambiguous) unmatched.push(r.name_raw); else if (m.ambiguous) ambiguous.push(r.name_raw);
    return { ...r, race_date: date, division_key: division, driver_id: m.id };
  });
  const labels = [...new Set(recs.map(r => r.race_label))];
  const del = await liveDb.from('shootout_lineups').delete().eq('race_date', date).eq('division_key', division).in('race_label', labels);
  if (del.error) return Response.json({ error: del.error.message }, { status: 500 });
  const ins = await liveDb.from('shootout_lineups').insert(recs);
  if (ins.error) return Response.json({ error: ins.error.message }, { status: 500 });
  return Response.json({ ok: true, races: labels.length, drivers: recs.length, unmatched, ambiguous, problems });
}
