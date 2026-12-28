import Link from 'next/link';
import { Scroller } from '@/components/Scroller';
import { notFound } from 'next/navigation';
import { driver, driverHistory, teamsForDriver, NIGHT_NAME, NIGHT_SHORT, type RaceRow } from '@/lib/data';
import { MainChip, finishText } from '@/components/MainChip';
import { shortTeam } from '@/lib/teamName';
import { shootoutHistory, shootoutRatings } from '@/lib/shootout';
import { ShootoutTab } from './ShootoutTab';
import { DriverNotes } from '@/components/notes/DriverNotes';

export const dynamic = 'force-dynamic';

function groupLabel(g: string | null, kind: string | null, night: string | null) {
  if (!g) return 'Not in pool';
  if (kind === 'golden') return `Golden ${g.slice(1)}`;
  if (kind === 'platinum') return 'Platinum';
  if (kind === 'at_large') return g === '8' ? 'At large' : `At large ${g === '8a' ? 1 : 2}`;
  return `${night ? NIGHT_SHORT[night] + ' ' : ''}group ${g}`;
}

function engineLabel(e?: { engine: string | null; engine_builder: string | null; engine_make: string | null }) {
  if (!e?.engine) return '';
  if (e.engine_builder && e.engine_make && !e.engine_builder.toLowerCase().includes(e.engine_make.toLowerCase())) return `${e.engine_builder} ${e.engine_make}`;
  return e.engine_builder ?? e.engine_make ?? e.engine;
}

