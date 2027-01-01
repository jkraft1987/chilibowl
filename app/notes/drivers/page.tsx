import type { Metadata } from 'next';
import { latestEntryList } from '@/lib/data';
import { DriverNotebook } from '@/components/notes/DriverNotebook';

export const revalidate = 300;
export const metadata: Metadata = { title: 'Driver notes · Chili Bowl Cheat Sheet', robots: { index: false } };

export default async function DriverNotesPage() {
  const { year, rows } = await latestEntryList();
  return (
    <div className="page">
      <h1 className="title">Driver notes{year ? <span className="as"> · {year} entry list</span> : null}</h1>
      <p className="lede">{rows.length} entries so far. Type a note next to any driver; it saves as you go. Notes are private to your account.</p>
      {year ? <DriverNotebook year={year} rows={rows} /> : <p className="lede">No entry list is loaded yet.</p>}
    </div>
  );
}
