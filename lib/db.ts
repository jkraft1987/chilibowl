import 'server-only';
import { createClient } from '@supabase/supabase-js';

// Server-only: the service key never reaches the browser. Swapped for member logins in the membership phase.
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_KEY;
if (!url || !key) throw new Error('Add SUPABASE_URL and SUPABASE_SERVICE_KEY to .env.local');

/** Tag on every cached board read. The import scripts call /api/revalidate when they finish, which drops it. */
export const BOARD_TAG = 'board';

// Board data only changes when an import runs, so reads are cached on Vercel until the next import says otherwise.
// This keeps Supabase egress to one rebuild per import, however many people visit. (Member data never goes
// through this client: sheets and notes use the browser client under each member's own login.)
const cachedFetch: typeof fetch = (input, init) => {
  const method = (init?.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return fetch(input, init);
  return fetch(input, { ...init, cache: 'force-cache', next: { tags: [BOARD_TAG] } });
};

export const db = createClient(url, key, {
  db: { schema: 'chilibowl' },
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: cachedFetch },
});

/** Supabase returns at most 1,000 rows per request; this pages through everything. */
export async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(`Database read failed: ${JSON.stringify(error)}`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/** Same service client without the board cache, for data that changes mid-night (live lineups). */
export const liveDb = createClient(url, key, {
  db: { schema: 'chilibowl' },
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
});

/** Live data for the public pages (lineups, results, standings): re-read at most every 30 seconds, so a page's cost
 *  doesn't grow with how many people have it open. Admin writes and sign-in checks keep using liveDb (never cached). */
export const recentDb = createClient(url, key, {
  db: { schema: 'chilibowl' },
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (input, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    return method === 'GET' ? fetch(input, { ...init, next: { revalidate: 30 } }) : fetch(input, { ...init, cache: 'no-store' });
  } },
});
