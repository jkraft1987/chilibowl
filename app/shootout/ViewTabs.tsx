import Link from 'next/link';

export function ViewTabs({ on }: { on: 'pool' | 'results' | 'tracker' | 'live' }) {
  const tab = (key: typeof on, href: string, label: string) =>
    <Link href={href} className={on === key ? 'on' : undefined} aria-current={on === key ? 'page' : undefined}>{label}</Link>;
  return (
    <nav className="views" aria-label="View">
      {tab('pool', '/shootout', 'Pool groups')}
      {tab('tracker', '/shootout/tracker', 'Tracker')}
      {tab('live', '/shootout/live', 'Live')}
      {tab('results', '/shootout?view=results', 'Results')}
    </nav>
  );
}
