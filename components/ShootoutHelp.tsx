'use client';
import { useEffect, useRef, useState } from 'react';

const KEY = 'so-help-hidden';

/** First-visit help for the Shootout pool board. Opens on its own until "Don't show this again" is ticked;
 *  the "How this works" button reopens it any time. */
export function ShootoutHelp() {
  const [open, setOpen] = useState(false);
  const [hide, setHide] = useState(false);
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let hidden = false;
    try { hidden = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked: just show it */ }
    const t = setTimeout(() => { setHide(hidden); if (!hidden) setOpen(true); }, 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!open) return;
    closeBtn.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);
  const toggleHide = (v: boolean) => {
    setHide(v);
    try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* ignore */ }
  };
  return (
    <>
      <button type="button" className="btn helpbtn" onClick={() => setOpen(true)}>? How this works</button>
      {open ? (
        <div className="helpwrap" onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="helpbox" role="dialog" aria-modal="true" aria-labelledby="help-title">
            <button type="button" ref={closeBtn} className="helpx" aria-label="Close" onClick={() => setOpen(false)}>✕</button>
            <h2 id="help-title">Welcome to the Tulsa Shootout Cheat Sheet <span className="beta">BETA</span></h2>
            <p className="muted">Virtually everything here is in beta, so expect rough edges.</p>
            <dl>
              <dt>Driver pages</dt>
              <dd>Click any driver for his Shootout and Chili Bowl history: heats, qualifiers and mains.</dd>
              <dt>The board</dt>
              <dd>Each year shows his furthest main (<span className="chip so-a">A</span> green, <span className="chip so-lcq">LCQ</span> light green,{' '}
                <span className="chip so-b">B</span> yellow, <span className="chip so-c">C</span> gold, <span className="chip so-low">D</span> and lower red),
                his finish and start, his pool points under this year&rsquo;s rules, and that year&rsquo;s pool group.</dd>
              <dt>Runs like</dt>
              <dd>The group he rates like in that section, from every Shootout race, heats and qualifiers included. Lower is better:
                1.0 runs like a group 1 driver, under 1.0 even better. Luck evens out over time but not always, so use it as a guide, not gospel.</dd>
              <dt>Reliable / Bailer</dt>
              <dd>Most drivers who miss the qualifiers still run their main. Bailers often scratch instead, and reliable drivers have a track
                record of running it. An asterisk means a scratch came right after a DNF, so the car may have been done. Tap a badge for the history.</dd>
              <dt>Build my sheets <span className="muted">(free account)</span></dt>
              <dd>Cross drivers out, short-list them, and lock one per group. Make several sheets, see where you&rsquo;ve doubled up, and share
                a sheet privately by email. Tick &ldquo;can edit&rdquo; to pick together.</dd>
              <dt>Race notes</dt>
              <dd>Keep private notes on any driver from any race. They show on his page, and you can share them.</dd>
            </dl>
            <p className="helpfine">Your sheets and notes are private unless you share them. The builder is for your own reference: you still need to
              submit your entry to Corey Kneeshaw (<a href="https://x.com/CoreyKneeshaw" target="_blank" rel="noopener noreferrer">@CoreyKneeshaw</a> on X)
              to join the pool. This site isn&rsquo;t affiliated with the pool or the Tulsa Shootout. Results come from MyRacePass.</p>
            <div className="helpfoot">
              <label><input type="checkbox" checked={hide} onChange={e => toggleHide(e.target.checked)} /> Don&rsquo;t show this again</label>
              <button type="button" className="btn" onClick={() => setOpen(false)}>Got it</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
