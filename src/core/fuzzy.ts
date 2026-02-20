/**
 * Trigram-based fuzzy matching.
 * Zero dependencies. Fast enough for in-memory use over ~2000 endpoints.
 */

/** Generate character trigrams from a string. */
export function trigrams(str: string): Set<string> {
  const s = `  ${str.toLowerCase()}  `; // pad for edge trigrams
  const result = new Set<string>();
  for (let i = 0; i <= s.length - 3; i++) {
    result.add(s.slice(i, i + 3));
  }
  return result;
}

/** Jaccard similarity between two trigram sets (0..1). */
export function trigramSimilarity(a: Set<string>, b: Set<string>): number {
  let intersection = 0;
  for (const t of a) {
    if (b.has(t)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Score a query against a target string.
 * Returns 0..1 where 1 is a perfect match.
 * Prioritizes:
 *   1. Exact substring match (score = 1.0)
 *   2. Trigram similarity (score = 0..0.8)
 */
export function fuzzyScore(query: string, target: string): number {
  if (!query || !target) return 0;

  const lq = query.toLowerCase();
  const lt = target.toLowerCase();

  // Exact substring
  if (lt.includes(lq)) return 1.0;

  // Trigram similarity (scaled to max 0.8 to keep below exact matches)
  const sim = trigramSimilarity(trigrams(lq), trigrams(lt));
  return sim * 0.8;
}
