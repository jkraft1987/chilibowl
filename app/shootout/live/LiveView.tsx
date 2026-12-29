'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useSheets, type Sheet } from '@/components/builder/SheetProvider';
import { SheetTag } from '@/components/builder/Builder';
import { runPoints } from '@/lib/shootoutPoints';
import { passingPoints } from '@/lib/passing';
import type { ShootoutRun } from '@/lib/shootout';

export type LivePick = { section: string; group: number; driver: string; name: string; car: string | null };
export type LiveRun = { driver: string; division: string; label: string; type: ShootoutRun['race_type']; letter: string | null; order: number;
  start: number | null; finish: number; field: number; status: string };
type Section = { key: string; name: string; divisions: string[] };

const DIV_SHORT: Record<string, string> = { winged_outlaw: 'WO', nonwing_outlaw: 'NWO', winged_aclass: 'WA', stock_nonwing: 'SNW' };
const DIV_NAME: Record<string, string> = { winged_outlaw: 'Winged Outlaw', nonwing_outlaw: 'Non-Wing Outlaw', winged_aclass: 'Winged A-Class', stock_nonwing: 'Stock Non-Wing' };
const pts = (r: LiveRun) => runPoints({ race_type: r.type, main_letter: r.letter, status: r.status, finish_pos: r.finish, field_size: r.field } as ShootoutRun);
const pass = (r: LiveRun) => (r.type === 'heat' || r.type === 'qualifier') && r.start != null && r.status === 'finished' ? passingPoints(r.start, r.finish) : null;
const fin = (r: LiveRun) => r.status === 'finished' ? String(r.finish) : r.status.toUpperCase();
const half = (n: number) => Number.isInteger(n) ? String(n) : `${Math.floor(n)}½`;
const short = (label: string) => label.replace(/^Heat /, 'H').replace(/^Qualifier /, 'Q').replace(/ Main$/, '');

function useAutoRefresh(ms: number) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, ms);
    return () => clearInterval(t);
  }, [router, ms]);
}

