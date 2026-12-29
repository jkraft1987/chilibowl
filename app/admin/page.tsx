'use client';
import { useCallback, useEffect, useState } from 'react';
import { browserDb } from '@/lib/supabaseBrowser';
import { LineupPaste } from '@/components/LineupPaste';
import { LiveResultsPaste } from '@/components/LiveResultsPaste';

type Access = { email: string; tier: string; expires_at: string | null; note: string | null; granted_at: string };

/** Admins grant premium by email. Row-level security lets only admins read or change this list. */
export default function Admin() {
  const db = browserDb();
  const [state, setState] = useState<'loading' | 'out' | 'denied' | 'ok'>(db ? 'loading' : 'out');
  const [rows, setRows] = useState<Access[]>([]);
  const [email, setEmail] = useState(''); const [note, setNote] = useState(''); const [expires, setExpires] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!db) return;
    const { data: { user } } = await db.auth.getUser();
    if (!user) { setState('out'); return; }
    if (!(await db.rpc('is_admin')).data) { setState('denied'); return; }
    const { data, error } = await db.from('member_access').select('*').order('granted_at', { ascending: false });
    if (error) setMsg(error.message);
    setRows((data ?? []) as Access[]); setState('ok');
  }, [db]);
  useEffect(() => {
    if (!db) return;
    const { data } = db.auth.onAuthStateChange((ev) => { if (ev === 'INITIAL_SESSION' || ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') setTimeout(load, 0); });   // deferred: Supabase calls inside this callback can deadlock
    return () => data.subscription.unsubscribe();
  }, [db, load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault(); if (!db) return;
    const em = email.trim().toLowerCase(); if (!em) return;
    const { error } = await db.from('member_access').upsert({ email: em, note: note.trim() || null,
      expires_at: expires ? new Date(expires + 'T23:59:59').toISOString() : null });
    if (error) { setMsg(error.message); return; }
    setEmail(''); setNote(''); setExpires(''); setMsg(`${em} has premium.`); load();
  };
  const remove = async (em: string) => {
    if (!db || !confirm(`Remove premium from ${em}? Their sheets are kept, just hidden until access comes back.`)) return;
    const { error } = await db.from('member_access').delete().eq('email', em);
    if (error) setMsg(error.message); else load();
  };

  return (
    <div className="page narrow">
      <h1 className="title">Members</h1>
      {state === 'loading' ? <p className="muted">Loading…</p> : null}
      {state === 'out' ? <p className="lede">Sign in with an admin account to manage members.</p> : null}
      {state === 'denied' ? <p className="lede">This page is for admins.</p> : null}
      {state === 'ok' ? <>
        <LiveResultsPaste />
        <LineupPaste />
        <h2>Members</h2>
        <p className="lede">Anyone whose email is on this list has premium (the sheet builder) once they sign in with it.
          They can create their account before or after you add them.</p>
        <form className="authform inline" onSubmit={add}>
          <label>Email <input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
          <label>Note <input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Shootout test" /></label>
          <label>Ends <input type="date" value={expires} onChange={e => setExpires(e.target.value)} /></label>
          <button type="submit" className="btn">Give premium</button>
        </form>
        {msg ? <p className="hint" role="status">{msg}</p> : null}
        <table className="sheet compact">
          <thead><tr><th>Email</th><th>Note</th><th>Ends</th><th>Added</th><th /></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.email}>
                <td>{r.email}</td><td>{r.note ?? ''}</td>
                <td>{r.expires_at ? new Date(r.expires_at).toLocaleDateString() : 'No end'}</td>
                <td>{new Date(r.granted_at).toLocaleDateString()}</td>
                <td><button type="button" className="link danger" onClick={() => remove(r.email)}>Remove</button></td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={5} className="muted">Nobody yet.</td></tr> : null}
          </tbody>
        </table>
      </> : null}
    </div>
  );
}
