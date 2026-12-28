import { redirect } from 'next/navigation';
import Link from 'next/link';
import { Scroller } from '@/components/Scroller';
import {
  board, driverTeamsForYear, driverYears, entriesForYear, metricYears, poolYears, prelimYears, NIGHT_NAME, NIGHT_SHORT,
  type BoardRow, type DriverYear, type MetricYear, type PrelimYear,
} from '@/lib/data';
import { MainChip, finishText } from '@/components/MainChip';
import { shortTeam } from '@/lib/teamName';
import { passingPoints, passingLetter, shareOfPossible, halves } from '@/lib/passing';

export const dynamic = 'force-dynamic';

const VIEWS = { saturday: 'Saturday', prelim: 'Prelim', pool: 'Pool' } as const;
type View = keyof typeof VIEWS;
const PER_YEAR: Record<View, number> = { saturday: 4, prelim: 3, pool: 4 };
const COMING_IN = 3;   // pool view: edge, runs like, history for the selected year

type Section = { key: string; title: string; groups: { label: string; rows: BoardRow[] }[] };

function groupTitle(r: BoardRow) {
  if (r.pool_kind === 'golden') return `Golden group ${r.pool_group.slice(1)}`;
  if (r.pool_kind === 'platinum') return 'Platinum group';
  if (r.pool_kind === 'at_large') return r.pool_group === '8' ? 'At-large group' : `At-large group ${r.pool_group === '8a' ? 1 : 2}`;
  return `Group ${r.pool_group}`;
}

function sections(rows: BoardRow[]): Section[] {
  const out: Section[] = [];
  for (const r of rows) {
    const key = r.section_order === 1 ? `night-${r.pool_night}` : `s${r.section_order}`;
    const title = r.section_order === 0 ? (r.pool_kind === 'platinum' ? 'Platinum' : 'Golden drivers')
      : r.section_order === 1 ? NIGHT_NAME[r.pool_night!] : 'At large';
    let s = out.find(x => x.key === key);
    if (!s) { s = { key, title, groups: [] }; out.push(s); }
    let g = s.groups.find(x => x.label === r.pool_group);
    if (!g) { g = { label: r.pool_group, rows: [] }; s.groups.push(g); }
    g.rows.push(r);
  }
  for (const s of out) s.groups.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  return out;
}

function NightCell({ row, y }: { row: BoardRow; y?: DriverYear }) {
  if (y?.no_show) return <td className="night noshow" title="In the pool but did not race">No-show</td>;
  const raced = y?.raced_night ?? null;
  const expected = row.pool_night ?? row.listed_night;
  if (!raced) return <td className="night">{expected ? NIGHT_SHORT[expected] : ''}</td>;
  const moved = expected && raced !== expected;
  return <td className={`night${moved ? ' moved' : ''}`} title={moved ? `Pool listed ${NIGHT_NAME[expected!]}, raced ${NIGHT_NAME[raced]}` : undefined}>
    {NIGHT_SHORT[raced]}{moved ? '*' : ''}</td>;
}

/* ---------- Saturday view ---------- */

function SaturdayBlock({ y }: { y?: DriverYear }) {
  if (!y) return <><td className="blk first" /><td className="num" /><td className="num" /><td className="gr" /></>;
  const fin = finishText(y.sat_finish, y.sat_status);
  return <>
    <td className="blk first">{y.sat_main ? <MainChip letter={y.sat_main} /> : y.no_show ? <span className="muted">no-show</span> : ''}</td>
    <td className={`num${y.sat_status && y.sat_status !== 'finished' ? ' dnf' : ''}`}>{fin}</td>
    <td className="num">{y.sat_start ?? ''}</td>
    <td className="gr">{y.pool_group ?? ''}</td>
  </>;
}

/* ---------- Prelim view ---------- */

