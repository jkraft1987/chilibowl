import { raceLabels } from '@/lib/notes';

/** Race names for the notes on a driver page (race data is public; the notes themselves never pass through here). */
export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get('ids') ?? '').split(',').filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)).slice(0, 200);
  return Response.json(ids.length ? await raceLabels(ids) : {});
}
