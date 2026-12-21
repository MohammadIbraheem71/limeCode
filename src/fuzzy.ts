export interface FuzzyMatch {
  score: number;
  /** Indices in the original text that matched the query. */
  indices: number[];
}

function isBoundary(text: string, index: number): boolean {
  const previous = text[index - 1];
  if (!previous) return true;
  if ("/\\._- ".includes(previous)) return true;
  // camelCase / PascalCase boundary
  return previous === previous.toLowerCase() && text[index] !== text[index].toLowerCase();
}

/**
 * Case-insensitive subsequence scoring for the quick-open palette. Rewards
 * consecutive hits, path/word boundaries and early matches so that
 * `mrs` prefers `src/main.rs` over unrelated files containing those letters.
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return { score: 0, indices: [] };

  const haystack = text.toLowerCase();
  const indices: number[] = [];
  let score = 0;
  let cursor = 0;
  let streak = 0;

  for (const character of needle) {
    if (character === " ") continue;
    let found = -1;
    for (let index = cursor; index < haystack.length; index++) {
      if (haystack[index] === character) {
        found = index;
        break;
      }
    }
    if (found === -1) return null;

    if (found === cursor && indices.length > 0) {
      streak += 1;
      score += 6 + streak * 2;
    } else {
      streak = 0;
      score += 2;
    }
    if (isBoundary(text, found)) score += 8;
    score -= Math.min(found - cursor, 24) * 0.4;
    indices.push(found);
    cursor = found + 1;
  }

  score -= text.length * 0.05;
  return { score, indices };
}
