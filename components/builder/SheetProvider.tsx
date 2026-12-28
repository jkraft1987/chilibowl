'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { browserDb } from '@/lib/supabaseBrowser';

export type Mark = 'out' | 'short' | 'lock';
export type Sheet = { id: string; name: string; tag: string; color: string; sort: number;
  owned: boolean; canEdit: boolean; sharedBy?: string };       // shared sheets: someone else's, shown to me
export type Share = { sheet_id: string; email: string; can_edit: boolean };
type MarkRow = { sheet_id: string; section: string; group_key: string; driver_id: string; mark: Mark };

export const COLORS = ['blue', 'orange', 'purple', 'teal', 'pink', 'olive'];

type Ctx = {
  ready: boolean; configured: boolean; user: User | null; premium: boolean;
  sheets: Sheet[]; active: Sheet | null; setActive: (id: string) => void;
  canChange: boolean;                                                  // the active sheet is mine, or shared to me with edit
  sharesOf: (sheet: string) => Share[];                                // who my sheet is shared with
  share: (sheet: string, email: string, canEdit: boolean) => Promise<boolean>;
  unshare: (sheet: string, email: string) => Promise<void>;
  leave: (sheet: string) => Promise<void>;
  sharingReady: boolean;                                               // false until the sharing migration (0017) has run
  markOf: (section: string, driver: string) => Mark | null;
  lockedIn: (section: string, group: string) => string | null;        // driver locked in that group on the active sheet
  elsewhere: (section: string, driver: string) => Sheet[];             // other sheets that have him locked in this section
  setMark: (section: string, group: string, driver: string, mark: Mark | null) => Promise<void>;
  createSheet: (name: string, tag: string, color: string) => Promise<void>;
  renameSheet: (id: string, name: string, tag: string, color: string) => Promise<void>;
  freeColor: () => string;                                               // a color no visible sheet (yours or shared) uses yet
  deleteSheet: (id: string) => Promise<void>;
  hideOut: boolean; setHideOut: (v: boolean) => void;
  error: string | null;
  allMarks: MarkRow[];
};
export const SheetCtx = createContext<Ctx | null>(null);
export const useSheets = () => useContext(SheetCtx)!;

const STORE = 'cb-active-sheet';
const key = (section: string, driver: string) => `${section}|${driver}`;