/** '14→6', '3→DNF', 'DNS'. */
function startFinish(start: number | null, fin: number | null, status: string | null) {
  if (!status) return null;
  if (status === 'dns') return <span className="dnf">DNS</span>;
  const f = status === 'finished' ? String(fin ?? '') : status === 'dnf' ? 'DNF' : status.toUpperCase();
  return <>{start != null ? <>{start}<span className="arrow">→</span></> : null}<span className={status === 'finished' ? undefined : 'dnf'}>{f}</span></>;
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** Heat or qualifier: passing points chip (Saturday ladder by share of possible), then start→finish. */
function PassCell({ start, fin, status, field }: { start: number | null; fin: number | null; status: string | null; field: number | null }) {
  if (!status) return <td className="ps" />;
  if (status === 'dns' || start == null) return <td className="ps">{startFinish(start, fin, status)}</td>;
  const scored = fin != null;                                     // DNFs are usually still scored in a position
  const pts = scored ? passingPoints(start, fin!) : null;
  const letter = passingLetter(start, fin, field ?? start, status);
  const title = status === 'finished' && scored
    ? `${halves(pts!)} passing points, ${Math.round(100 * shareOfPossible(start, fin!, field ?? start))}% of what was possible starting ${ordinal(start)}`
    : scored ? `Did not finish (scored ${ordinal(fin!)}, ${halves(pts!)} passing points)` : 'Did not finish';
  return <td className="ps">
    <span className={`chip pp main-${letter}`} title={title}>{scored ? halves(pts!) : 'DNF'}</span>{' '}{startFinish(start, fin, status)}
  </td>;
}

function PrelimBlock({ p, d }: { p?: PrelimYear; d?: DriverYear }) {
  if (!p) return <><td className="pm first">{d?.no_show ? <span className="muted">no-show</span> : ''}</td><td className="ps" /><td className="ps" /></>;
  const climbs = p.transfers_in > 0 ? '*'.repeat(p.transfers_in) : '';
  const fromLetter = p.main_letter && p.transfers_in ? String.fromCharCode(p.main_letter.charCodeAt(0) + p.transfers_in) : null;
  return <>
    <td className="pm first" title={fromLetter ? `Came up from the ${fromLetter} main` : undefined}>
      {p.main_letter ? <><MainChip letter={p.main_letter} prelim /> {startFinish(p.main_start, p.main_finish, p.main_status)}{climbs ? <span className="climb">{climbs}</span> : null}</> : ''}
    </td>
    <PassCell start={p.qual_start} fin={p.qual_finish} status={p.qual_status} field={p.qual_field} />
    <PassCell start={p.heat_start} fin={p.heat_finish} status={p.heat_status} field={p.heat_field} />
  </>;
}

/* ---------- Pool view ---------- */

const signed = (v: number, digits = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`;

function PoolBlock({ m }: { m?: MetricYear }) {
  if (!m || m.pool_points == null) return <><td className="pr first" /><td className="pv" /><td className="pl" /><td className="pp" /></>;
  const v = m.vs_avg ?? 0;
  return <>
    <td className="pr first" title={`${m.pool_points} pool points`}>{m.group_rank}<span className="of">/{m.group_size}</span></td>
    <td className={`pv ${v > 0 ? 'good' : v < 0 ? 'bad' : ''}`}
      title={m.vs_leader ? `${signed(m.vs_leader)} from the group leader` : 'Group leader'}>{signed(v)}</td>
    <td className="pl">{m.ran_like != null ? m.ran_like.toFixed(1) : ''}</td>
    <td className="pp">{m.pick_pct != null ? `${Math.round(m.pick_pct)}%` : ''}</td>
  </>;
}

function ComingIn({ m }: { m?: MetricYear }) {
  if (!m) return <><td className="ce first" /><td className="cl" /><td className="ch" /></>;
  const tag = m.history_tag;
  return <>
    <td className={`ce first ${m.edge_in != null ? (m.edge_in > 0.1 ? 'good' : m.edge_in < -0.1 ? 'bad' : '') : ''}`}>
      {m.edge_in != null ? signed(m.edge_in, 1) : ''}</td>
    <td className="cl">{m.runs_like_in != null ? m.runs_like_in.toFixed(1) : ''}</td>
    <td className="ch" title={m.history_in ? `${Math.round(m.history_in)} weighted head-to-heads over the last 3 years` : undefined}>
      {tag ? <span className={`tag tag-${tag}`}>{tag}</span> : <span className="muted">{Math.round(m.history_in ?? 0)}</span>}</td>
  </>;
}

/* ---------- page ---------- */

const LEDE: Record<View, string> = {
  saturday: 'Each year shows the Saturday main a driver reached, his finish and start, and that year’s pool group.',
  prelim: 'Each year shows his prelim night: the best main he ran (start→finish), his qualifier and his heat. '
    + '* means he came up from the main below, ** from two mains below, and so on. '
    + 'Heat and qualifier chips show passing points, coloured by how much of what was possible from his starting spot he got: '
    + 'dark green for a win, down to rose for finishing last and red for a DNF.',
  pool: 'Coming in: his rating going into this year. Edge is his group minus the level he’s run at over the last 3 years '
    + '(positive = better than his group); Runs like is that level; the last column flags rookies, returning drivers and thin histories. '
    + 'Each past year: finish in his pool group, pool points vs the group average (hover for the gap to the leader), '
    + 'the level he ran at that year, and how much of the pool picked him.',
};

export default async function Home({ searchParams }: { searchParams: Promise<{ year?: string; view?: string }> }) {
  // Off-season switch: with HIDE_CHILI_BOWL_BOARD=1 in Vercel, the Chili Bowl pool board is hidden and the home page is the
  // Shootout. Driver pages (and their Chili Bowl history) stay up. Remove the setting and redeploy to bring the board back.
  if (process.env.HIDE_CHILI_BOWL_BOARD === '1') redirect('/shootout');
  const years = await poolYears();
  const { year: q, view: v } = await searchParams;
  const year = years.includes(Number(q)) ? Number(q) : years[0];
  const view: View = v && v in VIEWS ? (v as View) : 'saturday';
  const rows = await board(year);
  const history = years.filter(y => y <= year).slice(0, 9);          // this year, then up to 8 back
  const from = Math.min(...history);
  const [dy, teams, ops] = await Promise.all([driverYears(from, year), entriesForYear(year), driverTeamsForYear(year)]);
  const pre = view === 'prelim' ? await prelimYears(from, year) : null;
  const met = view === 'pool' ? await metricYears(from, year) : null;
  const secs = sections(rows);
  const thisYearRaced = rows.some(r => dy.get(r.driver_id)?.get(year)?.sat_main);
  const link = (y: number, w: View) => `/?year=${y}${w === 'saturday' ? '' : `&view=${w}`}`;
  const lead = view === 'pool' ? COMING_IN : 0;
  const cols = 4 + lead + history.length * PER_YEAR[view];

  return (
    <div className="page">
      <nav className="years" aria-label="Pool year">
        {years.map(y => <Link key={y} href={link(y, view)} className={y === year ? 'on' : undefined} aria-current={y === year ? 'page' : undefined}>{y}</Link>)}
      </nav>
      <h1 className="title">{year} pool groups</h1>
      <nav className="views" aria-label="View">
        {(Object.keys(VIEWS) as View[]).map(w => (
          <Link key={w} href={link(year, w)} className={w === view ? 'on' : undefined} aria-current={w === view ? 'page' : undefined}>{VIEWS[w]}</Link>
        ))}
      </nav>
      <p className="lede">{rows.length} drivers. {LEDE[view]}
        {view === 'saturday' && thisYearRaced ? ` ${year} is complete, so its Saturday is shown first.` : ''}</p>
      <nav className="jump" aria-label="Sections">{secs.map(s => <a key={s.key} href={`#${s.key}`}>{s.title}</a>)}</nav>

      {secs.map(s => (
        <section key={s.key} id={s.key} className="sec">
          <h2>{s.title}</h2>
          <Scroller>
            <table className={`sheet board view-${view}`}>
              <thead>
                <tr>
                  <th className="driver" rowSpan={2}>Driver</th><th className="team" rowSpan={2}>Team</th><th className="car" rowSpan={2}>#</th><th className="night" rowSpan={2}>Night</th>
                  {lead ? <th colSpan={lead} className="yr current coming">Coming in</th> : null}
                  {history.map(h => <th key={h} colSpan={PER_YEAR[view]} className={`yr${h === year ? ' current' : ''}`}>{h}</th>)}
                </tr>
                <tr>
                  {lead ? <><th className="ce first sub" title="Group minus the level he's run at">Edge</th><th className="cl sub">Runs like</th><th className="ch sub">History</th></> : null}
                  {history.map(h => <Sub key={h} view={view} />)}
                </tr>
              </thead>
              {s.groups.map(g => (
                <tbody key={g.label}>
                  <tr className="grouprow"><th colSpan={cols} scope="colgroup">{groupTitle(g.rows[0])}</th></tr>
                  {g.rows.map(r => {
                    const d = dy.get(r.driver_id);
                    const owner = teams.get(r.driver_id)?.owner ?? null;
                    const op = ops.get(r.driver_id);
                    return (
                      <tr key={r.driver_id}>
                        <th scope="row" className="driver"><span className="clip">
                          <Link href={`/driver/${r.driver_id}`}>{r.display_name}</Link>{r.rookie && <span className="rookie" title="Rookie">R</span>}</span></th>
                        <td className="team" title={owner ?? undefined}><span className="clip">
                          {op ? <Link href={`/team/${op.operation_id}`}>{shortTeam(owner)}</Link> : shortTeam(owner)}</span></td>
                        <td className="car">{r.car_number}</td>
                        <NightCell row={r} y={d?.get(year)} />
                        {lead ? <ComingIn m={met?.get(r.driver_id)?.get(year)} /> : null}
                        {history.map(h => view === 'prelim' ? <PrelimBlock key={h} p={pre?.get(r.driver_id)?.get(h)} d={d?.get(h)} />
                          : view === 'pool' ? <PoolBlock key={h} m={met?.get(r.driver_id)?.get(h)} />
                          : <SaturdayBlock key={h} y={d?.get(h)} />)}
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
          </Scroller>
        </section>
      ))}
    </div>
  );
}

function Sub({ view }: { view: View }) {
  if (view === 'prelim') return <><th className="pm first sub">Main</th><th className="ps sub">Qual</th><th className="ps sub">Heat</th></>;
  if (view === 'pool') return <><th className="pr first sub" title="Finish in his pool group">Gr fin</th><th className="pv sub" title="Pool points vs group average">vs avg</th>
    <th className="pl sub" title="Level he ran at that year (1 = group 1)">Ran like</th><th className="pp sub" title="Share of the pool that picked him">Picked</th></>;
  return <><th className="blk first sub">Main</th><th className="num sub">Fin</th><th className="num sub">St</th><th className="gr sub">Gr</th></>;
}
