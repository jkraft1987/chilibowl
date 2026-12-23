/** Shootout mains run B → LCQ → A, so the LCQ is the second tier and a B Main the third.
 *  Colors: A green, LCQ light green, B yellow, C gold, D and lower red. */
export const TIERS = ['A', 'LCQ', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
export const tierRank = (t: string | null) => { const i = t ? TIERS.indexOf(t) : -1; return i < 0 ? 99 : i; };

export function ShootoutChip({ tier }: { tier: string | null }) {
  if (!tier) return <span className="chip chip-none" aria-label="no main">–</span>;
  const cls = tier === 'A' ? 'so-a' : tier === 'LCQ' ? 'so-lcq' : tier === 'B' ? 'so-b' : tier === 'C' ? 'so-c' : 'so-low';
  return <span className={`chip ${cls}`} title={tier === 'LCQ' ? 'Last Chance Qualifier' : `${tier} Main`}>{tier}</span>;
}
