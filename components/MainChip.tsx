/** A main, coloured on the Saturday A-to-R ladder, or on the prelim-night ladder (A green, B yellow, C rose, D dark). */
export function MainChip({ letter, title, prelim }: { letter: string | null; title?: string; prelim?: boolean }) {
  if (!letter) return <span className="chip chip-none" aria-label="did not run a main">–</span>;
  const cls = prelim ? `pre-${letter.toLowerCase()}` : `main-${letter.toLowerCase()}`;
  return <span className={`chip ${cls}`} title={title ?? `${prelim ? 'Prelim ' : ''}${letter} main`}>{letter}</span>;
}

/** Finish as people write it on the sheet: 7, 19 DNF, DNS, DQ. */
export function finishText(pos: number | null, status: string | null) {
  if (!status) return '';
  if (status === 'finished') return String(pos ?? '');
  if (status === 'dnf') return `${pos ?? ''} DNF`.trim();
  return status.toUpperCase();
}
