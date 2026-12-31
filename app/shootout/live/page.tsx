import type { Metadata } from 'next';
import { SheetProvider } from '@/components/builder/SheetProvider';
import { POOL_SECTIONS, shootoutPool, shootoutPoolYears } from '@/lib/shootout';
import { liveResults, pickShares } from '@/lib/liveResults';
import { liveProjections } from '@/lib/liveProjection';
import { ViewTabs } from '../ViewTabs';
import { LiveView, type LivePick, type LiveRun } from './LiveView';

export const revalidate = 30;   // rebuilt at most every 30 seconds, however many people have it open
export const metadata: Metadata = { title: 'Live · Tulsa Shootout' };

export default async function Live() {
  const year = (await shootoutPoolYears())[0];
  if (!year) return <div className="page"><h1 className="title">Tulsa Shootout</h1><ViewTabs on="live" /><p className="lede">No pool loaded yet.</p></div>;
  const [picks, results, shares] = await Promise.all([shootoutPool(year, year), liveResults(year), pickShares(year)]);
  const livePicks: LivePick[] = picks.map(p => ({ section: p.section, group: p.group_no, driver: p.driver_id, name: p.display_name, car: p.car_label }));
  const runs: LiveRun[] = results.filter(r => r.driver_id).map(r => ({ driver: r.driver_id!, division: r.division_key, label: r.race_label,
    type: r.race_type, letter: r.main_letter, order: r.race_order, start: r.start_pos, finish: r.finish_pos, field: r.field_size, status: r.status }));
  const { drivers: projections, cuts } = await liveProjections(results);
  const sections = POOL_SECTIONS.filter(s => livePicks.some(p => p.section === s.key)).map(s => ({ key: s.key, name: s.name, divisions: s.divisions }));
  const races = new Set(results.map(r => `${r.division_key}|${r.race_label}`)).size;
  return (
    <div className="page">
      <h1 className="title">Tulsa Shootout</h1>
      <ViewTabs on="live" />
      <p className="lede">{races ? `Unofficial results from ${races} race${races === 1 ? '' : 's'} so far, scored with the pool's points. ` : 'No results posted yet. '}
        Updates every minute. <b>Pool</b> is a running leaderboard for every group. Heat points are coloured against the projected cutline for the top 128 (green clear, yellow within 2 points, red short), and once qualifiers start, totals against the projected line for the 16 A Main locks. Lines are re-projected from the lineups after every result. <b>My picks</b> shows one sheet&rsquo;s picks race by race.</p>
      <SheetProvider pool="shootout" year={year}><LiveView picks={livePicks} runs={runs} sections={sections} projections={projections} cuts={cuts} shares={shares} /></SheetProvider>
    </div>
  );
}
