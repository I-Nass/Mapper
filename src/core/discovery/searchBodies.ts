/**
 * Full-text / regex search across all fetched resource bodies.
 */

export interface BodySearchHit {
  url: string;
  line: number;
  snippet: string;
}

export function searchFetchedBodies(
  bodies: Record<string, string> | undefined,
  query: string,
  useRegex = false,
  maxHits = 100,
): BodySearchHit[] {
  const q = query.trim();
  if (!bodies || q === "") return [];

  let regex: RegExp;
  try {
    regex = useRegex ? new RegExp(q, "i") : new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  } catch {
    return [];
  }

  const hits: BodySearchHit[] = [];
  for (const [url, text] of Object.entries(bodies)) {
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (regex.test(lines[i])) {
        hits.push({
          url,
          line: i + 1,
          snippet: lines[i].trim().slice(0, 220),
        });
        if (hits.length >= maxHits) return hits;
      }
    }
  }
  return hits;
}
