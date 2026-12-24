'use client';
import { useState } from 'react';
import type { Note } from './useNotes';

/** One note: text, author when it's someone else's, edit and delete for your own. */
export function NoteItem({ note, mine, onSave, onDelete, context }:
  { note: Note; mine: boolean; onSave: (body: string) => Promise<boolean>; onDelete: () => void; context?: React.ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(note.body);
  if (editing) return (
    <div className="note editing">
      <NoteForm initial={note.body} onCancel={() => setEditing(false)} onSave={async b => { if (await onSave(b)) { setEditing(false); setBody(b); return true; } return false; }} />
    </div>
  );
  return (
    <div className={`note${mine ? '' : ' theirs'}`}>
      {context ? <div className="notectx">{context}</div> : null}
      <p className="notebody">{body}</p>
      <div className="notemeta">
        {!mine ? <span>{note.author_email}</span> : null}
        <span>{new Date(note.created_at).toLocaleDateString()}</span>
        {mine ? <>
          <button type="button" className="link" onClick={() => setEditing(true)}>Edit</button>
          <button type="button" className="link danger" onClick={() => { if (confirm('Delete this note?')) onDelete(); }}>Delete</button>
        </> : null}
      </div>
    </div>
  );
}

export function NoteForm({ initial = '', onSave, onCancel }: { initial?: string; onSave: (body: string) => Promise<boolean>; onCancel: () => void }) {
  const [body, setBody] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <form className="noteform" onSubmit={async e => { e.preventDefault(); const b = body.trim(); if (!b) return; setBusy(true); const ok = await onSave(b); setBusy(false); if (ok && !initial) setBody(''); }}>
      <textarea value={body} onChange={e => setBody(e.target.value)} rows={3} maxLength={4000} autoFocus
        placeholder="e.g. Running third, caught in the turn 2 pileup" aria-label="Note" />
      <div className="noteformbtns">
        <button type="submit" className="btn small" disabled={busy || !body.trim()}>{initial ? 'Save' : 'Add note'}</button>
        <button type="button" className="link" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
