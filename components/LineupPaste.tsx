'use client';
import { useState } from 'react';
import { browserDb } from '@/lib/supabaseBrowser';

const DIVS = [['winged_outlaw', 'Winged Outlaw'], ['nonwing_outlaw', 'Non-Wing Outlaw'], ['winged_aclass', 'Winged A-Class'], ['stock_nonwing', 'Stock Non-Wing']];
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

/** Admin: paste a night's lineups for the Shootout tracker. Pasted races replace the same races already posted. */
export function LineupPaste() {
  const db = browserDb();
  const [date, setDate] = useState(today()); const [division, setDivision] = useState('winged_outlaw');
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async (clear = false) => {
    if (!db) return;
    if (clear && !confirm(`Remove every ${DIVS.find(d => d[0] === division)?.[1]} lineup for ${date}?`)) return;
    setBusy(true); setMsg(null);
    const { data: { session } } = await db.auth.getSession();
    const res = await fetch('/api/lineups', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session?.access_token ?? ''}` },
      body: JSON.stringify({ date, division, text, clear }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok || j.error) { setMsg({ ok: false, text: [j.error ?? `Failed (${res.status})`, ...(j.problems ?? [])].join('\n') }); return; }
    if (j.cleared) { setMsg({ ok: true, text: 'Removed.' }); return; }
    const notes = [`Saved ${j.races} races, ${j.drivers} drivers.`];
    if (j.unmatched?.length) notes.push(`New to the site (shown by name, no driver page): ${j.unmatched.join(', ')}`);
    if (j.ambiguous?.length) notes.push(`Same name as more than one driver, so not linked: ${j.ambiguous.join(', ')}`);
    if (j.problems?.length) notes.push(...j.problems);
    setMsg({ ok: true, text: notes.join('\n') }); setText('');
  };
  return (
    <section>
      <h2>Tracker lineups</h2>
      <p className="muted">Paste one division at a time. Either <code>race|pos|car|name</code> lines (race = a heat number, or a label like
        B3 or Qualifier 2), or a header line (&ldquo;Heat 7&rdquo;, &ldquo;Qualifier 2&rdquo;, &ldquo;B3 Main&rdquo;, &ldquo;LCQ&rdquo;, &ldquo;A Main&rdquo;) with
        &ldquo;pos car name&rdquo; lines under it. A race you paste again replaces the old one.</p>
      <div className="lineupform">
        <div className="row">
          <label>Night <input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
          <label>Division <select value={division} onChange={e => setDivision(e.target.value)}>{DIVS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        </div>
        <textarea value={text} onChange={e => setText(e.target.value)} placeholder={'Heat 1\n1 5B Chase Rodgers\n2 19M Tyler Ruth\n…'} />
        <div className="row">
          <button type="button" className="btn" disabled={busy || !text.trim()} onClick={() => send()}>{busy ? 'Saving…' : 'Save lineups'}</button>
          <button type="button" className="link" disabled={busy} onClick={() => send(true)}>Remove this division&rsquo;s lineups for this night</button>
        </div>
        {msg ? <p className={msg.ok ? 'okmsg' : 'err'} style={{ whiteSpace: 'pre-wrap' }}>{msg.text}</p> : null}
      </div>
    </section>
  );
}
