import type { Metadata } from 'next';
import Link from 'next/link';
import { POOL_SECTIONS, shootoutPool, shootoutPoolYears } from '@/lib/shootout';
import { SheetProvider } from '@/components/builder/SheetProvider';
import { SheetsSummary } from './SheetsSummary';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'My sheets · Tulsa Shootout' };

export default async function Sheets({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const years = await shootoutPoolYears();
  const { year: q } = await searchParams;
  const year = years.includes(Number(q)) ? Number(q) : years[0];
  if (!year) return <div className="page"><h1 className="title">My sheets</h1><p className="lede">No Shootout pool loaded yet.</p></div>;
  const picks = (await shootoutPool(year, year)).map(p => ({ section: p.section, group: String(p.group_no), driver: p.driver_id, name: p.display_name }));
  const sections = POOL_SECTIONS.filter(s => picks.some(p => p.section === s.key)).map(s => ({ key: s.key, name: s.name,
    groups: [...new Set(picks.filter(p => p.section === s.key).map(p => p.group))].sort((a, b) => Number(a) - Number(b)) }));
  return (
    <div className="page">
      <p className="crumb"><Link href={`/shootout?year=${year}&build=1`}>Back to the builder</Link></p>
      <h1 className="title">My {year} Shootout sheets</h1>
      <SheetProvider pool="shootout" year={year}>
        <SheetsSummary sections={sections} picks={picks} />
      </SheetProvider>
    </div>
  );
}
