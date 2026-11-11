import Link from 'next/link';
import { Scroller } from '@/components/Scroller';
import { notFound } from 'next/navigation';
import { teamCars, NIGHT_SHORT, type TeamCar } from '@/lib/data';
import { MainChip, finishText } from '@/components/MainChip';
import { shortTeam } from '@/lib/teamName';

export const dynamic = 'force-dynamic';

function span(years: number[]) {
  const ys = [...new Set(years)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < ys.length; i++) {
    let j = i;
    while (j + 1 < ys.length && ys[j + 1] === ys[j] + 1) j++;
    runs.push(i === j ? `${ys[i]}` : `${ys[i]}–${String(ys[j]).slice(2)}`);
    i = j;
  }
  return runs.join(', ');
}

function engineLabel(c: TeamCar) {
  if (!c.engine) return '';
  if (c.engine_builder && c.engine_make && !c.engine_builder.toLowerCase().includes(c.engine_make.toLowerCase())) return `${c.engine_builder} ${c.engine_make}`;
  return c.engine_builder ?? c.engine_make ?? c.engine;
}

export default async function TeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cars = await teamCars(id);
  if (!cars.length) notFound();
  const name = shortTeam(cars[0].operation_name);

  // names used, oldest first
  const byName = new Map<string, number[]>();
  for (const c of cars) {
    const n = c.entered_as ?? c.team_name;
    byName.set(n, [...(byName.get(n) ?? []), c.year]);
  }
  const names = [...byName.entries()].sort((a, b) => Math.min(...a[1]) - Math.min(...b[1]));
  const years = [...new Set(cars.map(c => c.year))].sort((a, b) => b - a);
  const raced = cars.filter(c => !c.did_not_race);
  const aMains = cars.filter(c => c.sat_main === 'A');
  const best = aMains.filter(c => c.sat_finish).sort((a, b) => a.sat_finish! - b.sat_finish!)[0];
  const wins = aMains.filter(c => c.sat_finish === 1);
  const multiName = names.length > 1;

  return (
    <div className="page">
      <p className="crumb"><Link href="/">Pool groups</Link></p>
      <h1 className="title">{name}</h1>
      <p className="lede">
        {cars.length} {cars.length === 1 ? 'car' : 'cars'} entered over {years.length} {years.length === 1 ? 'year' : 'years'} ({span(years)}).
        {' '}{raced.length < cars.length ? `${raced.length} took the green. ` : ''}
        {aMains.length ? `Made the Saturday A-Main ${aMains.length} ${aMains.length === 1 ? 'time' : 'times'}` : 'No Saturday A-Mains'}
        {wins.length ? `, won it ${wins.length === 1 ? `in ${wins[0].year} with ${wins[0].driver}` : `${wins.length} times`}` : best ? `, best finish ${best.sat_finish} with ${best.driver} in ${best.year}` : ''}.
      </p>

      {multiName && (
        <section className="sec">
          <h2>Names used</h2>
          <table className="sheet compact names">
            <tbody>
              {names.map(([n, ys]) => (
                <tr key={n}><td>{n}</td><td className="num">{span(ys)}</td><td className="num muted">{ys.length} {ys.length === 1 ? 'car' : 'cars'}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {years.map(y => {
        const rows = cars.filter(c => c.year === y)
          .sort((a, b) => (a.entered_as ?? '').localeCompare(b.entered_as ?? '') || a.car_number.localeCompare(b.car_number, undefined, { numeric: true }));
        const yearNames = [...new Set(rows.map(c => c.entered_as ?? c.team_name))];
        const showName = yearNames.length > 1;                      // only when this year mixes names
        const asName = !showName && multiName && shortTeam(yearNames[0]) !== name ? yearNames[0] : null;
        return (
          <section key={y} className="sec">
            <h2>{y}{asName ? <span className="as"> as {shortTeam(asName)}</span> : null}</h2>
            <Scroller>
              <table className="sheet compact">
                <thead><tr>
                  <th>Driver</th><th className="car">#</th>{showName ? <th className="team">Entered as</th> : null}
                  <th>Chassis</th><th>Engine</th><th className="night">Night</th>
                  <th className="blk first">Prelim</th><th className="num">Fin</th><th className="num">St</th>
                  <th className="blk first">Saturday</th><th className="num">Fin</th><th className="num">St</th>
                </tr></thead>
                <tbody>
                  {rows.map(c => (
                    <tr key={c.driver_id + c.car_number}>
                      <th scope="row"><Link href={`/driver/${c.driver_id}`}>{c.driver}</Link>{c.rookie ? <span className="rookie" title="Rookie">R</span> : null}</th>
                      <td className="car">{c.car_number}</td>
                      {showName ? <td className="team" title={c.entered_as ?? undefined}>{shortTeam(c.entered_as)}</td> : null}
                      <td>{c.chassis ?? ''}</td>
                      <td title={c.engine ?? undefined}>{engineLabel(c)}</td>
                      <td className="night">{c.did_not_race ? <span className="noshow">Did not race</span> : c.raced_night ? NIGHT_SHORT[c.raced_night] : ''}</td>
                      <td className="blk first">{c.prelim_main ? <MainChip letter={c.prelim_main} prelim /> : ''}</td>
                      <td className="num">{finishText(c.prelim_finish, c.prelim_status)}</td>
                      <td className="num">{c.prelim_start ?? ''}</td>
                      <td className="blk first">{c.sat_main ? <MainChip letter={c.sat_main} /> : ''}</td>
                      <td className="num">{finishText(c.sat_finish, c.sat_status)}</td>
                      <td className="num">{c.sat_start ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroller>
          </section>
        );
      })}
    </div>
  );
}
