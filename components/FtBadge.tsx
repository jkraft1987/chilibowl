'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** Reliable / Bailer badge that opens a small popout with the history on tap or click (hover tooltips don't work on phones).
 *  The popout is rendered at the top of the page (a portal) so the pinned driver column's rows can't paint over it. */
export function FtBadge({ badge, afterDnf, detail }: { badge: 'reliable' | 'bailer' | null; afterDnf: boolean; detail: string }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    const close = (e: Event) => { if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAt(null); };
    const gone = () => setAt(null);
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    window.addEventListener('scroll', gone, true); window.addEventListener('resize', gone);
    return () => {
      document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc);
      window.removeEventListener('scroll', gone, true); window.removeEventListener('resize', gone);
    };
  }, [at]);
  const toggle = () => {
    if (at) { setAt(null); return; }
    const r = btn.current!.getBoundingClientRect();
    setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - 300)), top: r.bottom + 6 });
  };
  const [head, ...rest] = detail.split('\n');
  return (
    <>
      <button type="button" ref={btn} className={`ftbadge${badge ? ` ${badge}` : ''}`} aria-expanded={!!at} onClick={toggle}
        aria-label={`${badge === 'reliable' ? 'Reliable' : badge === 'bailer' ? 'Bailer' : 'Scratched after a DNF'}: show history`}>
        {badge === 'reliable' ? 'Reliable' : badge === 'bailer' ? 'Bailer' : ''}{afterDnf ? '*' : ''}
      </button>
      {at ? createPortal(
        <div ref={pop} className="ftpop" role="dialog" style={{ left: at.left, top: at.top }}>
          <p className="fthead">{head}</p>
          <ul>{rest.filter(l => !l.startsWith('*')).map(l => <li key={l}>{l}</li>)}</ul>
          {rest.filter(l => l.startsWith('*')).map(l => <p key={l} className="ftnote">{l}</p>)}
        </div>, document.body
      ) : null}
    </>
  );
}
