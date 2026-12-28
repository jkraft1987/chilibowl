'use client';
import Link from 'next/link';
import { useContext, useEffect, useRef, useState } from 'react';
import { COLORS, SheetCtx, useSheets, type Mark, type Sheet } from './SheetProvider';

const ICON: Record<Mark, string> = { out: '✕', short: '?', lock: '🔒' };
const LABEL: Record<Mark, string> = { out: 'Out', short: 'Short list', lock: 'Lock' };

// Row the pointer is over, for desktop shortcuts (X out, S short list, L lock, C clear).
let hovered: { section: string; group: string; driver: string } | null = null;

export function SheetTag({ s }: { s: Sheet }) {
  return <span className={`sheettag c-${s.color}`} title={s.name}>{s.tag}</span>;
}

/** The + icon and its menu, first cell of each driver row in build mode. */
function MarkCell({ section, group, driver, name }: { section: string; group: string; driver: string; name: string }) {
  const { markOf, setMark, active, canChange } = useSheets();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLTableCellElement>(null);
  const mark = markOf(section, driver);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const pick = (m: Mark | null) => { setOpen(false); setMark(section, group, driver, m); };
  return (
    <td className="mk" ref={ref}>
      <button type="button" className={`mkbtn${mark ? ` m-${mark}` : ''}`} disabled={!active || !canChange} aria-haspopup="menu" aria-expanded={open}
        title={canChange ? undefined : 'View only: shared with you without edit'}
        aria-label={`${name}: ${mark ? LABEL[mark] : 'not marked'}${canChange ? '. Change' : ''}`} onClick={() => setOpen(o => !o)}>
        {mark ? ICON[mark] : '+'}
      </button>
      {open ? (
        <span className="mkmenu" role="menu">
          {(['out', 'short', 'lock'] as Mark[]).map(m => (
            <button key={m} type="button" role="menuitem" className={`m-${m}${mark === m ? ' on' : ''}`} onClick={() => pick(m)}>
              <span aria-hidden>{ICON[m]}</span> {LABEL[m]}</button>
          ))}
          {mark ? <button type="button" role="menuitem" className="clear" onClick={() => pick(null)}>Clear</button> : null}
        </span>
      ) : null}
    </td>
  );
}

/** Tags for the other sheets a driver is locked on, shown after his name (build mode only). */
/** Other sheets that lock this driver in this same section (a driver can sit in several Shootout sections). */
export function ElsewhereTags({ section, driver }: { section: string; driver: string }) {
  const s = useContext(SheetCtx);
  const others = s?.active ? s.elsewhere(section, driver) : [];
  if (!others.length) return null;
  return <span className="elsewhere" title={`Locked on ${others.map(o => o.name).join(', ')}`}>{others.map(o => <SheetTag key={o.id} s={o} />)}</span>;
}

/** A driver row: grays out when he's out or someone else is locked in his group, highlights when short-listed or locked. */
export function PickRow({ build, section, group, driver, name, children }:
  { build: boolean; section: string; group: string; driver: string; name: string; children: React.ReactNode }) {
  const s = useSheets();
  if (!build || !s?.active) return <tr>{build ? <td className="mk" /> : null}{children}</tr>;
  const mark = s.markOf(section, driver);
  const lock = s.lockedIn(section, group);
  const cls = mark === 'lock' ? 'is-lock' : lock ? 'is-dim' : mark === 'out' ? 'is-out' : mark === 'short' ? 'is-short' : '';
  if (s.hideOut && mark === 'out') return null;
  return (
    <tr className={cls} onMouseEnter={() => { hovered = { section, group, driver }; }} onMouseLeave={() => { hovered = null; }}>
      <MarkCell section={section} group={group} driver={driver} name={name} />
      {children}
    </tr>
  );
}

/** Group header: shows who's locked in this group on the active sheet. */
export function GroupRow({ build, section, group, title, cols, names }:
  { build: boolean; section: string; group: string; title: string; cols: number; names: Record<string, string> }) {
  const s = useSheets();
  const lock = build && s?.active ? s.lockedIn(section, group) : null;
  return <tr className="grouprow"><th colSpan={cols} scope="colgroup">{title}
    {lock ? <span className="lockedname"> · 🔒 {names[lock] ?? 'locked'}</span> : null}</th></tr>;
}

