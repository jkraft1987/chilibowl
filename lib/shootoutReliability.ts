import type { ShootoutRun } from './shootout';

/** Follow-through: does a driver still run his main after missing the qualifiers?
 *  At the Shootout only about 112 drivers per division make the qualifiers; everyone else goes from his heat straight to the
 *  lower mains. A division entry that missed the qualifiers is "buried"; scratching a main after that is a bail. A bail right
 *  after a race that ended in a DNF is marked separately, since the car may simply have been done. Junior Sprints and
 *  Restricted A-Class are left out. */
const BIG = new Set(['winged_outlaw', 'nonwing_outlaw', 'winged_aclass', 'stock_nonwing']);
const SHORT: Record<string, string> = { winged_outlaw: 'Winged Outlaw', nonwing_outlaw: 'Non-Wing Outlaw', winged_aclass: 'Winged A-Class', stock_nonwing: 'Stock Non-Wing' };

export type FollowThrough = {
  badge: 'reliable' | 'bailer' | null;
  afterDnf: boolean;              // at least one bail came right after a DNF
  buried: number; ran: number; bails: number; dnfBails: number;
  detail: string;                 // for the hover
};

export function followThrough(byYear: Map<number, Map<string, ShootoutRun[]>> | undefined): FollowThrough | null {
  if (!byYear) return null;
  let buried = 0, ran = 0, bails = 0, dnfBails = 0;
  const lines: string[] = [];
  for (const [year, divs] of [...byYear.entries()].sort((a, b) => a[0] - b[0])) {
    for (const [div, runs] of divs) {
      if (!BIG.has(div)) continue;
      const rs = [...runs].sort((a, b) => a.race_no - b.race_no);
      if (!rs.some(r => r.race_type === 'heat') || rs.some(r => r.race_type === 'qualifier')) continue;
      buried++;
      const mains = rs.filter(r => r.race_type === 'main' || r.race_type === 'lcq');
      const scratch = mains.find(r => r.status === 'dns') ?? (mains.length ? null : rs[rs.length - 1]);
      const label = (r: ShootoutRun) => (r.race_type === 'lcq' ? 'LCQ' : `${r.main_letter} Main`);
      if (!scratch) { ran++; lines.push(`${year} ${SHORT[div]}: ran the ${label(mains[0])}`); continue; }
      const before = rs.filter(r => r.race_no < scratch.race_no && r.status !== 'dns').at(-1) ?? (scratch.status !== 'dns' ? scratch : undefined);
      const afterDnf = !!before && before.status === 'dnf';
      if (afterDnf) dnfBails++; else bails++;
      lines.push(`${year} ${SHORT[div]}: ${mains.length ? `scratched the ${label(scratch)}` : 'no main after the heat'}${afterDnf ? ' (after a DNF)' : ''}`);
    }
  }
  if (!buried) return { badge: null, afterDnf: false, buried, ran, bails, dnfBails, detail: 'Has always made the qualifiers.' };
  // Reliable needs 4+ buried nights with no clean bail; bailer: 2+ clean bails at 30%+ of buried nights, or 1 of his first 2.
  // (The whole field bails about 15% of the time when buried, so a bailer is well above that.)
  const badge = bails === 0 && buried >= 4 ? 'reliable'
    : (bails >= 2 && bails / buried >= 0.3) || (bails === 1 && buried <= 2) ? 'bailer' : null;
  const head = `Missed the qualifiers ${buried}×, ran the main ${ran}×` + (bails ? `, bailed ${bails}×` : '') + (dnfBails ? `, scratched ${dnfBails}× after a DNF` : '') + '.';
  return { badge, afterDnf: dnfBails > 0, buried, ran, bails, dnfBails,
    detail: [head, ...lines, ...(dnfBails ? ['* Scratched right after a DNF: the car may have been done, so those don’t count against him.'] : [])].join('\n') };
}
