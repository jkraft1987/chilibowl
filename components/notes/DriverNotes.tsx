'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useNotes } from './useNotes';
import { NoteItem } from './NoteParts';

type Label = { label: string; event: string; year: number };

/** "My notes" on a driver page: every note on him (yours and any shared with you), newest race first. Hidden when there are none. */
export function DriverNotes({ driverId }: { driverId: string }) {
  const n = useNotes({ driver: driverId });
  const [labels, setLabels] = useState<Record<string, Label>>({});
  const ids = [...new Set(n.notes.map(x => x.race_id))].sort().join(',');
  useEffect(() => {
    if (!ids) return;
    let live = true;
    fetch(`/api/race-labels?ids=${ids}`).then(r => r.json()).then(d => { if (live) setLabels(d); }).catch(() => {});
    return () => { live = false; };
  }, [ids]);
  if (!n.ready || !n.user || !n.premium || !n.notes.length) return null;
  const sorted = [...n.notes].sort((a, b) => (labels[b.race_id]?.year ?? 0) - (labels[a.race_id]?.year ?? 0) || b.created_at.localeCompare(a.created_at));
  return (
    <section className="sec">
      <h2>My notes</h2>
      <div className="notelist">
        {sorted.map(x => (
          <NoteItem key={x.id} note={x} mine={n.mine(x)} onSave={b => n.update(x.id, b)} onDelete={() => n.remove(x.id)}
            context={<Link href={`/notes?event=${x.event}&race=${x.race_id}`}>{labels[x.race_id]?.label ?? 'Race'}</Link>} />
        ))}
      </div>
    </section>
  );
}
