'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useSheets, type Sheet } from '@/components/builder/SheetProvider';
import { SheetTag } from '@/components/builder/Builder';
import { runPoints } from '@/lib/shootoutPoints';
import { passingPoints } from '@/lib/passing';
import type { ShootoutRun } from '@/lib/shootout';
import type { Projection } from '@/lib/projection';
import type { Cutlines } from '@/lib/liveProjection';

export type LivePick = { section: string; group: number; driver: string; name: string; car: string | null };
export type LiveRun = { driver: string; division: string; label: string; type: ShootoutRun['race_type']; letter: string | null; order: number;
  start: number | null; finish: number; field: number; status: string };
type Section = { key: string; name: string; divisions: string[] };

const DIV_SHORT: Record<string, string> = { winged_outlaw: 'WO', nonwing_outlaw: 'NWO', winged_aclass: 'WA', stock_nonwing: 'SNW' };
const DIV_NAME: Record<string, string> = { winged_outlaw: 'Winged Outlaw', nonwing_outlaw: 'Non-Wing Outlaw', winged_aclass: 'Winged A-Class', stock_nonwing: 'Stock Non-Wing' };
const pts = (r: LiveRun) => runPoints({ race_type: r.type, main_letter: r.letter, status: r.status, finish_pos: r.finish, field_size: r.field } as ShootoutRun);
const pass = (r: LiveRun) => (r.type === 'heat' || r.type === 'qualifier') && r.start != null && (r.status === 'finished' || r.status === 'dnf') && r.finish ? passingPoints(r.start, r.finish) : null;   // a DNF is scored where he was classified
const fin = (r: LiveRun) => r.status === 'finished' ? String(r.finish) : r.status === 'dnf' && r.finish ? `${r.finish} DNF` : r.status.toUpperCase();
const half = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
/** Colour a points total against a cutline: green clear by more than 2, yellow within 2 (bubble), red short by more than 2.
 *  Once the line is final, only an exact tie is yellow. belowClass lets the A Main lock line leave the rest uncoloured. */
function vsCut(points: number, cut: number | undefined, final: boolean, what: string, belowClass = 'out'): { className?: string; title?: string } {
  if (cut == null) return {};
  const d = points - cut, line = `${what} line ${final ? '' : 'projected at '}${half(cut)}`;
  if (final) return d > 0 ? { className: 'tint safe', title: `In: ${line}` } : d === 0 ? { className: 'tint bubble', title: `Tied on the ${line} (tiebreak)` } : { className: belowClass ? `tint ${belowClass}` : undefined, title: `Out: ${line}` };
  if (d > 2) return { className: 'tint safe', title: `Clear of the ${line}` };
  if (d >= -2) return { className: 'tint bubble', title: `Bubble: ${line}` };
  return { className: belowClass ? `tint ${belowClass}` : undefined, title: `Short of the ${line}` };
}
const short = (label: string) => label.replace(/^Heat /, 'H').replace(/^Qualifier /, 'Q').replace(/ Main$/, '');

function useAutoRefresh(ms: number) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, ms);
    return () => clearInterval(t);
  }, [router, ms]);
}

