'use client';
import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

/** The signed-in visitor's own connection (public key + his session). Row-level security decides what it can touch:
 *  only his own pick sheets, and the access list only for admins. Board data never goes through this client. */
let client: SupabaseClient | null | undefined;
export function browserDb(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  client = url && key ? (createBrowserClient(url, key, { db: { schema: 'chilibowl' } }) as unknown as SupabaseClient) : null;
  return client;
}
