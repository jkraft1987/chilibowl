import { Scroller } from '@/components/Scroller';
import { finishText } from '@/components/MainChip';
import { ShootoutChip, tierRank } from '@/components/ShootoutChip';
import { DIVISIONS, type ShootoutRating, type ShootoutRun } from '@/lib/shootout';
import { divisionOrder } from '@/lib/shootout';

const tier = (r: ShootoutRun) => (r.race_type === 'lcq' ? 'LCQ' : r.main_letter);

type Line = {
  year: number; division: string; key: string; youth: boolean; car: string | null;
  heat?: ShootoutRun; qual?: ShootoutRun; main?: ShootoutRun; mains: number; runs: ShootoutRun[];
};

/** One line per year and division: first heat, first qualifier, furthest main (A, then LCQ, then B...), mains he came up through. */
function lines(runs: ShootoutRun[]) {
  const out = new Map<string, Line>();
  for (const r of runs) {
    const k = `${r.year}|${r.division_key}`;
    if (!out.has(k)) out.set(k, { year: r.year, division: r.division, key: r.division_key, youth: r.youth, car: r.car_number, mains: 0, runs: [] });
    const l = out.get(k)!;
    l.runs.push(r);
    if (r.race_type === 'heat' && !l.heat) l.heat = r;
    if (r.race_type === 'qualifier' && !l.qual) l.qual = r;
    if (r.race_type === 'main' || r.race_type === 'lcq') {
      l.mains++;
      if (!l.main || tierRank(tier(r)) < tierRank(tier(l.main))) l.main = r;
    }
  }
  return [...out.values()].sort((a, b) => b.year - a.year || divisionOrder(a.key) - divisionOrder(b.key));
}

function Run({ r }: { r?: ShootoutRun }) {
  if (!r) return <span className="muted">–</span>;
  return <span className="run">{r.start_pos ?? '–'}<span className="arrow">→</span>{finishText(r.finish_pos, r.status)}</span>;
}

export function ShootoutTab({ runs, hometown, ratings = [] }: { runs: ShootoutRun[]; hometown: string | null; ratings?: ShootoutRating[] }) {
  const ls = lines(runs);
  const years = [...new Set(ls.map(l => l.year))];
  const aMains = ls.filter(l => l.main && tier(l.main) === 'A');
  const wins = aMains.filter(l => l.main?.finish_pos === 1 && l.main.status === 'finished');
  const youthOnly = ls.length > 0 && ls.every(l => l.youth);

  return (
    <>
      <p className="lede">
        {hometown ? `${hometown}. ` : ''}
        {runs.length ? `Ran ${years.length} Shootout${years.length === 1 ? '' : 's'} on file, ${ls.length} division${ls.length === 1 ? '' : 's'}` : 'No Shootout results on file'}
        {runs.length ? `, ${aMains.length ? `made ${aMains.length} A Main${aMains.length === 1 ? '' : 's'}` : 'no A Mains yet'}${wins.length ? ` and won ${wins.length}` : ''}.` : '.'}
        {youthOnly ? ' Youth class only so far.' : ''}
      </p>

      {ratings.some(r => r.evidence > 0) ? (
        <section className="sec">
          <h2>Ratings by division</h2>
          <p className="lede">From every Shootout head-to-head (recent years count more). 0 is an average Shootout driver; +1 beats an
            average driver about 73% of the time from the same starting spot. Divisions with little history lean on his overall level.</p>
          <table className="sheet compact">
            <thead><tr><th>Division</th><th className="num">Rating</th><th className="num">Rank</th><th>History there</th></tr></thead>
            <tbody>
              {[...ratings].filter(r => r.evidence > 0).sort((a, b) => b.rating - a.rating).map(r => (
                <tr key={r.division_key}>
                  <td>{DIVISIONS.find(d => d.key === r.division_key)?.name ?? r.division_key}</td>
                  <td className="num">{r.rating >= 0 ? '+' : ''}{r.rating.toFixed(2)}</td>
                  <td className="num">{r.div_rank ? `${r.div_rank} of ${r.div_rated}` : '–'}</td>
                  <td className={r.evidence < 1.5 ? 'muted' : undefined}>{r.evidence < 1.5 ? 'Thin' : r.evidence < 4 ? 'Some' : 'Plenty'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <section className="sec">
        <h2>Year by year</h2>
        <Scroller>
          <table className="sheet compact">
            <thead><tr>
              <th className="yrcol">Year</th><th>Division</th><th className="car">#</th>
              <th className="run first">Heat</th><th className="run">Qual</th>
              <th className="blk first">Main</th><th className="num">Fin</th><th className="num">St</th><th className="climb" title="Mains he came up through">Up</th>
            </tr></thead>
            <tbody>
              {ls.map(l => (
                <tr key={`${l.year}${l.key}`}>
                  <th scope="row" className="yrcol">{l.year}</th>
                  <td>{l.division}{l.youth ? <span className="rookie" title="Youth class: not counted in ratings">Youth</span> : null}</td>
                  <td className="car">{l.car ?? ''}</td>
                  <td className="run first"><Run r={l.heat} /></td>
                  <td className="run"><Run r={l.qual} /></td>
                  <td className="blk first">{l.main ? <ShootoutChip tier={tier(l.main)} /> : ''}</td>
                  <td className={`num${l.main && l.main.status !== 'finished' ? ' dnf' : ''}`}>{l.main ? finishText(l.main.finish_pos, l.main.status) : ''}</td>
                  <td className="num">{l.main?.start_pos ?? ''}</td>
                  <td className="climb">{l.mains > 1 ? `+${l.mains - 1}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroller>
      </section>

      {years.map(y => (
        <section key={y} className="sec">
          <h2>{y} race by race</h2>
          <div className="nights">
            {ls.filter(l => l.year === y).map(l => (
              <div key={l.key} className="nightcol">
                <h3>{l.division}</h3>
                <table className="sheet compact races">
                  <thead><tr><th>Race</th><th className="num">St</th><th className="num">Fin</th><th className="num">+/-</th></tr></thead>
                  <tbody>
                    {l.runs.map(r => (
                      <tr key={r.race_no}>
                        <td>{tier(r) ? <ShootoutChip tier={tier(r)} /> : null} {r.race_type === 'main' ? (r.race_label === `${r.main_letter} Main` ? 'Main' : `Main ${r.race_label.slice(1)}`) : r.race_type === 'lcq' ? '' : r.race_label}
                          <span className="muted"> #{r.race_no}</span>
                          {r.transferred ? <span className="xfer" title="Transferred to the next race">transferred</span> : null}</td>
                        <td className="num">{r.start_pos ?? ''}</td>
                        <td className={`num${r.status !== 'finished' ? ' dnf' : ''}`}>{finishText(r.finish_pos, r.status)}</td>
                        <td className={`num gain${(r.positions_gained ?? 0) > 0 ? ' up' : (r.positions_gained ?? 0) < 0 ? ' down' : ''}`}>
                          {r.positions_gained ? (r.positions_gained > 0 ? `+${r.positions_gained}` : r.positions_gained) : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
