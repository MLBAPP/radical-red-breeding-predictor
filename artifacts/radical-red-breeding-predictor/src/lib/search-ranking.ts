/**
 * Ranks search matches so exact and intentional word matches appear before
 * incidental matches inside unrelated words.
 */
export function getSearchMatchRank(value: string, query: string): number {
  const text = value.trim().toLocaleLowerCase();
  const term = query.trim().toLocaleLowerCase();
  if (!text || !term) return Number.POSITIVE_INFINITY;
  if (text === term) return 0;
  if (text.startsWith(term)) return 1;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const wholeWord = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "u");
  if (wholeWord.test(text)) return 2;
  if (text.includes(term)) return 3;
  return Number.POSITIVE_INFINITY;
}

export function getBestSearchMatchRank(values: string[], query: string): number {
  return values.reduce((best, value) => Math.min(best, getSearchMatchRank(value, query)), Number.POSITIVE_INFINITY);
}
