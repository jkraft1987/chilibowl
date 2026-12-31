'use client';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import type { Standing } from '@/lib/standings';

export function StandingsTable({ rows, sections }: { rows: Standing[]; sections: { key: string; short: string }[] }) {
  const [q, setQ] = useState(''); const [open, setOpen] = useState<string | null>(null);
  const shown = q ? rows.filter(r => r.entrant.toLowerCase().includes(q.toLowerCase())) : rows;
  return (
    <>
      <input className="search" type="search" placeholder="Find an entry…" value={q} onChange={e => setQ(e.target.value)} aria-label="Find an entry" />
      <div className="scroller"><table className="sheet compact standings">
        <thead><tr><th className="num">#</th><th>Entry</th><th className="num">Total</th>{sections.map(s => <th key={s.key} className="num">{s.short}</th>)}</tr></thead>
        <tbody>
          {shown.map(r => (
            <Fragment key={r.entrant}>
              <tr className={open === r.entrant ? 'open' : undefined} onClick={() => setOpen(open === r.entrant ? null : r.entrant)} style={{ cursor: 'pointer' }}>
                <td className="num">{r.rank}</td><td>{r.entrant}</td><td className="num"><b>{r.total}</b></td>
                {sections.map(s => <td key={s.key} className="num">{r.bySection[s.key] ?? 0}</td>)}
              </tr>
              {open === r.entrant ? (
                <tr className="detail"><td /><td colSpan={2 + sections.length}>
                  <div className="pickgrid">
                    {sections.map(s => (
                      <div key={s.key}><b>{s.short}</b>
                        {r.picks.filter(p => p.section === s.key).map(p => (
                          <div key={p.group} className="pickline"><span className="muted">G{p.group}</span> <Link href={`/driver/${p.driver}?tab=shootout`}>{p.name}</Link> <span className="num">{p.points}</span></div>
                        ))}
                      </div>
                    ))}
                  </div>
                  {r.tiebreaker ? <p className="muted">Tiebreaker: {r.tiebreaker}</p> : null}
                </td></tr>
              ) : null}
            </Fragment>
          ))}
        </tbody>
      </table></div>
    </>
  );
}
