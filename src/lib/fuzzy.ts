// Subsequence fuzzy match, fzf-ish: characters of `needle` must appear
// in `haystack` in order. Consecutive matches score higher, word
// starts a little higher still. Returns -1 when there is no match.
export const fuzzyScore = (
  needle: string,
  haystack: string,
): number => {
  const n = needle.trim().toLowerCase();
  if (!n) return 0;
  const h = haystack.toLowerCase();

  let cursor = 0;
  let score = 0;
  let streak = 0;

  for (const char of n) {
    const at = h.indexOf(char, cursor);
    if (at === -1) return -1;
    streak = at === cursor ? streak + 2 : 0;
    const boundary = at === 0 || h[at - 1] === " " ? 1 : 0;
    score += 1 + streak + boundary;
    cursor = at + 1;
  }
  return score;
};
