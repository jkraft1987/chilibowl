'use client';
import { useCallback, useEffect, useState } from 'react';
import { browserDb } from '@/lib/supabaseBrowser';

type Share = { owner_id: string; owner_email: string; email: string };

/** Share all your race notes (read-only) with other members, and see who shares theirs with you. */
export function NoteSharing() {
  const db = browserDb();
  const [me, setMe] = useState<{ id: string; email: string } | null>(null);
  const [rows, setRows] = useState<Share[] | null>(null);
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    const { data: { user } } = await db.auth.getUser();
    if (!user || !(await db.rpc('is_premium')).data) { setRows(null); return; }
    setMe({ id: user.id, email: (user.email ?? '').toLowerCase() });
    const { data, error } = await db.from('note_shares').select('owner_id,owner_email,email');
    setRows(error ? null : (data ?? []) as Share[]);
  }, [db]);
  useEffect(() => {
    if (!db) return;
    const { data } = db.auth.onAuthStateChange((ev) => { if (ev === 'INITIAL_SESSION' || ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') setTimeout(load, 0); });
    return () => data.subscription.unsubscribe();
  }, [db, load]);

  if (!db || !rows || !me) return null;
  const outgoing = rows.filter(r => r.owner_id === me.id);
  const incoming = rows.filter(r => r.email === me.email);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const em = email.trim().toLowerCase();
    if (!em || em === me.email) { setMsg('Enter someone else’s email.'); return; }
    const { error } = await db.from('note_shares').upsert({ email: em }, { onConflict: 'owner_id,email' });
    if (error) { setMsg(error.message); return; }
    setEmail(''); setMsg(null); load();
  };
  const remove = async (r: Share) => {
    const q = db.from('note_shares').delete().eq('owner_id', r.owner_id).eq('email', r.email);
    const { error } = await q; if (error) setMsg(error.message); else load();
  };
  return (
    <div className="notesharing">
      <button type="button" className="link" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        Sharing{outgoing.length || incoming.length ? ` (${outgoing.length} out, ${incoming.length} in)` : ''}</button>
      {open ? (
        <div className="sharepanel">
          <p className="hint">Members you share with can read all your race notes (not edit them). They need premium too.</p>
          {outgoing.length ? <ul className="sharelist">{outgoing.map(r => (
            <li key={r.email}><span>{r.email} can read your notes</span>
              <button type="button" className="link danger" onClick={() => remove(r)}>Stop sharing</button></li>))}</ul> : null}
          <form className="sheetform" onSubmit={add}>
            <label>Share my notes with <input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
            <button type="submit">Share</button>
          </form>
          {incoming.length ? <ul className="sharelist">{incoming.map(r => (
            <li key={r.owner_id}><span>{r.owner_email} shares their notes with you</span>
              <button type="button" className="link danger" onClick={() => remove(r)}>Hide</button></li>))}</ul> : null}
          {msg ? <p className="err" role="alert">{msg}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
