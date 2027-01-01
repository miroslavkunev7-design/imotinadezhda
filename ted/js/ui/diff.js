// Two versions of one text, line by line: which lines are the same, and what a change takes away and puts in.

/** Longest common lines. @returns {Map<number, number>} line of `a` → the same line of `b`, both growing */
export function sameLines(a, b) {
  const out = new Map();
  let top = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) { out.set(top, top); top += 1; }
  let endA = a.length;
  let endB = b.length;
  const tail = [];
  while (endA > top && endB > top && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1; tail.push([endA, endB]); }
  const n = endA - top;
  const m = endB - top;
  if (n && m && n * m <= 4_000_000) { // beyond that the middle counts as wholly different: slower to read, never wrong
    const best = new Uint32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        best[i * (m + 1) + j] = a[top + i] === b[top + j] ? best[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(best[(i + 1) * (m + 1) + j], best[i * (m + 1) + j + 1]);
      }
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[top + i] === b[top + j]) { out.set(top + i, top + j); i += 1; j += 1; } else if (best[(i + 1) * (m + 1) + j] >= best[i * (m + 1) + j + 1]) i += 1;
      else j += 1;
    }
  }
  for (const [x, y] of tail.reverse()) out.set(x, y);
  return out;
}

/**
 * The places where the two texts differ. Every changed line is in the answer; lines that are the same are not.
 * @param {string} before @param {string} after @returns {Array<{at:number, removed:string[], added:string[]}>} at = the first line, counted from 1 in the old text
 */
export function changesOf(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  const same = sameLines(a, b);
  const out = [];
  let i = 0;
  let j = 0;
  const step = (toA, toB) => {
    if (i < toA || j < toB) out.push({ at: i + 1, removed: a.slice(i, toA), added: b.slice(j, toB) });
    i = toA + 1;
    j = toB + 1;
  };
  for (const [x, y] of same) step(x, y);
  step(a.length, b.length);
  return out;
}