export default async function DriverPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const { tab: t } = await searchParams;
  const d = await driver(id);
  if (!d) notFound();
  const [{ years, races, entries }, so, soRatings] = await Promise.all([driverHistory(id), shootoutHistory(id), shootoutRatings([id])]);
  const hasCB = years.length > 0 || races.length > 0;
  const tab = !hasCB ? 'shootout' : t === 'shootout' && so.length ? 'shootout' : 'cb';
  const entryOf = new Map(entries.map(e => [e.year, e]));
  const teamOf = await teamsForDriver(id);
  const raced = years.filter(y => y.raced_night || y.sat_main);
  const aMains = years.filter(y => y.sat_main === 'A').length;
  const best = years.filter(y => y.sat_main === 'A' && y.sat_finish).sort((a, b) => a.sat_finish! - b.sat_finish!)[0];
  const byYear = new Map<number, RaceRow[]>();
  for (const r of races) { if (!byYear.has(r.year)) byYear.set(r.year, []); byYear.get(r.year)!.push(r); }

  return (
    <div className="page">
      <p className="crumb">{tab === 'shootout' ? <Link href="/shootout">Tulsa Shootout</Link> : <Link href="/">Pool groups</Link>}</p>
      <h1 className="title">{d.display_name}</h1>
      {hasCB && so.length ? (
        <nav className="views" aria-label="Event">
          <Link href={`/driver/${id}`} className={tab === 'cb' ? 'on' : undefined} aria-current={tab === 'cb' ? 'page' : undefined}>Chili Bowl</Link>
          <Link href={`/driver/${id}?tab=shootout`} className={tab === 'shootout' ? 'on' : undefined} aria-current={tab === 'shootout' ? 'page' : undefined}>Shootout</Link>
        </nav>
      ) : null}
      {tab === 'shootout' ? <ShootoutTab runs={so} hometown={d.hometown} ratings={[...(soRatings.get(id)?.values() ?? [])]} /> : <>
      <p className="lede">
        {d.hometown ? `${d.hometown}. ` : ''}
        {raced.length ? `Raced ${raced.length} of the years on file` : 'No Chili Bowl results on file yet'}
        {raced.length ? `, ${aMains ? `made the Saturday A-Main ${aMains} ${aMains === 1 ? 'time' : 'times'}` : 'never made the Saturday A-Main'}` : ''}
        {best ? `, best finish ${best.sat_finish}${best.sat_finish === 1 ? ' (winner)' : ''} in ${best.year}` : ''}.
      </p>

      <section className="sec">
        <h2>Year by year</h2>
        <Scroller>
          <table className="sheet compact">
            <thead><tr>
              <th className="yrcol">Year</th><th>Pool group</th><th className="car">#</th><th className="team">Team</th><th>Chassis</th><th>Engine</th><th className="night">Raced</th>
              <th className="blk first">Prelim</th><th className="num">Fin</th><th className="num">St</th>
              <th className="blk first">Saturday</th><th className="num">Fin</th><th className="num">St</th>
            </tr></thead>
            <tbody>
              {years.map(y => (
                <tr key={y.year}>
                  <th scope="row" className="yrcol">{y.year}</th>
                  <td>{groupLabel(y.pool_group, y.pool_kind, y.pool_night)}{y.rookie ? <span className="rookie" title="Rookie">R</span> : null}</td>
                  <td className="car">{y.car_number ?? entryOf.get(y.year)?.car_number ?? ''}</td>
                  <td className="team" title={entryOf.get(y.year)?.owner ?? undefined}>{teamOf.get(y.year)
                    ? <Link href={`/team/${teamOf.get(y.year)!.operation_id}`}>{shortTeam(entryOf.get(y.year)?.owner)}</Link>
                    : shortTeam(entryOf.get(y.year)?.owner)}</td>
                  <td>{entryOf.get(y.year)?.chassis ?? ''}</td>
                  <td title={entryOf.get(y.year)?.engine ?? undefined}>{engineLabel(entryOf.get(y.year))}</td>
                  <td className="night">{y.no_show ? <span className="noshow">No-show</span> : y.raced_night ? NIGHT_SHORT[y.raced_night] : ''}</td>
                  <td className="blk first">{y.prelim_main ? <MainChip letter={y.prelim_main} prelim /> : ''}</td>
                  <td className="num">{finishText(y.prelim_finish, y.prelim_status)}</td>
                  <td className="num">{y.prelim_start ?? ''}</td>
                  <td className="blk first">{y.sat_main ? <MainChip letter={y.sat_main} /> : ''}</td>
                  <td className="num">{finishText(y.sat_finish, y.sat_status)}</td>
                  <td className="num">{y.sat_start ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroller>
      </section>

      {[...byYear.entries()].map(([yr, rs]) => {
        const nights = [...new Set(rs.map(r => r.day))].sort((a, b) => NIGHT_ORDER.indexOf(a) - NIGHT_ORDER.indexOf(b));
        return (
          <section key={yr} className="sec">
            <h2>{yr} race by race</h2>
            <div className="nights">
              {nights.map(n => (
                <div key={n} className="nightcol">
                  <h3>{NIGHT_NAME[n]}</h3>
                  <table className="sheet compact races">
                    <thead><tr><th>Race</th><th className="num">St</th><th className="num">Fin</th><th className="num">+/-</th></tr></thead>
                    <tbody>
                      {rs.filter(r => r.day === n).map(r => (
                        <tr key={r.label} className={r.race_type === 'exhibition' ? 'exh' : undefined}>
                          <td>{r.main_letter ? <MainChip letter={r.main_letter} prelim={r.is_prelim} /> : null} {r.main_letter ? r.label.replace(/^[A-Z] Feature/, 'Main') : r.label}
                            {r.video_url ? <VideoLink url={r.video_url} race={`${NIGHT_NAME[n]} ${r.main_letter ? r.label.replace(/^[A-Z] Feature/, `${r.main_letter} Main`) : r.label}`} /> : null}
                            {r.transferred ? <span className="xfer" title="Transferred to the next main">transferred</span> : null}</td>
                          <td className="num">{r.start_pos}</td>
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
        );
      })}
      </>}
      <DriverNotes driverId={id} />
    </div>
  );
}

const NIGHT_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function VideoLink({ url, race }: { url: string; race: string }) {
  return (
    <a className="vid" href={url} target="_blank" rel="noopener noreferrer" aria-label={`Watch ${race}`} title={`Watch ${race}`}>
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="6" width="14" height="12" rx="2" /><path d="M16 10.5 22 7v10l-6-3.5" />
      </svg>
    </a>
  );
}
