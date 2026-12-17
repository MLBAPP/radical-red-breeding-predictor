/**
 * Ranks exact, prefix, whole-word, and incidental substring matches in that order.
 */
export function getSearchMatchRank(value: string, query: string): number {
  const text = value.trim().toLocaleLowerCase();
  const term = query.trim().toLocaleLowerCase();
  if (!text || !term) return Number.POSITIVE_INFINITY;
  if (text === term) return 0;
  if (text.startsWith(term)) return 1;

  let index = text.indexOf(term);
  while (index !== -1) {
    const before = index > 0 ? text[index - 1] : "";
    const afterIndex = index + term.length;
    const after = afterIndex < text.length ? text[afterIndex] : "";
    const beforeIsWord = before !== "" && /[\p{L}\p{N}]/u.test(before);
    const afterIsWord = after !== "" && /[\p{L}\p{N}]/u.test(after);
    if (!beforeIsWord && !afterIsWord) return 2;
    index = text.indexOf(term, index + 1);
  }

  return text.includes(term) ? 3 : Number.POSITIVE_INFINITY;
}

export function getBestSearchMatchRank(values: string[], query: string): number {
  return values.reduce((best, value) => Math.min(best, getSearchMatchRank(value, query)), Number.POSITIVE_INFINITY);
}
