'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { browserDb } from '@/lib/supabaseBrowser';

/** Masthead corner: Sign in, or the member's email with Sign out (and Members for admins). */
export function Account() {
  const db = browserDb();
  const [email, setEmail] = useState<string | null>(null);
  const [admin, setAdmin] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!db) return;
    const check = async () => {
      const { data: { user } } = await db.auth.getUser();
      setEmail(user?.email ?? null);
      setAdmin(user ? !!(await db.rpc('is_admin')).data : false);
      setReady(true);
    };
    check();
    const { data } = db.auth.onAuthStateChange(() => { setTimeout(check, 0); });   // deferred: Supabase calls inside this callback can deadlock
    return () => data.subscription.unsubscribe();
  }, [db]);
  if (!db || !ready) return <span className="account" />;
  if (!email) return <span className="account"><Link href="/login">Sign in</Link></span>;
  return (
    <span className="account">
      <Link href="/notes">Race notes</Link>
      {admin ? <Link href="/admin">Members</Link> : null}
      <span className="who" title={email}>{email}</span>
      <button type="button" className="link" onClick={async () => { await db.auth.signOut(); location.reload(); }}>Sign out</button>
    </span>
  );
}
