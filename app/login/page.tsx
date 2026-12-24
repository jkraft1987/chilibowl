'use client';
import { useState } from 'react';
import { browserDb } from '@/lib/supabaseBrowser';

export default function Login() {
  const db = browserDb();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const next = () => { const n = new URLSearchParams(location.search).get('next'); return n && n.startsWith('/') ? n : '/'; };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!db) return;
    setBusy(true); setMsg(null);
    const r = mode === 'in' ? await db.auth.signInWithPassword({ email, password }) : await db.auth.signUp({ email, password });
    setBusy(false);
    if (r.error) { setMsg(r.error.message); return; }
    if (!r.data.session) { setMsg('Account created. Check your email to confirm it, then sign in.'); setMode('in'); return; }
    location.href = next();
  };
  return (
    <div className="page narrow">
      <h1 className="title">{mode === 'in' ? 'Sign in' : 'Create an account'}</h1>
      {!db ? <p className="lede">Accounts aren&rsquo;t set up on this site yet.</p> : (
        <form className="authform" onSubmit={submit}>
          <label>Email <input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
          <label>Password <input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required minLength={6}
            value={password} onChange={e => setPassword(e.target.value)} /></label>
          <button type="submit" className="btn" disabled={busy}>{busy ? '…' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
          {msg ? <p className="err" role="alert">{msg}</p> : null}
          <p className="muted">
            {mode === 'in' ? <>New here? <button type="button" className="link" onClick={() => { setMode('up'); setMsg(null); }}>Create an account</button></>
              : <>Have an account? <button type="button" className="link" onClick={() => { setMode('in'); setMsg(null); }}>Sign in</button></>}
          </p>
          <p className="muted">Premium features (the sheet builder) turn on once your email has access.</p>
        </form>
      )}
    </div>
  );
}
