/**
 * Passing points (Chili Bowl, Tulsa Shootout and most dirt tracks): finish points of 100 for 1st, minus 7 per
 * spot back, plus 5 for each position gained or minus 1.5 for each position lost.
 */
export function finishPoints(finish: number) { return 100 - 7 * (finish - 1); }

export function passingPoints(start: number, finish: number) {
  const gained = start - finish;
  return finishPoints(finish) + (gained > 0 ? 5 * gained : 1.5 * gained);
}

/** Where a result landed between the worst (last) and best (win) results possible from that starting spot, 0 to 1. */
export function shareOfPossible(start: number, finish: number, field: number) {
  const n = Math.max(field, start, finish);
  const best = passingPoints(start, 1), worst = passingPoints(start, n);
  return best === worst ? 1 : (passingPoints(start, finish) - worst) / (best - worst);
}

/** Ladder letter for the colour: A = won, B-H by share of possible (cut points from 2015-2026 heats and qualifiers),
 *  I = finished last from where he started, K = did not finish. */
export function passingLetter(start: number, finish: number | null, field: number, status: string) {
  if (status !== 'finished' || finish == null) return 'k';
  if (finish === 1) return 'a';
  const p = shareOfPossible(start, finish, field);
  if (p <= 0) return 'i';
  for (const [cut, l] of [[0.8, 'b'], [0.67, 'c'], [0.53, 'd'], [0.4, 'e'], [0.29, 'f'], [0.18, 'g']] as const) if (p >= cut) return l;
  return 'h';
}

/** 91.5 -> '91½' */
export function halves(v: number) { return Number.isInteger(v) ? String(v) : `${Math.floor(v)}½`; }