export function LiveView({ picks, runs, sections, projections, cuts, shares }: { picks: LivePick[]; runs: LiveRun[]; sections: Section[]; projections: Record<string, Projection>; cuts: Cutlines; shares: Record<string, number> }) {
  useAutoRefresh(60_000);
  const s = useSheets();
  const [picked, setView] = useState<'team' | 'pool' | null>(null);
  const view = picked ?? 'pool';   // everyone lands on the pool board
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [divFilter, setDivFilter] = useState<string>('all');
  const sheets = useMemo(() => s?.sheets ?? [], [s?.sheets]);
  const sheet = sheets.find(x => x.id === sheetId) ?? sheets[0] ?? null;

  const runsOf = useMemo(() => {
    const m = new Map<string, LiveRun[]>();
    for (const r of runs) { const k = `${r.driver}|${r.division}`; m.set(k, [...(m.get(k) ?? []), r]); }
    for (const v of m.values()) v.sort((a, b) => a.order - b.order);
    return m;
  }, [runs]);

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
    // one block per pick and division: WO, NWO… and the Quad split into Q-WO, Q-NWO…
    type Block = { key: string; label: string; division: string; g: number; p: LivePick | null; rs: LiveRun[] };
    const blocks: Block[] = [];
    for (const sec of sections) {
      const groups = [...new Set(picks.filter(p => p.section === sec.key).map(p => p.group))].sort((a, b) => a - b);
      for (const g of groups) {
        const d = locks.byGroup.get(`${sec.key}|${g}`)?.get(sheet.id) ?? null;
        const p = d ? picks.find(x => x.section === sec.key && x.driver === d) ?? null : null;
        if (sec.key !== 'quad') { const div = sec.divisions[0]; blocks.push({ key: `${sec.key}|${g}`, label: DIV_SHORT[div], division: div, g, p, rs: d ? runsOf.get(`${d}|${div}`) ?? [] : [] }); continue; }
        const raced = d ? sec.divisions.filter(div => (runsOf.get(`${d}|${div}`) ?? []).length) : [];
        if (!raced.length) { blocks.push({ key: `quad|${g}`, label: 'Q', division: 'quad', g, p, rs: [] }); continue; }
        for (const div of raced) blocks.push({ key: `quad|${g}|${div}`, label: `Q-${DIV_SHORT[div]}`, division: div, g, p, rs: runsOf.get(`${d}|${div}`)! });
      }
    }
    const shown = blocks.filter(b => divFilter === 'all' || b.division === divFilter);
    const total = shown.reduce((t, b) => t + b.rs.reduce((u, r) => u + pts(r), 0), 0);
    return (
      <>
        <p className="livetotal"><SheetTag s={sheet} /> <b>{sheet.name}</b>: <span className="big">{total}</span> pool points so far{divFilter !== 'all' ? ` in ${DIV_NAME[divFilter]}` : ''}</p>
        <div className="scroller"><table className="sheet compact livetable">
          <thead><tr><th>Div</th><th>Gr</th><th>Driver</th><th>Race</th><th className="num">St</th><th className="num">Fin</th>
            <th className="num" title="Passing points (heats and qualifiers)">Pass</th><th className="num">Pool</th><th className="num" title="Projected final pool points (from the posted lineups and results)">Proj</th></tr></thead>
          <tbody>
            {shown.map(({ key, label, g, p, rs }) => {
              const sum = rs.reduce((t, r) => t + pts(r), 0);
              const head = <><td className="div">{label}</td><td className="gr">{g}</td><td>{p ? <Link href={`/driver/${p.driver}?tab=shootout`}>{p.name}</Link> : <span className="muted">no lock</span>}</td></>;
              if (!rs.length) return <tr key={key}>{head}<td className="muted" colSpan={4}>{p ? 'no results yet' : ''}</td><td className="num">{p ? 0 : ''}</td></tr>;
              return <Fragment key={key}>{rs.map((r, i) => {
                const pp = pass(r);
                return <tr key={i} className={i ? 'cont' : undefined}>{i === 0 ? head : <><td /><td /><td /></>}
                  <td>{short(r.label)}</td><td className="num">{r.start ?? '–'}</td><td className="num">{fin(r)}</td>
                  <td className="num">{pp == null ? '' : half(pp)}</td>
                  <td className="num">{i === rs.length - 1 ? <b>{sum}</b> : <span className="muted">{pts(r) || ''}</span>}</td></tr>;
              })}</Fragment>;
            })}
          </tbody>
        </table></div>
      </>
    );
  };

  /** One group card. divs = the divisions whose races count (one division, or all four for Quad totals). */
  const groupCard = (title: string, section: string, g: number, divs: string[], detailed: boolean) => {
    const rows = picks.filter(p => p.section === section && p.group === g).map(p => {
      const rs = divs.flatMap(d => runsOf.get(`${p.driver}|${d}`) ?? []);
      const by = (t: string) => rs.filter(r => r.type === t).reduce((u, r) => u + (pass(r) ?? 0), 0);
      const pr = divs.map(d => projections[`${d}|${p.driver}`]).filter(Boolean);
      return { p, rs, heat: by('heat'), qual: by('qualifier'), sum: rs.reduce((t, r) => t + pts(r), 0), tags: locks.byDriver.get(`${section}|${p.driver}`) ?? [],
        pr: detailed ? pr[0] ?? null : null };
    }).sort((a, b) => b.sum - a.sum || (b.heat + b.qual) - (a.heat + a.qual) || a.p.name.localeCompare(b.p.name));
    const multi = divs.length > 1;
    return (
      <div key={`${section}${g}`} className={`racecard${section === 'quad' ? ' quadcard' : ''}`}>
        <h3>{title}</h3>
        <table className="pooltable">
          <thead><tr><th>Driver</th>{hasShares ? <th className="num" title="Share of pool entries that picked him in this group">Pick%</th> : null}{detailed ? <><th className="num" title="Heat passing points">Heat</th><th className="num" title="Qualifier passing points">Qual</th>
            <th className="num" title="Heat + qualifier passing points (what sets the qualifiers and the A Main locks)">Total</th></> : null}<th className="num">Pool</th></tr></thead>
          <tbody>
            {rows.map(({ p, rs, heat, qual, sum, tags }) => {
              const cols = 2 + (hasShares ? 1 : 0) + (detailed ? 3 : 0);
              const cls = tags.length ? 'mine' : '';
              return (
                <Fragment key={p.driver}>
                  <tr className={`main ${cls}`}>
                    <td className="who" title={p.name}><span className="nm"><Link href={`/driver/${p.driver}?tab=shootout`}>{p.name}</Link></span>
                      {tags.length ? <span className="tags">{tags.map(sh => <SheetTag key={sh.id} s={sh} />)}</span> : null}</td>
                    {hasShares ? <td className="num pickpct">{shares[`${section}|${p.driver}`] != null ? `${Math.round(shares[`${section}|${p.driver}`] * 100)}%` : ''}</td> : null}
                    {detailed ? (() => {
                      const hasHeat = rs.some(r => r.type === 'heat'), hasQual = rs.some(r => r.type === 'qualifier');
                      const cut = cuts[divs[0]];
                      const ht = hasHeat && cut ? vsCut(heat, cut.heat, cut.heatsDone, 'Qualifier') : {};
                      const tt = hasQual && cut && qualStarted.has(divs[0]) ? vsCut(heat + qual, cut.lock, cut.qualsDone, 'A Main lock', '') : {};
                      const cell = (v: string, t: { className?: string; title?: string }) => <td className="num">{v ? <span className={t.className ?? 'plain'} title={t.title}>{v}</span> : ''}</td>;
                      return <>{cell(hasHeat ? half(heat) : '', ht)}{cell(hasQual ? half(qual) : '', {})}{cell(hasHeat || hasQual ? half(heat + qual) : '', tt)}</>;
                    })() : null}
                    <td className="num ptsv">{sum}</td>
                  </tr>
                  <tr className={`runsrow ${cls}`}>
                    <td colSpan={cols}>{rs.length ? rs.map((r, i) => (
                      <span key={i} className="mini" title={`${DIV_NAME[r.division]} ${r.label}: started ${r.start ?? '?'}, finished ${fin(r)}${pass(r) != null ? `, ${half(pass(r)!)} passing points` : ''}, ${pts(r)} pool points`}>
                        {multi ? `${DIV_SHORT[r.division]} ` : ''}{short(r.label)} {r.start ?? '–'}→{fin(r)}</span>)) : <span className="mini none">no results yet</span>}</td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };
  const hasShares = Object.keys(shares).length > 0;
  const qualStarted = new Set(runs.filter(r => r.type === 'qualifier').map(r => r.division));
  const groupsOf = (section: string) => [...new Set(picks.filter(p => p.section === section).map(p => p.group))].sort((a, b) => a - b);
  const quadSec = sections.find(x => x.key === 'quad');

  /** By division: its own groups, then the Quad groups (Q1-Q6) counting only that division's races. Quad totals at the end. */
  const poolBoard = () => <>
    {['winged_outlaw', 'nonwing_outlaw', 'winged_aclass', 'stock_nonwing'].filter(d => divFilter === 'all' || divFilter === d).map(div => {
      const own = sections.find(x => x.key === div);
      if (!own && !quadSec) return null;
      return (
        <section key={div} className="livesection">
          <h2>{DIV_NAME[div]}</h2>
          {cuts[div] ? <p className="cutline">Qualifier line (top 128): <b>{half(cuts[div].heat)}</b>{cuts[div].heatsDone ? ' (final)' : ` projected · bubble ${half(cuts[div].heat - 2)}–${half(cuts[div].heat + 2)}`}
            {qualStarted.has(div) ? <> · A Main lock line (top 16): <b>{half(cuts[div].lock)}</b>{cuts[div].qualsDone ? ' (final)' : ' projected'}</> : null}</p> : null}
          <div className="racegrid">
            {own ? groupsOf(div).map(g => groupCard(`Group ${g}`, div, g, [div], true)) : null}
            {quadSec ? groupsOf('quad').map(g => groupCard(`Q${g} · ${DIV_SHORT[div]}`, 'quad', g, [div], true)) : null}
          </div>
        </section>
      );
    })}
    {quadSec && divFilter === 'all' ? (
      <section className="livesection">
        <h2>Quad totals</h2>
        <div className="racegrid">{groupsOf('quad').map(g => groupCard(`Q${g}`, 'quad', g, quadSec.divisions, false))}</div>
      </section>
    ) : null}
  </>;

  return (
    <div className="live">
      <div className="trackerbar">
        <nav className="views" aria-label="Live view">
          <button type="button" className={view === 'pool' ? 'on' : undefined} aria-pressed={view === 'pool'} onClick={() => setView('pool')}>Pool</button>
          <button type="button" className={view === 'team' ? 'on' : undefined} aria-pressed={view === 'team'} onClick={() => setView('team')}>My picks</button>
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
      {(view === 'pool' || (s?.user && sheet)) ? (
        <nav className="views divfilter" aria-label="Division filter">
          {['all', 'winged_outlaw', 'nonwing_outlaw', 'winged_aclass', 'stock_nonwing'].map(k => (
            <button key={k} type="button" className={divFilter === k ? 'on' : undefined} aria-pressed={divFilter === k} onClick={() => setDivFilter(k)}
              title={k === 'all' ? 'All divisions' : DIV_NAME[k]}>{k === 'all' ? 'All' : DIV_SHORT[k]}</button>
          ))}
        </nav>
      ) : null}
      {view === 'team' ? teamView() : poolBoard()}
    </div>
  );
}
