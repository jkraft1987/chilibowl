'use client';
import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { browserDb } from '@/lib/supabaseBrowser';

export type Note = {
  id: string; user_id: string; author_email: string; event: 'chilibowl' | 'shootout';
  race_id: string; driver_id: string; body: string; created_at: string; updated_at: string;
};

/** The signed-in member's notes (his own plus any shared with him) for one race or one driver. */
export function useNotes(filter: { race?: string; driver?: string }) {
  const db = browserDb();
  const [ready, setReady] = useState(!db);
  const [user, setUser] = useState<User | null>(null);
  const [premium, setPremium] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { race, driver } = filter;

  const load = useCallback(async () => {
    if (!db) return;
    const { data: { user: u } } = await db.auth.getUser();
    setUser(u);
    if (!u) { setReady(true); return; }
    const p = !!(await db.rpc('is_premium')).data;
    setPremium(p);
    if (!p) { setReady(true); return; }
    let q = db.from('race_notes').select('*').order('created_at');
    if (race) q = q.eq('race_id', race);
    if (driver) q = q.eq('driver_id', driver);
    const { data, error: e } = await q;
    if (e && !/does not exist|Could not find|PGRST205/i.test(e.message)) setError(e.message);
    setNotes((data ?? []) as Note[]);
    setReady(true);
  }, [db, race, driver]);

  useEffect(() => {
    if (!db) return;
    const { data } = db.auth.onAuthStateChange((ev) => { if (ev === 'INITIAL_SESSION' || ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') setTimeout(load, 0); });
    return () => data.subscription.unsubscribe();
  }, [db, load]);

  const add = async (event: Note['event'], raceId: string, driverId: string, body: string) => {
    if (!db) return false;
    const { data, error: e } = await db.from('race_notes').insert({ event, race_id: raceId, driver_id: driverId, body }).select('*').single();
    if (e) { setError(e.message); return false; }
    setNotes(n => [...n, data as Note]); return true;
  };
  const update = async (id: string, body: string) => {
    if (!db) return false;
    const { error: e } = await db.from('race_notes').update({ body, updated_at: new Date().toISOString() }).eq('id', id);
    if (e) { setError(e.message); return false; }
    setNotes(n => n.map(x => (x.id === id ? { ...x, body } : x))); return true;
  };
  const remove = async (id: string) => {
    if (!db) return;
    const { error: e } = await db.from('race_notes').delete().eq('id', id);
    if (e) { setError(e.message); return; }
    setNotes(n => n.filter(x => x.id !== id));
  };
  return { ready, configured: !!db, user, premium, notes, error, add, update, remove, mine: (n: Note) => n.user_id === user?.id };
}
