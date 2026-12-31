import type { Metadata } from 'next';
import { POOL_SECTIONS, shootoutPoolYears } from '@/lib/shootout';
import { standings } from '@/lib/standings';
import { StandingsTable } from './StandingsTable';

export const revalidate = 30;   // rebuilt at most every 30 seconds, however many people have it open
export const metadata: Metadata = { title: 'Standings · Tulsa Shootout', robots: { index: false, follow: false } };

/** Unlinked page: every pool entry scored with the unofficial live results, to check against the official update. */
export default async function Standings() {
  const year = (await shootoutPoolYears())[0];
  const { rows, races } = year ? await standings(year) : { rows: [], races: 0 };
  const sections = POOL_SECTIONS.map(s => ({ key: s.key, short: s.key === 'quad' ? 'Quad' : ({ winged_outlaw: 'WO', nonwing_outlaw: 'NWO', winged_aclass: 'WA', stock_nonwing: 'SNW' } as Record<string, string>)[s.key] }));
  return (
    <div className="page">
      <h1 className="title">Tulsa Shootout pool standings</h1>
      <p className="lede">{rows.length ? `${rows.length} entries scored with the unofficial results from ${races} race${races === 1 ? '' : 's'}. ` : 'No entries loaded yet. '}
        Points use the pool&rsquo;s scoring; no-show points aren&rsquo;t applied until the end. Tap an entry to see its picks.</p>
      <StandingsTable rows={rows} sections={sections} />
    </div>
  );
}