/** Above the board in build mode: sign-in / premium notice, or the sheet switcher and tools. */
export function BuildBar({ sheetsHref, exitHref }: { sheetsHref: string; exitHref: string }) {
  const s = useSheets();
  const [editing, setEditing] = useState<'new' | 'rename' | null>(null);
  const [name, setName] = useState(''); const [tag, setTag] = useState(''); const [color, setColor] = useState('blue');
  const [sharing, setSharing] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (!hovered || !s?.active || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      const m = ({ x: 'out', s: 'short', l: 'lock', c: null } as Record<string, Mark | null>)[e.key.toLowerCase()];
      if (m === undefined) return;
      e.preventDefault(); s.setMark(hovered.section, hovered.group, hovered.driver, m);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [s]);
  if (!s.ready) return <div className="buildbar"><span className="muted">Loading your sheets…</span></div>;
  if (!s.configured) return <div className="buildbar"><span className="muted">Accounts aren&rsquo;t set up on this site yet.</span></div>;
  if (!s.user) return <div className="buildbar"><span>The sheet builder is a premium feature. <Link href={`/login?next=${encodeURIComponent(exitHref + (exitHref.includes('?') ? '&' : '?') + 'build=1')}`}>Sign in</Link> to build your picks.</span> <Link href={exitHref} className="muted">Close</Link></div>;
  if (!s.premium) return <div className="buildbar"><span>The sheet builder is a premium feature, and {s.user.email} doesn&rsquo;t have premium access yet.</span> <Link href={exitHref} className="muted">Close</Link></div>;

  const start = (mode: 'new' | 'rename') => {
    setEditing(mode);
    setName(mode === 'rename' ? s.active?.name ?? '' : `Sheet ${s.sheets.length + 1}`);
    setTag(mode === 'rename' ? s.active?.tag ?? '' : String(s.sheets.length + 1));
    setColor(mode === 'rename' ? s.active?.color ?? 'blue' : s.freeColor());
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim().slice(0, 40), t = tag.trim().slice(0, 4) || n.slice(0, 2).toUpperCase();
    if (!n) return;
    if (editing === 'new') await s.createSheet(n, t, color); else if (s.active) await s.renameSheet(s.active.id, n, t, color);
    setEditing(null);
  };
  return (
    <div className="buildbar">
      <div className="sheetswitch" role="tablist" aria-label="Your sheets">
        {s.sheets.map(sh => (
          <button key={sh.id} type="button" role="tab" aria-selected={sh.id === s.active?.id}
            className={sh.id === s.active?.id ? 'on' : undefined} onClick={() => s.setActive(sh.id)}>
            <SheetTag s={sh} /> {sh.name}
            {!sh.owned ? <span className="sharedmark" title={`Shared by ${sh.sharedBy} (${sh.canEdit ? 'can edit' : 'view only'})`}>shared</span> : null}</button>
        ))}
        <button type="button" className="add" onClick={() => start('new')}>+ New sheet</button>
      </div>
      {editing ? (
        <form className="sheetform" onSubmit={submit}>
          <label>Name <input value={name} onChange={e => setName(e.target.value)} maxLength={40} autoFocus /></label>
          <label>Tag <input value={tag} onChange={e => setTag(e.target.value)} maxLength={4} size={4} /></label>
          <span className="swatches" role="radiogroup" aria-label="Tag color">
            {COLORS.map(c => {
              const taken = s.sheets.filter(x => x.color === c && !(editing === 'rename' && x.id === s.active?.id));
              return <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c}
                title={taken.length ? `${c} (also ${taken.map(x => x.name).join(', ')})` : c}
                className={`swatch c-${c}${color === c ? ' on' : ''}${taken.length ? ' taken' : ''}`} onClick={() => setColor(c)} />;
            })}
          </span>
          <button type="submit">{editing === 'new' ? 'Create' : 'Save'}</button>
          <button type="button" className="muted" onClick={() => setEditing(null)}>Cancel</button>
        </form>
      ) : s.active ? (
        <div className="sheettools">
          <label className="toggle"><input type="checkbox" checked={s.hideOut} onChange={e => s.setHideOut(e.target.checked)} /> Hide drivers marked out</label>
          {s.active.owned ? <>
            {s.sharingReady ? <button type="button" className="link" onClick={() => setSharing(v => !v)}>
              Share{s.sharesOf(s.active.id).length ? ` (${s.sharesOf(s.active.id).length})` : ''}</button> : null}
            <button type="button" className="link" onClick={() => start('rename')}>Edit name &amp; color</button>
            <button type="button" className="link danger" onClick={() => { if (confirm(`Delete “${s.active!.name}” and all its marks?`)) s.deleteSheet(s.active!.id); }}>Delete</button>
          </> : <>
            <span className="muted">Shared by {s.active.sharedBy} · {s.active.canEdit ? 'you can edit' : 'view only'}</span>
            <button type="button" className="link danger" onClick={() => { if (confirm(`Remove “${s.active!.name}” from your sheets? ${s.active!.sharedBy} can share it again.`)) s.leave(s.active!.id); }}>Leave</button>
          </>}
          <Link href={sheetsHref}>My sheets summary</Link>
          <Link href={exitHref} className="muted">Done</Link>
        </div>
      ) : <p className="muted">Create your first sheet to start marking drivers.</p>}
      {sharing && s.active?.owned ? <SharePanel sheet={s.active} /> : null}
      {s.error ? <p className="err" role="alert">{s.error}</p> : null}
      {s.active ? <p className="hint">Tap + on a driver: ✕ out, ? short list, 🔒 lock (one per group). Colored tags show the other sheets he&rsquo;s locked on. On a computer, hover a row and press X, S, L or C.</p> : null}
    </div>
  );
}

/** Who the active sheet is shared with: add an email (view or edit), change it, or remove it. */
function SharePanel({ sheet }: { sheet: Sheet }) {
  const s = useSheets();
  const [email, setEmail] = useState(''); const [edit, setEdit] = useState(false);
  const list = s.sharesOf(sheet.id);
  return (
    <div className="sharepanel">
      <p className="hint">Share <strong>{sheet.name}</strong> with another member (they need premium too). They&rsquo;ll see it in their builder,
        and its locks count in their tags and exposure. With edit they can change its marks; only you can rename or delete it.</p>
      {list.length ? <ul className="sharelist">{list.map(x => (
        <li key={x.email}><span>{x.email}</span>
          <select value={x.can_edit ? 'edit' : 'view'} onChange={e => s.share(sheet.id, x.email, e.target.value === 'edit')} aria-label={`Access for ${x.email}`}>
            <option value="view">Can view</option><option value="edit">Can edit</option></select>
          <button type="button" className="link danger" onClick={() => s.unshare(sheet.id, x.email)}>Remove</button></li>
      ))}</ul> : null}
      <form className="sheetform" onSubmit={async e => { e.preventDefault(); if (await s.share(sheet.id, email, edit)) { setEmail(''); setEdit(false); } }}>
        <label>Email <input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label className="toggle"><input type="checkbox" checked={edit} onChange={e => setEdit(e.target.checked)} /> Can edit</label>
        <button type="submit">Share</button>
      </form>
    </div>
  );
}
