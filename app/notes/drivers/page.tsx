import type { Metadata } from 'next';
import Link from 'next/link';
import { entryList } from '@/lib/data';
import { DriverNotebook } from '@/components/notes/DriverNotebook';

export const metadata: Metadata = { title: 'Driver notes · Chili Bowl Cheat Sheet', robots: { index: false } };

export default async function DriverNotesPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const sp = await searchParams;
  const { year, years, rows } = await entryList(Number(sp.year) || undefined);
  return (
    <div className="page">
      <h1 className="title">Driver notes</h1>
      {years.length > 1 ? (
        <nav className="views" aria-label="Year">
          {years.map((y, i) => (
            <Link key={y} href={i === 0 ? '/notes/drivers' : `/notes/drivers?year=${y}`} className={y === year ? 'on' : undefined} aria-current={y === year ? 'page' : undefined}>{y}</Link>
          ))}
        </nav>
      ) : null}
      <p className="lede">{year ? `${year} entry list: ${rows.length} entries. ` : ''}Type a note next to any driver; it saves as you go.
        Each year keeps its own notes, and they&rsquo;re private to your account.</p>
      {year ? <DriverNotebook key={year} year={year} rows={rows} /> : <p className="lede">No entry list is loaded yet.</p>}
    </div>
  );
}
