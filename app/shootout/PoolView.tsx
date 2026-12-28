import Link from 'next/link';
import { Scroller } from '@/components/Scroller';
import { finishText } from '@/components/MainChip';
import { ShootoutChip, tierRank } from '@/components/ShootoutChip';
import { POOL_SECTIONS, runsLike, shootoutPool, shootoutPoolYears, shootoutRatings, shootoutRuns, shootoutYears, type PoolPick, type ShootoutRun } from '@/lib/shootout';
import { divisionPoints } from '@/lib/shootoutPoints';
import { followThrough } from '@/lib/shootoutReliability';
import { ViewTabs } from './ViewTabs';
import { SheetProvider } from '@/components/builder/SheetProvider';
import { BuildBar, ElsewhereTags, GroupRow, PickRow } from '@/components/builder/Builder';

const HISTORY = 4;   // years back from the pool year (the pool year itself joins once its results are in)
const SHORT: Record<string, string> = { winged_outlaw: 'WO', nonwing_outlaw: 'NWO', winged_aclass: 'WA', stock_nonwing: 'SNW' };

export const poolYearsNav = shootoutPoolYears;

type Runs = Map<string, Map<number, Map<string, ShootoutRun[]>>>;
const tierOf = (r: ShootoutRun) => (r.race_type === 'lcq' ? 'LCQ' : r.race_type === 'main' ? r.main_letter : null);

/** Furthest main of one division's runs: the tier and the run that reached it. */
function furthest(runs: ShootoutRun[] | undefined) {
  let best: ShootoutRun | null = null;
  for (const r of runs ?? []) {
    const t = tierOf(r);
    if (t && (!best || tierRank(t) < tierRank(tierOf(best)))) best = r;
  }
  return best;
}

function MainCell({ runs, first, compact }: { runs?: ShootoutRun[]; first?: boolean; compact?: boolean }) {
  const b = furthest(runs);
  const cls = `${compact ? 'sq' : 'sm'}${first ? ' first' : ''}`;
  if (!b) return <td className={cls}>{runs?.length ? <span className="muted" title="Ran, but made no main">–</span> : ''}</td>;
  const fin = finishText(b.finish_pos, b.status);
  return <td className={cls} title={`${tierOf(b) === 'LCQ' ? 'LCQ' : `${b.main_letter} Main`}: started ${b.start_pos ?? '–'}, finished ${fin}`}>
    <ShootoutChip tier={tierOf(b)} /> <span className={b.status === 'finished' ? undefined : 'dnf'}>{fin}</span>
  </td>;
}

function YearBlock({ section, divisions, runs, group, loaded }: { section: string; divisions: string[]; runs?: Map<string, ShootoutRun[]>; group?: number; loaded: boolean }) {
  const raced = divisions.some(d => runs?.get(d)?.length);
  const pts = raced ? divisions.reduce((s, d) => s + divisionPoints(runs?.get(d) ?? []), 0) : null;
  const noShow = loaded && group != null && !raced;   // only once that year's results are in
  const quad = section === 'quad';
  return <>
    {quad ? divisions.map((d, i) => <MainCell key={d} runs={runs?.get(d)} first={i === 0} compact />)
      : <>
        <MainCell runs={runs?.get(divisions[0])} first />
        <td className="num">{(() => { const b = furthest(runs?.get(divisions[0])); return b?.start_pos ?? ''; })()}</td>
      </>}
    <td className={`spts${noShow ? ' noshow' : ''}`} title={pts != null ? `${pts} pool points` : noShow ? 'In this pool group but did not race' : undefined}>
      {noShow ? 'No-show' : pts ?? ''}</td>
    <td className="gr">{group ?? ''}</td>
  </>;
}

