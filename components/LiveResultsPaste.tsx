'use client';
import { useState } from 'react';
import { browserDb } from '@/lib/supabaseBrowser';

const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

/** Admin: paste MyRacePass's unofficial results as they post. Class and race are read from the paste; a race pasted again replaces itself. */
export function LiveResultsPaste() {
  const db = browserDb();
  const [date, setDate] = useState(today()); const [text, setText] = useState(''); const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async () => {
    if (!db) return;
    setBusy(true); setMsg(null);
    const { data: { session } } = await db.auth.getSession();
    const res = await fetch('/api/live-results', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session?.access_token ?? ''}` },
      body: JSON.stringify({ date, text }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok || j.error) { setMsg({ ok: false, text: [j.error ?? `Failed (${res.status})`, ...(j.problems ?? [])].join('\n') }); return; }
    const notes = [`Saved: ${j.saved.join(', ')}.`];
    if (j.unmatched?.length) notes.push(`New to the site (not scored for anyone): ${[...new Set(j.unmatched)].join(', ')}`);
    if (j.ambiguous?.length) notes.push(`Same name as more than one driver, so not linked: ${[...new Set(j.ambiguous)].join(', ')}`);
    if (j.problems?.length) notes.push(...j.problems);
    setMsg({ ok: true, text: notes.join('\n') }); setText('');
  };
  return (
    <section>
      <h2>Live results</h2>
      <p className="muted">Copy a race (or several) from MyRacePass&rsquo;s results and paste it here: the class line, the &ldquo;Race 1 | Heat 1&rdquo; line and the
        rows. Pasting a race again replaces it, so corrections are just a re-paste. Shows on the Live tab within a minute.</p>
      <div className="lineupform">
        <div className="row"><label>Night <input type="date" value={date} onChange={e => setDate(e.target.value)} /></label></div>
        <textarea value={text} onChange={e => setText(e.target.value)} placeholder={'8 Laps\nSawyer Chassis Winged Outlaw\nRace 1 | Heat 1\nFinish\tStart\t#\tCompetitor\tHometown\t+/-\n1\t2\t19M\tTyler Ruth\t…'} />
        <div className="row"><button type="button" className="btn" disabled={busy || !text.trim()} onClick={send}>{busy ? 'Saving…' : 'Save results'}</button></div>
        {msg ? <p className={msg.ok ? 'okmsg' : 'err'} style={{ whiteSpace: 'pre-wrap' }}>{msg.text}</p> : null}
      </div>
    </section>
  );
}
