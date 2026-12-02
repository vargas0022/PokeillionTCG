/** Optimal string alignment (adjacent transposition counts as 1). */
export function damerauLevenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const al = a.length;
  const bl = b.length;
  if (al === 0) return bl;
  if (bl === 0) return al;

  const prev2: number[] = new Array(bl + 1);
  const prev: number[] = new Array(bl + 1);
  const curr: number[] = new Array(bl + 1);
  for (let j = 0; j <= bl; j += 1) prev[j] = j;

  for (let i = 1; i <= al; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= bl; j += 1) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      let value = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
      if (
        i > 1 &&
        j > 1 &&
        a.charCodeAt(i - 1) === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === b.charCodeAt(j - 1)
      ) {
        value = Math.min(value, prev2[j - 2]! + 1);
      }
      curr[j] = value;
    }
    for (let j = 0; j <= bl; j += 1) {
      prev2[j] = prev[j]!;
      prev[j] = curr[j]!;
    }
  }
  return prev[bl]!;
}

/** Null means the string is too short for a typo suggestion. */
export function typoLimit(length: number): number | null {
  if (length <= 4) return null;
  return Math.max(1, Math.floor(0.2 * length));
}
