'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { browserDb } from '@/lib/supabaseBrowser';

export type Mark = 'out' | 'short' | 'lock';
export type Sheet = { id: string; name: string; tag: string; color: string; sort: number };
type MarkRow = { sheet_id: string; section: string; group_key: string; driver_id: string; mark: Mark };

export const COLORS = ['blue', 'orange', 'purple', 'teal', 'pink', 'olive'];

type Ctx = {
  ready: boolean; configured: boolean; user: User | null; premium: boolean;
  sheets: Sheet[]; active: Sheet | null; setActive: (id: string) => void;
  markOf: (section: string, driver: string) => Mark | null;
  lockedIn: (section: string, group: string) => string | null;        // driver locked in that group on the active sheet
  elsewhere: (driver: string) => Sheet[];                              // other sheets that have him locked (any section)
  setMark: (section: string, group: string, driver: string, mark: Mark | null) => Promise<void>;
  createSheet: (name: string, tag: string) => Promise<void>;
  renameSheet: (id: string, name: string, tag: string) => Promise<void>;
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

  const load = useCallback(async () => {
    if (!db) return;
    const { data: { user: u } } = await db.auth.getUser();
    setUser(u);
    if (!u) { setPremium(false); setSheets([]); setMarks([]); setReady(true); return; }
    const { data: p } = await db.rpc('is_premium');
    setPremium(!!p);
    if (!p) { setReady(true); return; }
    const { data: sh, error: e1 } = await db.from('pick_sheets').select('id,name,tag,color,sort')
      .eq('pool', pool).eq('year', year).order('sort').order('created_at');
    if (e1) { setError(e1.message); setReady(true); return; }
    const list = (sh ?? []) as Sheet[];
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
        const s = other.get(m.driver_id) ?? new Set(); s.add(m.sheet_id); other.set(m.driver_id, s);
      }
    }
    return { mine, locks, other };
  }, [marks, activeId]);

  const setMark = async (section: string, group: string, driver: string, mark: Mark | null) => {
    if (!db || !active) return;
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

  const createSheet = async (name: string, tag: string) => {
    if (!db) return;
    const color = COLORS[sheets.length % COLORS.length];
    const { data, error: e } = await db.from('pick_sheets').insert({ pool, year, name, tag, color, sort: sheets.length })
      .select('id,name,tag,color,sort').single();
    if (e) { setError(e.message); return; }
    setSheets([...sheets, data as Sheet]); setActive((data as Sheet).id);
  };
  const renameSheet = async (id: string, name: string, tag: string) => {
    if (!db) return;
    const { error: e } = await db.from('pick_sheets').update({ name, tag }).eq('id', id);
    if (e) { setError(e.message); return; }
    setSheets(sheets.map(s => (s.id === id ? { ...s, name, tag } : s)));
  };
  const deleteSheet = async (id: string) => {
    if (!db) return;
    const { error: e } = await db.from('pick_sheets').delete().eq('id', id);
    if (e) { setError(e.message); return; }
    const rest = sheets.filter(s => s.id !== id);
    setSheets(rest); setMarks(marks.filter(m => m.sheet_id !== id));
    if (activeId === id) setActive(rest[0]?.id ?? '');
  };

  const value: Ctx = {
    ready, configured: !!db, user, premium, sheets, active, setActive,
    markOf: (section, driver) => index.mine.get(key(section, driver))?.mark ?? null,
    lockedIn: (section, group) => index.locks.get(`${section}|${group}`) ?? null,
    elsewhere: driver => sheets.filter(s => index.other.get(driver)?.has(s.id)),
    setMark, createSheet, renameSheet, deleteSheet, hideOut, setHideOut, error, allMarks: marks,
  };
  return <SheetCtx.Provider value={value}>{children}</SheetCtx.Provider>;
}
