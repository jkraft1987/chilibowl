import { timingSafeEqual } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { BOARD_TAG } from '@/lib/db';

/** Called by the import scripts (scripts/refresh_site.py) after they load new data: drops the cached board reads
 *  so the next visit rebuilds from Supabase. Needs REVALIDATE_SECRET set in Vercel and in your local .env. */
export async function POST(req: Request) {
  const want = process.env.REVALIDATE_SECRET ?? '';
  const got = req.headers.get('x-refresh-secret') ?? '';
  const ok = want.length >= 16 && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
  if (!ok) return Response.json({ ok: false }, { status: 401 });
  revalidateTag(BOARD_TAG, { expire: 0 });
  return Response.json({ ok: true });
}
