'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { browserDb } from '@/lib/supabaseBrowser';
import { shortTeam } from '@/lib/teamName';

type Row = { driver_id: string; display_name: string; car_number: string; rookie: boolean; team: string | null; team_id: string | null };
type Save = 'saving' | 'saved' | 'error';

/** The entry list with a notes box per driver, saved to the member's notebook for that year (created on first use). */
export function DriverNotebook({ year, rows }: { year: number; rows: Row[] }) {
  const db = browserDb();
  const [ready, setReady] = useState(!db);
  const [user, setUser] = useState<User | null>(null);
  const [premium, setPremium] = useState(false);
  const [book, setBook] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<Record<string, Save>>({});
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [onlyNoted, setOnlyNoted] = useState(false);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const saved = useRef<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!db) return;
    const { data: { user: u } } = await db.auth.getUser();
    setUser(u);
    if (!u) { setReady(true); return; }
    const p = !!(await db.rpc('is_premium')).data;
    setPremium(p);
    if (!p) { setReady(true); return; }
    const { data: books, error: e } = await db.from('driver_notebooks').select('id').eq('year', year).eq('user_id', u.id).order('created_at').limit(1);
    if (e) { setError(/does not exist|Could not find|PGRST205/i.test(e.message) ? 'Driver notes aren’t set up yet (run 0026_driver_notes.sql).' : e.message); setReady(true); return; }
    const id = books?.[0]?.id ?? null;
    setBook(id);
    if (id) {
      const { data } = await db.from('driver_notes').select('driver_id, body').eq('book_id', id);
      const m = Object.fromEntries((data ?? []).map(n => [n.driver_id as string, n.body as string]));
      saved.current = { ...m }; setNotes(m);
    }
    setReady(true);
  }, [db, year]);

  useEffect(() => {
    if (!db) return;
    const { data } = db.auth.onAuthStateChange((ev) => { if (ev === 'INITIAL_SESSION' || ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') setTimeout(load, 0); });
    return () => data.subscription.unsubscribe();
  }, [db, load]);

  const bookId = useRef<string | null>(null);
  useEffect(() => { bookId.current = book; }, [book]);
  const ensureBook = async () => {
    if (bookId.current || !db) return bookId.current;
    const { data, error: e } = await db.from('driver_notebooks').insert({ year }).select('id').single();
    if (e) { setError(e.message); return null; }
    bookId.current = data.id as string; setBook(bookId.current); return bookId.current;
  };

  const persist = async (driver: string, body: string) => {
    if (!db || saved.current[driver] === body) return;
    setStatus(s => ({ ...s, [driver]: 'saving' }));
    const id = await ensureBook();
    if (!id) { setStatus(s => ({ ...s, [driver]: 'error' })); return; }
    const text = body.trim();
    const { error: e } = text
      ? await db.from('driver_notes').upsert({ book_id: id, driver_id: driver, body: body.slice(0, 4000), updated_at: new Date().toISOString() })
      : await db.from('driver_notes').delete().eq('book_id', id).eq('driver_id', driver);
    if (e) { setError(e.message); setStatus(s => ({ ...s, [driver]: 'error' })); return; }
    saved.current[driver] = body;
    setStatus(s => ({ ...s, [driver]: 'saved' }));
  };
  const change = (driver: string, body: string) => {
    setNotes(n => ({ ...n, [driver]: body }));
    clearTimeout(timers.current[driver]);
    timers.current[driver] = setTimeout(() => persist(driver, body), 800);
  };
  const flush = (driver: string) => { clearTimeout(timers.current[driver]); persist(driver, notes[driver] ?? ''); };

  // don't lose a note typed just before leaving the page
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (Object.values(status).includes('saving')) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter(r => (!onlyNoted || (notes[r.driver_id] ?? '').trim())
      && (!t || r.display_name.toLowerCase().includes(t) || (r.team ?? '').toLowerCase().includes(t) || r.car_number.toLowerCase() === t.replace(/^#/, '')));
  }, [rows, q, onlyNoted, notes]);
  const count = Object.values(notes).filter(v => v.trim()).length;
  const can = ready && !!user && premium && !error;

  return (
    <>
      {!ready ? <p className="muted">Loading your notes…</p>
        : !db ? <p className="muted">Accounts aren&rsquo;t set up on this site yet.</p>
        : !user ? <p className="buildbar"><Link href={`/login?next=${encodeURIComponent(`/notes/drivers?year=${year}`)}`}>Sign in</Link> (free account) to write notes.</p>
        : !premium ? <p className="buildbar">{user.email} doesn&rsquo;t have access to notes yet.</p> : null}
      {error ? <p className="err" role="alert">{error}</p> : null}
      <div className="dn-tools">
        <input className="search" type="search" placeholder="Search driver, team or #car" value={q} onChange={e => setQ(e.target.value)} aria-label="Search the entry list" />
        {can ? <label className="dn-only"><input type="checkbox" checked={onlyNoted} onChange={e => setOnlyNoted(e.target.checked)} /> Only drivers with notes ({count})</label> : null}
      </div>
      <div className="scroller-lite">
        <table className="sheet compact dn-table">
          <thead><tr><th className="car">#</th><th>Driver</th><th>Team</th><th>Notes</th></tr></thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.driver_id}>
                <td className="car">{r.car_number}</td>
                <th scope="row"><Link href={`/driver/${r.driver_id}`}>{r.display_name}</Link>{r.rookie ? <span className="muted"> (R)</span> : null}</th>
                <td className="dn-team" title={r.team ?? undefined}>{r.team_id ? <Link href={`/team/${r.team_id}`}>{shortTeam(r.team)}</Link> : shortTeam(r.team)}</td>
                <td className="dn-note">
                  <textarea rows={1} value={notes[r.driver_id] ?? ''} disabled={!can} maxLength={4000}
                    placeholder={can ? 'Add a note…' : ''} aria-label={`Notes on ${r.display_name}`}
                    onChange={e => change(r.driver_id, e.target.value)} onBlur={() => flush(r.driver_id)} />
                  {status[r.driver_id] ? <span className={`dn-st ${status[r.driver_id]}`}>{status[r.driver_id] === 'saving' ? 'Saving…' : status[r.driver_id] === 'saved' ? 'Saved' : 'Not saved'}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!shown.length ? <p className="muted">No drivers match.</p> : null}
    </>
  );
}
