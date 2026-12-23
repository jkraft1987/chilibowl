import type { ShootoutRun } from './shootout';

/** Shootout pool scoring (2027 rules sheet).
 *  Heats and qualifiers: 6 for 1st down to 1 for 6th.
 *  B Mains: 1st-2nd transfer (no points), 10 for 3rd down to 1 for 12th-14th.
 *  LCQ: 1st-8th transfer (no points), 20 for 9th down to 13 for 16th.
 *  A Main: 150 for 1st down to 33 for 24th.
 *  C Mains and lower score nothing. A scratch from a main gets that main's last-place points. */
const A_MAIN = [150, 135, 130, 125, 120, 115, 110, 105, 100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 50, 45, 42, 39, 36, 33];

function place(r: ShootoutRun) {
  if (r.status === 'dns' || r.status === 'dq') return r.race_type === 'heat' || r.race_type === 'qualifier' ? null : r.field_size;
  return r.finish_pos;
}

export function runPoints(r: ShootoutRun): number {
  const f = place(r);
  if (f == null) return 0;
  if (r.race_type === 'heat' || r.race_type === 'qualifier') return f <= 6 ? 7 - f : 0;
  if (r.race_type === 'lcq') return f <= 8 ? 0 : Math.max(29 - f, 13);
  if (r.race_type === 'main' && r.main_letter === 'A') return A_MAIN[Math.min(f, A_MAIN.length) - 1];
  if (r.race_type === 'main' && r.main_letter === 'B') return f <= 2 ? 0 : Math.max(13 - f, 1);
  return 0;
}

/** Pool points for one division's runs in one year. */
export const divisionPoints = (runs: ShootoutRun[]) => runs.reduce((s, r) => s + runPoints(r), 0);
