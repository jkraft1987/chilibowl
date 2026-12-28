'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useSheets, type Sheet } from '@/components/builder/SheetProvider';
import { SheetTag } from '@/components/builder/Builder';

export type TrackerRace = { division: string; divisionName: string; label: string; order: number;
  drivers: { pos: number; car: string | null; name: string; driver: string | null }[] };

/** Re-fetch the lineups every minute while the tab is open, so new races appear during the night. */
function useAutoRefresh(ms: number) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, ms);
    return () => clearInterval(t);
  }, [router, ms]);
}

export function TrackerView({ races }: { races: TrackerRace[] }) {
  useAutoRefresh(60_000);
  const s = useSheets();
  const divisions = [...new Map(races.map(r => [r.division, r.divisionName])).entries()];
  const [div, setDiv] = useState(divisions[0]?.[0] ?? '');
  const [mineOnly, setMineOnly] = useState(false);
  const shown = divisions.some(([k]) => k === div) ? div : divisions[0]?.[0];

  // section|driver -> sheets that lock him there (every sheet you can see, yours and shared)
  const locks = useMemo(() => {
    const byId = new Map((s?.sheets ?? []).map(x => [x.id, x] as const));
    const m = new Map<string, Sheet[]>();
    for (const k of s?.allMarks ?? []) {
      if (k.mark !== 'lock') continue;
      const sh = byId.get(k.sheet_id); if (!sh) continue;
      const key = `${k.section}|${k.driver_id}`; m.set(key, [...(m.get(key) ?? []), sh]);
    }
    return m;
  }, [s?.sheets, s?.allMarks]);
  const tagsFor = (division: string, driver: string | null) => driver
    ? { div: locks.get(`${division}|${driver}`) ?? [], quad: locks.get(`quad|${driver}`) ?? [] } : { div: [], quad: [] };

  const list = races.filter(r => r.division === shown)
    .filter(r => !mineOnly || r.drivers.some(d => { const t = tagsFor(r.division, d.driver); return t.div.length + t.quad.length > 0; }));
  const signedIn = !!s?.user;

  return (
    <div className="tracker">
      <div className="trackerbar">
        {divisions.length > 1 ? (
          <nav className="views" aria-label="Division">
            {divisions.map(([k, n]) => <button key={k} type="button" className={k === shown ? 'on' : undefined} aria-pressed={k === shown} onClick={() => setDiv(k)}>{n}</button>)}
          </nav>
        ) : <h2 className="trackerdiv">{divisions[0]?.[1]}</h2>}
        {signedIn ? <label className="toggle"><input type="checkbox" checked={mineOnly} onChange={e => setMineOnly(e.target.checked)} /> Only races with my drivers</label>
          : s?.ready ? <span className="muted"><Link href="/login?next=/shootout/tracker">Sign in</Link> to see your sheet tags.</span> : null}
      </div>
      {!list.length ? <p className="muted">{mineOnly ? 'None of your locked drivers are in these races.' : 'No races yet.'}</p> : null}
      <div className="racegrid">
        {list.map(r => (
          <section key={r.label} className="racecard" aria-label={`${r.divisionName} ${r.label}`}>
            <h3>{r.label}</h3>
            <ol>
              {r.drivers.map(d => {
                const t = tagsFor(r.division, d.driver), mine = t.div.length + t.quad.length > 0;
                return (
                  <li key={d.pos} className={mine ? 'mine' : undefined}>
                    <span className="pos">{d.pos}</span>
                    <span className="car">{d.car}</span>
                    <span className="who">{d.driver ? <Link href={`/driver/${d.driver}?tab=shootout`}>{d.name}</Link> : d.name}</span>
                    <span className="tags">
                      {t.div.map(sh => <SheetTag key={sh.id} s={sh} />)}
                      {t.quad.map(sh => <span key={`q${sh.id}`} className="qtag" title={`Quad lock on ${sh.name}`}><SheetTag s={sh} />Q</span>)}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}
