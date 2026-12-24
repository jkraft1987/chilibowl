import Link from 'next/link';
import type { Metadata } from 'next';
import { Scroller } from '@/components/Scroller';
import { finishText } from '@/components/MainChip';
import { ShootoutChip } from '@/components/ShootoutChip';
import { DIVISIONS, byFurthest, divisionOrder, shootoutBoard, shootoutYears, type ShootoutDriverYear } from '@/lib/shootout';
import { PoolView, poolYearsNav } from './PoolView';
import { ViewTabs } from './ViewTabs';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Tulsa Shootout · Chili Bowl Cheat Sheet' };

/** "4→2" for a heat or qualifier, with DNF/DNS spelled out. */
function Run({ start, fin, status }: { start: number | null; fin: number | null; status: string | null }) {
  if (!status) return <span className="muted">–</span>;
  return <span className="run">{start ?? '–'}<span className="arrow">→</span>{finishText(fin, status)}</span>;
}

export default async function Shootout({ searchParams }: { searchParams: Promise<{ year?: string; div?: string; view?: string; build?: string }> }) {
  const sp = await searchParams;
  if (sp.view !== 'results') {
    const pool = await poolYearsNav();
    if (pool.length) return <PoolView years={pool} q={sp.year} build={sp.build === '1'} />;
  }
  return <ResultsView sp={sp} />;
}

async function ResultsView({ sp }: { sp: { year?: string; div?: string } }) {
  const years = await shootoutYears();
  if (!years.length) {
    return (
      <div className="page">
        <h1 className="title">Tulsa Shootout</h1>
        <ViewTabs on="results" />
        <p className="lede">No Shootout results loaded yet.</p>
      </div>
    );
  }
  const { year: q, div: dq } = sp;
  const year = years.includes(Number(q)) ? Number(q) : years[0];
  const rows = await shootoutBoard(year);
  const present = [...new Set(rows.map(r => r.division_key))].sort((a, b) => divisionOrder(a) - divisionOrder(b));
  const div = dq && present.includes(dq) ? dq : present[0];
  const name = (k: string) => DIVISIONS.find(d => d.key === k)?.name ?? rows.find(r => r.division_key === k)?.division ?? k;
  const list = rows.filter(r => r.division_key === div).sort(byFurthest);
  const youth = list.some(r => r.youth);
  const cb = list.filter(r => r.chili_bowl_driver).length;
  const link = (y: number, k?: string) => `/shootout?view=results&year=${y}${k ? `&div=${k}` : ''}`;
  const groups: { title: string; rows: ShootoutDriverYear[] }[] = [];
  for (const r of list) {
    const t = r.best_main === 'LCQ' ? 'LCQ (missed the A Main)' : r.best_main ? `${r.best_main} Main` : 'No main';
    if (groups.at(-1)?.title !== t) groups.push({ title: t, rows: [] });
    groups.at(-1)!.rows.push(r);
  }

  return (
    <div className="page">
      <nav className="years" aria-label="Shootout year">
        {years.map(y => <Link key={y} href={link(y, div)} className={y === year ? 'on' : undefined} aria-current={y === year ? 'page' : undefined}>{y}</Link>)}
      </nav>
      <h1 className="title">{year} Tulsa Shootout results</h1>
      <ViewTabs on="results" />
      <nav className="views wrap" aria-label="Division">
        {present.map(k => <Link key={k} href={link(year, k)} className={k === div ? 'on' : undefined} aria-current={k === div ? 'page' : undefined}>{name(k)}</Link>)}
      </nav>
      <p className="lede">
        {list.length} drivers in the {name(div)}, {cb} of them with Chili Bowl starts (marked CB). Grouped by the furthest main each reached (the Shootout runs B Mains → LCQ → A Main),
        with his heat and qualifier. {youth ? 'Youth class: shown for reference only, never counted in any rating.' : ''}
      </p>

      <Scroller>
        <table className="sheet so-board">
          <thead><tr>
            <th className="driver">Driver</th><th className="car">#</th><th className="home">Hometown</th>
            <th className="run first">Heat</th><th className="run">Qual</th>
            <th className="blk first">Main</th><th className="num">Fin</th><th className="num">St</th><th className="climb" title="Mains he came up through">Up</th>
          </tr></thead>
          {groups.map(g => (
            <tbody key={g.title}>
              <tr className="grouprow"><th colSpan={9} scope="colgroup">{g.title}</th></tr>
              {g.rows.map(r => (
                <tr key={r.driver_id}>
                  <th scope="row" className="driver"><span className="clip">
                    <Link href={`/driver/${r.driver_id}?tab=shootout`}>{r.display_name}</Link>
                    {r.chili_bowl_driver ? <span className="rookie cb" title="Has Chili Bowl starts">CB</span> : null}</span></th>
                  <td className="car">{r.car_number ?? ''}</td>
                  <td className="home"><span className="clip">{r.hometown ?? ''}</span></td>
                  <td className="run first"><Run start={r.heat_start} fin={r.heat_finish} status={r.heat_status} /></td>
                  <td className="run"><Run start={r.qual_start} fin={r.qual_finish} status={r.qual_status} /></td>
                  <td className="blk first">{r.best_main ? <ShootoutChip tier={r.best_main} /> : ''}</td>
                  <td className={`num${r.main_status && r.main_status !== 'finished' ? ' dnf' : ''}`}>{finishText(r.main_finish, r.main_status)}</td>
                  <td className="num">{r.main_start ?? ''}</td>
                  <td className="climb">{r.transfers_in ? `+${r.transfers_in}` : ''}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </Scroller>
    </div>
  );
}

