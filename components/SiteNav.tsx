'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Chili Bowl | Shootout switch in the masthead. Driver and team pages belong to neither, so neither is lit there. */
export function SiteNav({ chiliBowl = true }: { chiliBowl?: boolean }) {
  const path = usePathname() ?? '/';
  const on = path === '/' ? 'cb' : path.startsWith('/shootout') ? 'so' : null;
  if (!chiliBowl) return <nav className="sitenav" aria-label="Event"><Link href="/shootout" className={on === 'so' ? 'on' : undefined}>Tulsa Shootout</Link></nav>;
  return (
    <nav className="sitenav" aria-label="Event">
      <Link href="/" className={on === 'cb' ? 'on' : undefined} aria-current={on === 'cb' ? 'page' : undefined}>Chili Bowl</Link>
      <Link href="/shootout" className={on === 'so' ? 'on' : undefined} aria-current={on === 'so' ? 'page' : undefined}>Shootout</Link>
    </nav>
  );
}
