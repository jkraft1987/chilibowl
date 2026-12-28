import type { Metadata } from 'next';
import Link from 'next/link';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-semi-condensed/400.css';
import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/600.css';
import './globals.css';
import { SiteNav } from '@/components/SiteNav';
import { Account } from '@/components/Account';
import { Analytics } from '@vercel/analytics/next';

export const metadata: Metadata = {
  title: 'Chili Bowl Cheat Sheet',
  description: 'Pool groups and Chili Bowl history for every driver in the field.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="masthead">
          <Link href="/" className="wordmark">Chili Bowl Cheat Sheet</Link>
          <SiteNav chiliBowl={process.env.HIDE_CHILI_BOWL_BOARD !== '1'} />
          <Account />
        </header>
        <main>{children}</main>
        <Analytics />
      </body>
    </html>
  );
}
