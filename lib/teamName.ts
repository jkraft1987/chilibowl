/**
 * Shorter team names for display. Only drops generic words, never names, so nothing becomes ambiguous:
 * "Branigan Roark Racing" -> "Branigan Roark", "Kyle Larson Racing, Inc." -> "Kyle Larson".
 * The name as entered stays in the database and shows on hover.
 */
// Only after another word: "Racing Optics" keeps its name.
const GENERIC = /(?<=\S),?\s+(Racing|Race Team|Motorsports?|Motor Sports|Inc\.?|LLC\.?|L\.L\.C\.?|Enterprises?)(?=\s|$|,|-|\/)/gi;

export function shortTeam(name: string | null | undefined): string {
  if (!name) return '';
  const short = name.replace(GENERIC, '').replace(/\s{2,}/g, ' ').replace(/[\s,\-–]+$/, '').replace(/^[\s,\-–]+/, '').trim();
  return short.length >= 2 ? short : name;     // never shorten a name to nothing ("Racing")
}
