import Link from 'next/link';

export function ViewTabs({ on }: { on: 'pool' | 'results' }) {
  return (
    <nav className="views" aria-label="View">
      <Link href="/shootout" className={on === 'pool' ? 'on' : undefined} aria-current={on === 'pool' ? 'page' : undefined}>Pool groups</Link>
      <Link href="/shootout?view=results" className={on === 'results' ? 'on' : undefined} aria-current={on === 'results' ? 'page' : undefined}>Results</Link>
    </nav>
  );
}
