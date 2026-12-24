'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useSheets, type Sheet } from '@/components/builder/SheetProvider';
import { SheetTag } from '@/components/builder/Builder';

type Pick = { section: string; group: string; driver: string; name: string };
type Section = { key: string; name: string; groups: string[] };

export function SheetsSummary({ sections, picks }: { sections: Section[]; picks: Pick[] }) {
  const s = useSheets();
  const [copied, setCopied] = useState<string | null>(null);
  if (!s.ready) return <p className="muted">Loading your sheets…</p>;
  if (!s.user) return <p className="lede"><Link href="/login?next=/shootout/sheets">Sign in</Link> to see your sheets.</p>;
  if (!s.premium) return <p className="lede">The sheet builder is a premium feature, and {s.user.email} doesn&rsquo;t have access yet.</p>;
  if (!s.sheets.length) return <p className="lede">No sheets yet. <Link href="/shootout?build=1">Start one in the builder.</Link></p>;

  const name = (d: string) => picks.find(p => p.driver === d)?.name ?? '?';
  const lockOf = (sheet: string, section: string, group: string) =>
    s.allMarks.find(m => m.sheet_id === sheet && m.section === section && m.group_key === group && m.mark === 'lock')?.driver_id ?? null;
  const total = sections.reduce((n, x) => n + x.groups.length, 0);

  // Exposure: every locked driver, with the sheets that have him (any section).
  const exposure = new Map<string, Set<string>>();
  for (const m of s.allMarks) if (m.mark === 'lock') { const e = exposure.get(m.driver_id) ?? new Set(); e.add(m.sheet_id); exposure.set(m.driver_id, e); }
  const exp = [...exposure.entries()].sort((a, b) => b[1].size - a[1].size || name(a[0]).localeCompare(name(b[0])));

  // Pool rule: multiple entries must differ by at least one pick in groups 1-3 and in groups 4-6 (checked per section).
  const warnings: string[] = [];
  for (let i = 0; i < s.sheets.length; i++) for (let j = i + 1; j < s.sheets.length; j++) {
    const a = s.sheets[i], b = s.sheets[j];
    for (const sec of sections) for (const [lo, hi] of [[1, 3], [4, 6]]) {
      const gs = sec.groups.filter(g => Number(g) >= lo && Number(g) <= hi);
      const la = gs.map(g => lockOf(a.id, sec.key, g)), lb = gs.map(g => lockOf(b.id, sec.key, g));
      if (gs.length && la.every(Boolean) && la.every((d, k) => d === lb[k]))
        warnings.push(`${a.name} and ${b.name} have the same ${sec.name} picks in groups ${lo}–${hi}.`);
    }
  }

  const copy = async (sh: Sheet) => {
    const lines = sections.flatMap(sec => sec.groups.map(g => `${sec.name} group ${g}: ${lockOf(sh.id, sec.key, g) ? name(lockOf(sh.id, sec.key, g)!) : '(open)'}`));
    try { await navigator.clipboard.writeText(`${sh.name}\n${lines.join('\n')}`); setCopied(sh.id); } catch { setCopied(null); }
  };

  return (
    <>
      <p className="lede">Your locks on every sheet, in the order of the entry form. Open groups are flagged.</p>
      {warnings.length ? <div className="warnbox" role="alert"><strong>Pool rule:</strong> multiple entries must differ by at least one pick in groups 1–3 and in groups 4–6.
        <ul>{warnings.map(w => <li key={w}>{w}</li>)}</ul></div> : null}
      {s.sheets.map(sh => {
        const locked = sections.reduce((n, sec) => n + sec.groups.filter(g => lockOf(sh.id, sec.key, g)).length, 0);
        return (
          <section key={sh.id} className="sec">
            <h2><SheetTag s={sh} /> {sh.name} <span className="muted small">{locked} of {total} locked{sh.owned ? '' : ` · shared by ${sh.sharedBy}`}</span></h2>
            <p><button type="button" className="link" onClick={() => copy(sh)}>{copied === sh.id ? 'Copied' : 'Copy picks as text'}</button>
              {' · '}<Link href="/shootout?build=1" onClick={() => s.setActive(sh.id)}>Edit in the builder</Link></p>
            <div className="scroller-lite">
              <table className="sheet compact summary">
                <thead><tr><th>Section</th>{[1, 2, 3, 4, 5, 6].map(g => <th key={g}>Group {g}</th>)}</tr></thead>
                <tbody>
                  {sections.map(sec => (
                    <tr key={sec.key}>
                      <th scope="row">{sec.name}</th>
                      {[1, 2, 3, 4, 5, 6].map(g => {
                        const has = sec.groups.includes(String(g));
                        const d = has ? lockOf(sh.id, sec.key, String(g)) : null;
                        return <td key={g} className={has && !d ? 'open' : undefined}>{!has ? '' : d ? name(d) : 'Open'}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      {exp.length ? (
        <section className="sec">
          <h2>Exposure</h2>
          <p className="lede">How many of your sheets each locked driver is on.</p>
          <table className="sheet compact">
            <thead><tr><th>Driver</th><th className="num">Sheets</th><th>On</th></tr></thead>
            <tbody>{exp.map(([d, set]) => (
              <tr key={d}><td>{name(d)}</td><td className="num">{set.size} of {s.sheets.length}</td>
                <td>{s.sheets.filter(x => set.has(x.id)).map(x => <SheetTag key={x.id} s={x} />)}</td></tr>
            ))}</tbody>
          </table>
        </section>
      ) : null}
    </>
  );
}
