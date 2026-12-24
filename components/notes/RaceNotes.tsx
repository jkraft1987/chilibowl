'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useNotes } from './useNotes';
import { NoteForm, NoteItem } from './NoteParts';

type Row = { driver_id: string; display_name: string; car_number: string | null; start_pos: number | null; finish_pos: number | null; status: string };

const fin = (r: Row) => r.status === 'finished' ? String(r.finish_pos ?? '') : r.status === 'dnf' ? `${r.finish_pos ?? ''} DNF`.trim() : r.status.toUpperCase();

/** The race's lineup in starting order, with notes under each driver and an Add note button. */
export function RaceNotes({ event, raceId, lineup, loginHref }: { event: 'chilibowl' | 'shootout'; raceId: string; lineup: Row[]; loginHref: string }) {
  const n = useNotes({ race: raceId });
  const [adding, setAdding] = useState<string | null>(null);
  const can = n.ready && !!n.user && n.premium;
  return (
    <>
      {!n.ready ? <p className="muted">Loading notes…</p>
        : !n.configured ? <p className="muted">Accounts aren&rsquo;t set up on this site yet.</p>
        : !n.user ? <p className="buildbar">Race notes are a premium feature. <Link href={loginHref}>Sign in</Link> to add notes.</p>
        : !n.premium ? <p className="buildbar">Race notes are a premium feature, and {n.user.email} doesn&rsquo;t have premium access yet.</p> : null}
      {n.error ? <p className="err" role="alert">{n.error}</p> : null}
      <div className="scroller-lite">
      <table className="sheet compact notes-lineup">
        <thead><tr><th className="num">St</th><th className="car">#</th><th>Driver</th><th className="num">Fin</th><th className="num">+/−</th><th>Notes</th></tr></thead>
        <tbody>
          {lineup.map(r => {
            const mine = n.notes.filter(x => x.driver_id === r.driver_id);
            const gained = r.start_pos && r.finish_pos && r.status !== 'dns' ? r.start_pos - r.finish_pos : null;
            return (
              <tr key={r.driver_id}>
                <td className="num">{r.start_pos ?? ''}</td>
                <td className="car">{r.car_number ?? ''}</td>
                <th scope="row"><Link href={`/driver/${r.driver_id}`}>{r.display_name}</Link></th>
                <td className={`num${r.status !== 'finished' ? ' dnf' : ''}`}>{fin(r)}</td>
                <td className={`num gain${(gained ?? 0) > 0 ? ' up' : (gained ?? 0) < 0 ? ' down' : ''}`}>{gained ? (gained > 0 ? `+${gained}` : gained) : ''}</td>
                <td className="notecell">
                  {mine.map(x => <NoteItem key={x.id} note={x} mine={n.mine(x)} onSave={b => n.update(x.id, b)} onDelete={() => n.remove(x.id)} />)}
                  {can ? (adding === r.driver_id
                    ? <NoteForm onCancel={() => setAdding(null)} onSave={async b => { const ok = await n.add(event, raceId, r.driver_id, b); if (ok) setAdding(null); return ok; }} />
                    : <button type="button" className="link addnote" onClick={() => setAdding(r.driver_id)}>+ Add note</button>) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </>
  );
}
