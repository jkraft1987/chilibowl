'use client';
import { useRouter } from 'next/navigation';

type R = { race_id: string; day: string; label: string; race_order: number };
const DAY: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
const DIV: Record<string, string> = { winged_outlaw: 'Winged Outlaw', nonwing_outlaw: 'Non-Wing Outlaw', winged_aclass: 'Winged A-Class',
  nonwing_aclass: 'Non-Wing A-Class', stock_nonwing: 'Stock Non-Wing', restricted_aclass: 'Restricted A-Class', junior_sprint: 'Junior Sprints' };
const ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'winged_outlaw', 'nonwing_outlaw', 'winged_aclass', 'nonwing_aclass', 'stock_nonwing', 'restricted_aclass', 'junior_sprint'];

/** Event, year, night (or division) and race dropdowns; picking one opens that race's lineup. */
export function RacePicker({ event, year, years, races, race }: { event: string; year: number | null; years: number[]; races: R[]; race: string | null }) {
  const router = useRouter();
  const go = (q: Record<string, string>) => router.push(`/notes?${new URLSearchParams(q).toString()}`);
  const current = races.find(r => r.race_id === race);
  const groups = [...new Set(races.map(r => r.day))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const group = current?.day ?? '';
  const name = (g: string) => DAY[g] ?? DIV[g] ?? g;
  return (
    <div className="racepicker">
      <label>Event <select value={event} onChange={e => go({ event: e.target.value })}>
        <option value="chilibowl">Chili Bowl</option><option value="shootout">Tulsa Shootout</option></select></label>
      <label>Year <select value={year ?? ''} onChange={e => go({ event, year: e.target.value })}>
        {years.map(y => <option key={y} value={y}>{y}</option>)}</select></label>
      <label>{event === 'shootout' ? 'Division' : 'Night'} <select value={group} onChange={e => {
        const first = races.find(r => r.day === e.target.value); if (first) go({ event, year: String(year), race: first.race_id }); }}>
        {!group ? <option value="">Choose…</option> : null}
        {groups.map(g => <option key={g} value={g}>{name(g)}</option>)}</select></label>
      <label>Race <select value={race ?? ''} disabled={!group} onChange={e => go({ event, year: String(year), race: e.target.value })}>
        {!group ? <option value="">—</option> : null}
        {races.filter(r => r.day === group).map(r => <option key={r.race_id} value={r.race_id}>{event === 'shootout' ? `${r.label.split(' · ').slice(1).join(' · ')} (Race ${r.race_order})` : r.label}</option>)}</select></label>
    </div>
  );
}