export function SheetProvider({ pool, year, children }: { pool: 'shootout' | 'chilibowl'; year: number; children: React.ReactNode }) {
  const db = browserDb();
  const [ready, setReady] = useState(!db);          // no accounts configured: nothing to load
  const [user, setUser] = useState<User | null>(null);
  const [premium, setPremium] = useState(false);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [marks, setMarks] = useState<MarkRow[]>([]);
  const [hideOut, setHideOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shares, setShares] = useState<Share[]>([]);
  const [sharingReady, setSharingReady] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    const { data: { user: u } } = await db.auth.getUser();
    setUser(u);
    if (!u) { setPremium(false); setSheets([]); setMarks([]); setReady(true); return; }
    const { data: p } = await db.rpc('is_premium');
    setPremium(!!p);
    if (!p) { setReady(true); return; }
    const cols = 'id,name,tag,color,sort,user_id';
    const { data: sh, error: e1 } = await db.from('pick_sheets').select(cols)
      .eq('pool', pool).eq('year', year).order('sort').order('created_at');
    if (e1) { setError(e1.message); setReady(true); return; }
    const rows = (sh ?? []) as (Omit<Sheet, 'owned' | 'canEdit'> & { user_id: string })[];
    const mineList: Sheet[] = rows.filter(r => r.user_id === u.id).map(r => ({ ...r, owned: true, canEdit: true }));
    // Sheets other members shared with me (skipped quietly until the sharing migration has run).
    let sharedList: Sheet[] = [], ownerShares: Share[] = [];
    const me = (u.email ?? '').toLowerCase();
    const { data: sx, error: e3 } = await db.from('pick_sheet_shares').select('sheet_id,email,can_edit,shared_by');
    setSharingReady(!e3);
    if (!e3) {
      const all = (sx ?? []) as (Share & { shared_by: string })[];
      ownerShares = all.filter(x => x.email !== me);
      const toMe = new Map(all.filter(x => x.email === me).map(x => [x.sheet_id, x]));
      sharedList = rows.filter(r => r.user_id !== u.id && toMe.has(r.id)).map(r => ({ ...r, owned: false,
        canEdit: toMe.get(r.id)!.can_edit, sharedBy: toMe.get(r.id)!.shared_by }));
    }
    setShares(ownerShares);
    const list = [...mineList, ...sharedList];
    setSheets(list);
    const ids = list.map(s => s.id);
    if (ids.length) {
      const { data: mk, error: e2 } = await db.from('pick_marks').select('sheet_id,section,group_key,driver_id,mark').in('sheet_id', ids);
      if (e2) setError(e2.message);
      setMarks((mk ?? []) as MarkRow[]);
    } else setMarks([]);
    let saved: string | null = null;
    try { saved = localStorage.getItem(`${STORE}-${pool}-${year}`); } catch { /* storage unavailable */ }
    setActiveId(list.find(s => s.id === saved)?.id ?? list[0]?.id ?? null);
    setReady(true);
  }, [db, pool, year]);

  useEffect(() => {
    if (!db) return;
    // INITIAL_SESSION fires right after subscribing, so this also does the first load.
    const { data } = db.auth.onAuthStateChange((ev) => { if (ev === 'INITIAL_SESSION' || ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') setTimeout(load, 0); });   // deferred: Supabase calls inside this callback can deadlock
    return () => data.subscription.unsubscribe();
  }, [db, load]);

  const setActive = (id: string) => {
    setActiveId(id);
    try { localStorage.setItem(`${STORE}-${pool}-${year}`, id); } catch { /* storage unavailable */ }
  };

  const active = sheets.find(s => s.id === activeId) ?? null;
  const index = useMemo(() => {
    const mine = new Map<string, MarkRow>(), locks = new Map<string, string>(), other = new Map<string, Set<string>>();
    for (const m of marks) {
      if (m.sheet_id === activeId) {
        mine.set(key(m.section, m.driver_id), m);
        if (m.mark === 'lock') locks.set(`${m.section}|${m.group_key}`, m.driver_id);
      } else if (m.mark === 'lock') {
        const k = key(m.section, m.driver_id), s = other.get(k) ?? new Set(); s.add(m.sheet_id); other.set(k, s);
      }
    }
    return { mine, locks, other };
  }, [marks, activeId]);

  const canChange = !!active && (active.owned || active.canEdit);
  const setMark = async (section: string, group: string, driver: string, mark: Mark | null) => {
    if (!db || !active || !canChange) return;
    setError(null);
    const before = marks;
    let next = marks.filter(m => !(m.sheet_id === active.id && m.section === section && m.driver_id === driver));
    const writes: (() => PromiseLike<{ error: { message: string } | null }>)[] = [];
    if (mark === 'lock') {
      // One lock per group: the previous pick drops back to the short list.
      const prev = next.find(m => m.sheet_id === active.id && m.section === section && m.group_key === group && m.mark === 'lock');
      if (prev) {
        next = next.map(m => (m === prev ? { ...m, mark: 'short' as Mark } : m));
        writes.push(() => db.from('pick_marks').update({ mark: 'short', updated_at: new Date().toISOString() })
          .eq('sheet_id', active.id).eq('section', section).eq('driver_id', prev.driver_id));
      }
    }
    if (mark) {
      next = [...next, { sheet_id: active.id, section, group_key: group, driver_id: driver, mark }];
      writes.push(() => db.from('pick_marks').upsert({ sheet_id: active.id, section, group_key: group, driver_id: driver, mark,
        updated_at: new Date().toISOString() }, { onConflict: 'sheet_id,section,driver_id' }));
    } else {
      writes.push(() => db.from('pick_marks').delete().eq('sheet_id', active.id).eq('section', section).eq('driver_id', driver));
    }
    setMarks(next);
    for (const w of writes) {
      const { error: e } = await w();
      if (e) { setMarks(before); setError(`Couldn't save: ${e.message}`); return; }
    }
  };

  const freeColor = () => COLORS.find(c => !sheets.some(x => x.color === c)) ?? COLORS[sheets.length % COLORS.length];
  const createSheet = async (name: string, tag: string, color: string) => {
    if (!db) return;
    const n = sheets.filter(x => x.owned).length;
    const { data, error: e } = await db.from('pick_sheets').insert({ pool, year, name, tag, color, sort: n })
      .select('id,name,tag,color,sort').single();
    if (e) { setError(e.message); return; }
    const made = { ...(data as Sheet), owned: true, canEdit: true };
    setSheets([...sheets.filter(x => x.owned), made, ...sheets.filter(x => !x.owned)]); setActive(made.id);
  };
  const renameSheet = async (id: string, name: string, tag: string, color: string) => {
    if (!db) return;
    const { error: e } = await db.from('pick_sheets').update({ name, tag, color }).eq('id', id);
    if (e) { setError(e.message); return; }
    setSheets(sheets.map(s => (s.id === id ? { ...s, name, tag, color } : s)));
  };
  const deleteSheet = async (id: string) => {
    if (!db) return;
    const { error: e } = await db.from('pick_sheets').delete().eq('id', id);
    if (e) { setError(e.message); return; }
    const rest = sheets.filter(s => s.id !== id);
    setSheets(rest); setMarks(marks.filter(m => m.sheet_id !== id));
    if (activeId === id) setActive(rest[0]?.id ?? '');
  };

  const share = async (sheet: string, email: string, canEdit: boolean) => {
    if (!db) return false;
    const em = email.trim().toLowerCase();
    if (!em || em === (user?.email ?? '').toLowerCase()) { setError('Enter someone else’s email.'); return false; }
    const { error: e } = await db.from('pick_sheet_shares').upsert({ sheet_id: sheet, email: em, can_edit: canEdit }, { onConflict: 'sheet_id,email' });
    if (e) { setError(e.message); return false; }
    setShares([...shares.filter(x => !(x.sheet_id === sheet && x.email === em)), { sheet_id: sheet, email: em, can_edit: canEdit }]);
    return true;
  };
  const unshare = async (sheet: string, email: string) => {
    if (!db) return;
    const { error: e } = await db.from('pick_sheet_shares').delete().eq('sheet_id', sheet).eq('email', email);
    if (e) { setError(e.message); return; }
    setShares(shares.filter(x => !(x.sheet_id === sheet && x.email === email)));
  };
  const leave = async (sheet: string) => {
    if (!db || !user?.email) return;
    const { error: e } = await db.from('pick_sheet_shares').delete().eq('sheet_id', sheet).eq('email', user.email.toLowerCase());
    if (e) { setError(e.message); return; }
    const rest = sheets.filter(x => x.id !== sheet);
    setSheets(rest); setMarks(marks.filter(m => m.sheet_id !== sheet));
    if (activeId === sheet) setActive(rest[0]?.id ?? '');
  };

  const value: Ctx = {
    ready, configured: !!db, user, premium, sheets, active, setActive,
    canChange, sharesOf: sheet => shares.filter(x => x.sheet_id === sheet), share, unshare, leave, sharingReady,
    markOf: (section, driver) => index.mine.get(key(section, driver))?.mark ?? null,
    lockedIn: (section, group) => index.locks.get(`${section}|${group}`) ?? null,
    elsewhere: (section, driver) => sheets.filter(s => index.other.get(key(section, driver))?.has(s.id)),
    setMark, createSheet, renameSheet, freeColor, deleteSheet, hideOut, setHideOut, error, allMarks: marks,
  };
  return <SheetCtx.Provider value={value}>{children}</SheetCtx.Provider>;
}