export async function PoolView({ years, q, build }: { years: number[]; q?: string; build: boolean }) {
  const year = years.includes(Number(q)) ? Number(q) : years[0];
  const results = await shootoutYears();
  const history = [...(results.includes(year) ? [year] : []), ...Array.from({ length: HISTORY }, (_, i) => year - 1 - i)];
  const from = Math.min(...history);
  const picks = await shootoutPool(from, year);
  const now = picks.filter(p => p.year === year);
  const groupOf = new Map<string, number>();   // `${driver}|${section}|${year}` -> group
  for (const p of picks) groupOf.set(`${p.driver_id}|${p.section}|${p.year}`, p.group_no);
  const ids = [...new Set(now.map(p => p.driver_id))];
  const [runs, ratings]: [Runs, Awaited<ReturnType<typeof shootoutRatings>>] = await Promise.all([shootoutRuns(ids, from, year), shootoutRatings(ids)]);
  /** A driver's rating for a pool section: his division rating, or for Quadruple Picks the average of the four. */
  const rateFor = (d: string, divs: string[]) => {
    const rs = divs.map(k => ratings.get(d)?.get(k)).filter(Boolean);
    if (!rs.length) return null;
    return { L: rs.reduce((t, r) => t + r!.rating, 0) / rs.length, ev: rs.reduce((t, r) => t + r!.evidence, 0) };
  };
  const link = (y: number) => `/shootout?year=${y}${build ? '&build=1' : ''}`;
  const here = `/shootout?year=${year}`;
  const loaded = new Set(results);

  const page = (
    <div className="page">
      <nav className="years" aria-label="Pool year">
        {years.map(y => <Link key={y} href={link(y)} className={y === year ? 'on' : undefined} aria-current={y === year ? 'page' : undefined}>{y}</Link>)}
      </nav>
      <h1 className="title">{year} Tulsa Shootout pool groups</h1>
      <ViewTabs on="pool" />
      <p className="lede">
        {now.length} picks. Each year shows the furthest main he reached in that division (A, then LCQ, then B: the Shootout runs
        B Mains → LCQ → A Main) with his finish, his start, his pool points and that year&rsquo;s pool group. Quadruple Picks score in
        all four divisions: WO Winged Outlaw, NWO Non-Wing Outlaw, WA Winged A-Class, SNW Stock Non-Wing.
        Years without results on file are empty; this year&rsquo;s columns appear once its results are in. <strong>Reliable</strong> / <strong>Bailer</strong>: whether he still runs his main after missing the qualifiers (hover for his history; * means a scratch came right after a DNF). <strong>Runs like</strong> is the group he rates like in that section from every Shootout head-to-head (green: stronger than his group, red: weaker; ~ means little history).
      </p>
      {build ? <BuildBar sheetsHref={`/shootout/sheets?year=${year}`} exitHref={here} />
        : <p className="buildcta"><Link href={`${here}&build=1`} className="btn">Build my sheets</Link> <span className="muted">Mark drivers out, short-list and lock your picks (premium).</span></p>}
      <nav className="jump" aria-label="Sections">{POOL_SECTIONS.map(s => <a key={s.key} href={`#${s.key}`}>{s.name}</a>)}</nav>

      {POOL_SECTIONS.map(s => {
        const rows = now.filter(p => p.section === s.key);
        if (!rows.length) return null;
        const groups = [...new Set(rows.map(r => r.group_no))].sort((a, b) => a - b);
        const quad = s.key === 'quad';
        const per = quad ? s.divisions.length + 2 : 4;
        const cols = 3 + (build ? 1 : 0) + history.length * per;
        const rl = runsLike(rows.flatMap(r => { const x = rateFor(r.driver_id, s.divisions); return x && x.ev > 0 ? [{ driver: r.driver_id, group: r.group_no, L: x.L }] : []; }));
        return (
          <section key={s.key} id={s.key} className="sec">
            <h2>{s.name}</h2>
            <Scroller>
              <table className={`sheet board so-pool${quad ? ' quad' : ''}${build ? ' building' : ''}`}>
                <thead>
                  <tr>
                    {build ? <th className="mk" rowSpan={2}><span className="sr">Mark</span></th> : null}
                    <th className="driver" rowSpan={2}>Driver</th><th className="car" rowSpan={2}>#</th>
                    <th className="runs" rowSpan={2} title="The pool group he rates like in this section, from every Shootout head-to-head (lower is stronger)">Runs like</th>
                    {history.map(h => <th key={h} colSpan={per} className={`yr${h === year ? ' current' : ''}`}>{h}</th>)}
                  </tr>
                  <tr>
                    {history.map(h => quad
                      ? <PoolSubQuad key={h} divisions={s.divisions} />
                      : <PoolSub key={h} />)}
                  </tr>
                </thead>
                {groups.map(g => (
                  <tbody key={g}>
                    <GroupRow build={build} section={s.key} group={String(g)} title={`Group ${g}`} cols={cols}
                      names={Object.fromEntries(rows.filter(r => r.group_no === g).map(r => [r.driver_id, r.display_name]))} />
                    {rows.filter(r => r.group_no === g).map((r: PoolPick) => (
                      <PickRow key={r.driver_id} build={build} section={s.key} group={String(g)} driver={r.driver_id} name={r.display_name}>
                        <th scope="row" className="driver"><span className="clip">
                          <Link href={`/driver/${r.driver_id}?tab=shootout`}>{r.display_name}</Link>
                          {r.chili_bowl_driver ? <span className="rookie cb" title="Has Chili Bowl starts">CB</span> : null}
                          {(() => {
                            const ft = followThrough(runs.get(r.driver_id));
                            if (!ft || (!ft.badge && !ft.afterDnf)) return null;
                            return <span className={`ftbadge${ft.badge ? ` ${ft.badge}` : ''}`} title={ft.detail}>
                              {ft.badge === 'reliable' ? 'Reliable' : ft.badge === 'bailer' ? 'Bailer' : ''}{ft.afterDnf ? '*' : ''}</span>;
                          })()}
                          {build ? <ElsewhereTags driver={r.driver_id} /> : null}</span></th>
                        <td className="car"><span className="clip">{r.car_label ?? ''}</span></td>
                        {(() => {
                          const x = rateFor(r.driver_id, s.divisions); const g = rl.get(r.driver_id);
                          if (g == null || !x) return <td className="runs muted" title="No Shootout history in this section">–</td>;
                          const edge = r.group_no - g, thin = x.ev < 1.5;
                          return <td className={`runs${edge >= 0.75 ? ' up' : edge <= -0.75 ? ' down' : ''}${thin ? ' thin' : ''}`}
                            title={`Rates like a group ${g.toFixed(1)} in this section${thin ? ' (little Shootout history here)' : ''}`}>{thin ? '~' : ''}{g.toFixed(1)}</td>;
                        })()}
                        {history.map(h => (
                          <YearBlock key={h} section={s.key} divisions={s.divisions} runs={runs.get(r.driver_id)?.get(h)}
                            group={groupOf.get(`${r.driver_id}|${s.key}|${h}`)} loaded={loaded.has(h)} />
                        ))}
                      </PickRow>
                    ))}
                  </tbody>
                ))}
              </table>
            </Scroller>
          </section>
        );
      })}
    </div>
  );
  return build ? <SheetProvider pool="shootout" year={year}>{page}</SheetProvider> : page;
}

function PoolSub() {
  return <><th className="sm first sub">Main</th><th className="num sub">St</th><th className="spts sub" title="Pool points">Pts</th>
    <th className="gr sub" title="That year's pool group">Gr</th></>;
}
function PoolSubQuad({ divisions }: { divisions: string[] }) {
  return <>{divisions.map((d, i) => <th key={d} className={`sq${i === 0 ? ' first' : ''} sub`}>{SHORT[d]}</th>)}
    <th className="spts sub" title="Pool points across all four divisions">Pts</th><th className="gr sub" title="That year's pool group">Gr</th></>;
}
