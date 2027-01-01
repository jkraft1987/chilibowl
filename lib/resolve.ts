import 'server-only';
import { db, fetchAll } from './db';
import { normName } from './lineups';
import { shootoutPoolYears } from './shootout';

type Cand = { id: string; display: string; hometown: string | null; cars: Set<string>; pool: Set<string>; poolCars: Map<string, Set<string>> };
const clean = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Name -> driver, settling same-name drivers by (in order) exact full name incl. Jr, being in this year's pool for
 *  the division or the Quad, hometown, then a car number he has run. Returns null unless exactly one driver fits. */
export async function makeResolver() {
  const [drivers, aliases, known, years] = await Promise.all([
    fetchAll<{ id: string; display_name: string; normalized_name: string; hometown: string | null }>((a, b) => db.from('drivers').select('id,display_name,normalized_name,hometown').range(a, b)),
    fetchAll<{ driver_id: string; normalized_alias: string }>((a, b) => db.from('driver_aliases').select('driver_id,normalized_alias').range(a, b)),
    db.rpc('shootout_known_drivers').then(r => (r.data ?? []) as { driver_id: string; cars: string[] | null }[], () => []),
    shootoutPoolYears(),
  ]);
  const pool = years[0] ? await fetchAll<{ section: string; driver_id: string; car_label: string | null }>((a, b) => db.from('shootout_pool_entries').select('section,driver_id,car_label').eq('year', years[0]).range(a, b)).catch(() => []) : [];
  const cand = new Map<string, Cand>();
  for (const d of drivers) cand.set(d.id, { id: d.id, display: d.display_name, hometown: d.hometown, cars: new Set(), pool: new Set(), poolCars: new Map() });
  for (const k of known) { const c = cand.get(k.driver_id); if (c) for (const car of k.cars ?? []) c.cars.add(clean(car)); }
  for (const p of pool) {
    const c = cand.get(p.driver_id); if (!c) continue;
    c.pool.add(p.section);
    if (p.car_label) c.poolCars.set(p.section, new Set(p.car_label.split(/[\/,&]| or /i).map(clean).filter(Boolean)));
  }
  const idx = new Map<string, Set<string>>();
  const add = (k: string, id: string) => { if (!k) return; const s = idx.get(k) ?? new Set(); s.add(id); idx.set(k, s); };
  for (const d of drivers) add(normName(d.normalized_name), d.id);
  for (const a of aliases) add(normName(a.normalized_alias), a.driver_id);

  return (name: string, hint: { division?: string; car?: string | null; hometown?: string | null } = {}): { id: string | null; ambiguous: boolean; shared?: boolean } => {
    const ids = idx.get(normName(name));
    if (!ids) return { id: null, ambiguous: false };
    if (ids.size === 1) return { id: [...ids][0], ambiguous: false };
    let list = [...ids].map(id => cand.get(id)!).filter(Boolean);
    const tryNarrow = (f: (c: Cand) => boolean) => { const n = list.filter(f); if (n.length === 1) return n[0].id; if (n.length > 1) list = n; return null; };
    const full = clean(name);
    const car = clean(hint.car);
    // the pool's car number for this division settles it; a pool driver whose listed car differs is not this result
    const poolCarOk = (c: Cand) => { const cs = hint.division ? c.poolCars.get(hint.division) ?? c.poolCars.get('quad') : undefined; return !car || !cs || cs.has(car); };
    const hit = tryNarrow(c => clean(c.display) === full)
      ?? (car && hint.division ? tryNarrow(c => !!(c.poolCars.get(hint.division!)?.has(car) || c.poolCars.get('quad')?.has(car))) : null)
      ?? (hint.division ? tryNarrow(c => (c.pool.has(hint.division!) || c.pool.has('quad')) && poolCarOk(c)) : null)
      ?? (hint.hometown ? tryNarrow(c => clean(c.hometown) === clean(hint.hometown)) : null)
      ?? (hint.car ? tryNarrow(c => c.cars.has(clean(hint.car))) : null);
    return { id: hit, ambiguous: !hit, shared: true };
  };
}