export function LiveView({ picks, runs, sections }: { picks: LivePick[]; runs: LiveRun[]; sections: Section[] }) {
  useAutoRefresh(60_000);
  const s = useSheets();
  const [picked, setView] = useState<'team' | 'pool' | null>(null);
  const view = picked ?? (s?.ready && !s.user ? 'pool' : 'team');   // signed-out visitors land on the pool board
  const [sheetId, setSheetId] = useState<string | null>(null);
  const sheets = useMemo(() => s?.sheets ?? [], [s?.sheets]);
  const sheet = sheets.find(x => x.id === sheetId) ?? sheets[0] ?? null;

  const runsOf = useMemo(() => {
    const m = new Map<string, LiveRun[]>();
    for (const r of runs) { const k = `${r.driver}|${r.division}`; m.set(k, [...(m.get(k) ?? []), r]); }
    for (const v of m.values()) v.sort((a, b) => a.order - b.order);
    return m;
  }, [runs]);
  const runsFor = (driver: string, section: Section) => section.divisions.flatMap(d => runsOf.get(`${driver}|${d}`) ?? []);

  // section|driver -> sheets locking him;  section|group -> sheet id -> locked driver
  const locks = useMemo(() => {
    const byId = new Map(sheets.map(x => [x.id, x] as const));
    const byDriver = new Map<string, Sheet[]>(), byGroup = new Map<string, Map<string, string>>();
    for (const k of s?.allMarks ?? []) {
      if (k.mark !== 'lock') continue;
      const sh = byId.get(k.sheet_id); if (!sh) continue;
      const dk = `${k.section}|${k.driver_id}`; byDriver.set(dk, [...(byDriver.get(dk) ?? []), sh]);
      const gk = `${k.section}|${k.group_key}`; const g = byGroup.get(gk) ?? new Map<string, string>(); g.set(sh.id, k.driver_id); byGroup.set(gk, g);
    }
    return { byDriver, byGroup };
  }, [sheets, s?.allMarks]);

  const teamView = () => {
    if (!s?.ready) return <p className="muted">Loading…</p>;
    if (!s.user) return <p className="muted"><Link href="/login?next=/shootout/live">Sign in</Link> to see your sheets. The <b>Pool</b> view works without an account.</p>;
    if (!sheet) return <p className="muted">No sheets yet. Make one with <Link href="/shootout?build=1">Build my sheets</Link>, or ask a friend to share theirs.</p>;
    let total = 0;
    const blocks = sections.map(sec => {
      const groups = [...new Set(picks.filter(p => p.section === sec.key).map(p => p.group))].sort((a, b) => a - b);
      return { sec, rows: groups.map(g => {
        const d = locks.byGroup.get(`${sec.key}|${g}`)?.get(sheet.id) ?? null;
        const p = d ? picks.find(x => x.section === sec.key && x.driver === d) ?? null : null;
        const rs = d ? runsFor(d, sec) : [];
        const sum = rs.reduce((t, r) => t + pts(r), 0); total += sum;
        return { g, p, rs, sum };
      }) };
    });
    return (
      <>
        <p className="livetotal"><SheetTag s={sheet} /> <b>{sheet.name}</b>: <span className="big">{total}</span> pool points so far</p>
        <div className="scroller"><table className="sheet compact livetable">
          <thead><tr><th>Division</th><th>Gr</th><th>Driver</th><th>Race</th><th className="num">Start</th><th className="num">Finish</th>
            <th className="num" title="Passing points (heats and qualifiers)">Passing</th><th className="num">Pool pts</th></tr></thead>
          <tbody>
            {blocks.map(({ sec, rows }) => rows.map(({ g, p, rs, sum }) => {
              const head = <><td>{sec.name}</td><td className="gr">{g}</td><td>{p ? <Link href={`/driver/${p.driver}?tab=shootout`}>{p.name}</Link> : <span className="muted">no lock</span>}</td></>;
              if (!rs.length) return <tr key={`${sec.key}${g}`}>{head}<td className="muted" colSpan={4}>{p ? 'no results yet' : ''}</td><td className="num">{p ? 0 : ''}</td></tr>;
              return <Fragment key={`${sec.key}${g}`}>{rs.map((r, i) => {
                const pp = pass(r);
                return <tr key={i} className={i ? 'cont' : undefined}>{i === 0 ? head : <><td /><td /><td /></>}
                  <td>{sec.key === 'quad' ? `${DIV_SHORT[r.division]} ` : ''}{r.label}</td><td className="num">{r.start ?? '–'}</td><td className="num">{fin(r)}</td>
                  <td className="num">{pp == null ? '' : half(pp)}</td>
                  <td className="num">{i === rs.length - 1 ? <b>{sum}</b> : <span className="muted">{pts(r) || ''}</span>}</td></tr>;
              })}</Fragment>;
            }))}
          </tbody>
        </table></div>
      </>
    );
  };

  const poolBoard = () => sections.map(sec => {
    const groups = [...new Set(picks.filter(p => p.section === sec.key).map(p => p.group))].sort((a, b) => a - b);
    return (
      <section key={sec.key} className="livesection">
        <h2>{sec.name}</h2>
        <div className="racegrid">
          {groups.map(g => {
            const rows = picks.filter(p => p.section === sec.key && p.group === g).map(p => {
              const rs = runsFor(p.driver, sec);
              return { p, rs, sum: rs.reduce((t, r) => t + pts(r), 0), passTot: rs.reduce((t, r) => t + (pass(r) ?? 0), 0),
                tags: locks.byDriver.get(`${sec.key}|${p.driver}`) ?? [] };
            }).sort((a, b) => b.sum - a.sum || b.passTot - a.passTot || a.p.name.localeCompare(b.p.name));
            return (
              <div key={g} className="racecard">
                <h3>Group {g}</h3>
                <ol>
                  {rows.map(({ p, rs, sum, tags }) => (
                    <li key={p.driver} className={`poolrow${tags.length ? ' mine' : ''}`}>
                      <span className="who"><Link href={`/driver/${p.driver}?tab=shootout`}>{p.name}</Link>
                        <span className="runs">{rs.map((r, i) => (
                          <span key={i} className="mini" title={`${DIV_NAME[r.division]} ${r.label}: started ${r.start ?? '?'}, finished ${fin(r)}${pass(r) != null ? `, ${half(pass(r)!)} passing points` : ''}, ${pts(r)} pool points`}>
                            {sec.key === 'quad' ? `${DIV_SHORT[r.division]} ` : ''}{short(r.label)} {r.start ?? '–'}→{fin(r)}</span>))}</span></span>
                      <span className="tags">{tags.map(sh => <SheetTag key={sh.id} s={sh} />)}</span>
                      <span className="ptsv">{sum}</span>
                    </li>
                  ))}
                </ol>
              </div>
            );
          })}
        </div>
      </section>
    );
  });

  return (
    <div className="live">
      <div className="trackerbar">
        <nav className="views" aria-label="Live view">
          <button type="button" className={view === 'team' ? 'on' : undefined} aria-pressed={view === 'team'} onClick={() => setView('team')}>My picks</button>
          <button type="button" className={view === 'pool' ? 'on' : undefined} aria-pressed={view === 'pool'} onClick={() => setView('pool')}>Pool</button>
        </nav>
        {view === 'team' && sheets.length ? (
          <div className="sheetswitch" role="tablist" aria-label="Sheet">
            {sheets.map(sh => (
              <button key={sh.id} type="button" role="tab" aria-selected={sh.id === sheet?.id} className={sh.id === sheet?.id ? 'on' : undefined} onClick={() => setSheetId(sh.id)}>
                <SheetTag s={sh} /> {sh.name}{!sh.owned ? <span className="sharedmark">shared</span> : null}</button>
            ))}
          </div>
        ) : null}
      </div>
      {view === 'team' ? teamView() : poolBoard()}
    </div>
  );
}
