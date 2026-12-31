import type { Metadata } from 'next';
import Link from 'next/link';
import { SheetProvider } from '@/components/builder/SheetProvider';
import { DIVISIONS, divisionOrder, shootoutPoolYears } from '@/lib/shootout';
import { lineupDates, lineups } from '@/lib/lineups';
import { ViewTabs } from '../ViewTabs';
import { TrackerView, type TrackerRace } from './TrackerView';

export const dynamic = 'force-dynamic';   // per date in the URL; its data reads are still cached for 30 seconds
export const metadata: Metadata = { title: 'Tracker · Tulsa Shootout' };

const dayName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

export default async function Tracker({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const [dates, years] = await Promise.all([lineupDates(), shootoutPoolYears()]);
  const { date: q } = await searchParams;
  const date = q && dates.includes(q) ? q : dates[0];
  const rows = date ? await lineups(date) : [];
  const races: TrackerRace[] = [];
  for (const r of rows) {
    let race = races.find(x => x.division === r.division_key && x.label === r.race_label);
    if (!race) {
      race = { division: r.division_key, divisionName: DIVISIONS.find(d => d.key === r.division_key)?.name ?? r.division_key,
        label: r.race_label, order: r.race_order, drivers: [] };
      races.push(race);
    }
    race.drivers.push({ pos: r.start_pos, car: r.car, name: r.name_raw, driver: r.driver_id });
  }
  races.sort((a, b) => divisionOrder(a.division) - divisionOrder(b.division) || a.order - b.order);
  return (
    <div className="page">
      <h1 className="title">Tulsa Shootout</h1>
      <ViewTabs on="tracker" />
      {dates.length > 1 ? (
        <nav className="years" aria-label="Night">
          {dates.map(d => <Link key={d} href={`/shootout/tracker?date=${d}`} className={d === date ? 'on' : undefined} aria-current={d === date ? 'page' : undefined}>{dayName(d)}</Link>)}
        </nav>
      ) : null}
      {!date ? <p className="lede">No lineups posted yet. They show up here once they&rsquo;re drawn.</p> : (
        <>
          <p className="lede">Lineups for {dayName(date)}. Your sheet tags sit next to any driver you&rsquo;ve locked in that division
            (a <b>Q</b> marks a Quad lock), so you can see whose night you&rsquo;re riding on in every race. Updates every minute.</p>
          {years[0] ? <SheetProvider pool="shootout" year={years[0]}><TrackerView races={races} /></SheetProvider> : <TrackerView races={races} />}
        </>
      )}
    </div>
  );
}
