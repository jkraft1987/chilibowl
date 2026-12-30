import { liveDb } from '@/lib/db';
import { makeResolver } from '@/lib/resolve';
import { parseResults } from '@/lib/liveResults';
import { shootoutPoolYears } from '@/lib/shootout';

async function admin(req: Request) {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return false;
  const { data } = await liveDb.auth.getUser(token);
  if (!data.user) return false;
  const { data: row } = await liveDb.from('admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
  return !!row;
}

/** Paste unofficial results: { date, text } (or { clear: 'race label', division } to remove one race). Races replace themselves. */
export async function POST(req: Request) {
  if (!(await admin(req))) return Response.json({ error: 'Admins only.' }, { status: 403 });
  const body = await req.json().catch(() => null) as { date?: string; text?: string; clear?: string; division?: string } | null;
  const year = (await shootoutPoolYears())[0];
  if (!year) return Response.json({ error: 'No Shootout pool loaded.' }, { status: 400 });
  if (body?.clear && body.division) {
    const { error } = await liveDb.from('shootout_live_results').delete().eq('pool_year', year).eq('division_key', body.division).eq('race_label', body.clear);
    return Response.json(error ? { error: error.message } : { ok: true, cleared: body.clear });
  }
  const date = body?.date ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return Response.json({ error: 'Pick the night.' }, { status: 400 });
  const { races, problems } = parseResults((body?.text ?? '').slice(0, 300_000));
  if (!races.length) return Response.json({ error: 'No results found in that paste.', problems }, { status: 400 });
  const resolve = await makeResolver();
  const unmatched: string[] = [], ambiguous: string[] = [], saved: string[] = [];
  for (const r of races) {
    const recs = r.rows.map(x => {
      const m = resolve(x.name_raw, { division: r.division_key, car: x.car, hometown: x.hometown });
      if (!m.id && !m.ambiguous) unmatched.push(x.name_raw); else if (m.ambiguous) ambiguous.push(x.name_raw);
      return { ...x, pool_year: year, race_date: date, division_key: r.division_key, race_label: r.kind.label, race_type: r.kind.race_type,
        main_letter: r.kind.main_letter, race_order: r.kind.order, field_size: r.rows.length, driver_id: m.id };
    });
    const del = await liveDb.from('shootout_live_results').delete().eq('pool_year', year).eq('division_key', r.division_key).eq('race_label', r.kind.label);
    if (del.error) return Response.json({ error: del.error.message }, { status: 500 });
    const ins = await liveDb.from('shootout_live_results').insert(recs);
    if (ins.error) return Response.json({ error: `${r.kind.label}: ${ins.error.message}` }, { status: 500 });
    saved.push(`${r.division_key.replace(/_/g, ' ')} ${r.kind.label}`);
  }
  return Response.json({ ok: true, saved, unmatched, ambiguous, problems });
}
