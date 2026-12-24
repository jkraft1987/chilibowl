import type { Metadata } from 'next';
import { catalogRaces, catalogYears, raceLineup, raceTitle } from '@/lib/notes';
import { RacePicker } from '@/components/notes/RacePicker';
import { RaceNotes } from '@/components/notes/RaceNotes';
import { NoteSharing } from '@/components/notes/NoteSharing';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Race notes · Chili Bowl Cheat Sheet' };

export default async function Notes({ searchParams }: { searchParams: Promise<{ event?: string; year?: string; race?: string }> }) {
  const sp = await searchParams;
  const event = sp.event === 'shootout' ? 'shootout' : 'chilibowl';
  const years = await catalogYears(event);
  let year = years.includes(Number(sp.year)) ? Number(sp.year) : null;
  // A link with just a race (from a driver page) finds its own year.
  let races = year ? await catalogRaces(event, year) : [];
  if (sp.race && !races.some(r => r.race_id === sp.race)) {
    for (const y of years) { const rs = await catalogRaces(event, y); if (rs.some(r => r.race_id === sp.race)) { year = y; races = rs; break; } }
  }
  if (!year && years.length) { year = years[0]; races = await catalogRaces(event, year); }
  const race = races.find(r => r.race_id === sp.race) ?? null;
  const lineup = race ? await raceLineup(race.race_id) : [];
  const here = `/notes?event=${event}${year ? `&year=${year}` : ''}${race ? `&race=${race.race_id}` : ''}`;
  return (
    <div className="page">
      <h1 className="title">Race notes</h1>
      <p className="lede">Pick a race to see its lineup in starting order and add notes on any driver: who ran better than the
        finish shows, who got caught up in something, who was gifted spots. Notes are yours (and anyone you share them with),
        and every note also shows on that driver&rsquo;s page.</p>
      <NoteSharing />
      {!years.length ? <p className="lede">Race notes aren&rsquo;t set up yet.</p> : (
        <RacePicker event={event} year={year} years={years} races={races.map(r => ({ race_id: r.race_id, day: r.day, label: r.label, race_order: r.race_order }))} race={race?.race_id ?? null} />
      )}
      {race ? (
        <section className="sec">
          <h2>{raceTitle(race)}</h2>
          {race.video_url ? <p><a href={race.video_url} target="_blank" rel="noopener noreferrer">Watch this race</a></p> : null}
          <RaceNotes event={event} raceId={race.race_id} lineup={lineup} loginHref={`/login?next=${encodeURIComponent(here)}`} />
        </section>
      ) : null}
    </div>
  );
}
