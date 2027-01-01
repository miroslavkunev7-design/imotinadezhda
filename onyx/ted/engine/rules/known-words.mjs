// Whether every value of an input is already known to the one who gets it, or was said by the owner in this very request.

const wordsIn = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** "договорите" and "договора" are one word for a search. Numbers and short words have to be the same. */
function sameWord(a, b) {
  if (a === b) return true;
  if (/\p{N}/u.test(a) || /\p{N}/u.test(b)) return false;
  let same = 0;
  while (same < a.length && a[same] === b[same]) same += 1;
  return same >= 4 && same >= Math.max(a.length, b.length) * 0.6;
}

/** Everything that a call says: its values and the names of its fields. */
function leaves(value, out = []) {
  if (Array.isArray(value)) value.forEach((v) => leaves(v, out));
  else if (value !== null && typeof value === 'object') Object.entries(value).forEach(([key, v]) => { out.push(key); leaves(v, out); });
  else if (value !== null && value !== undefined && typeof value !== 'boolean') out.push(value);
  return out;
}

/** @param {object} input @param {{answers:string[], said:string[], schema:object|null}} from */
export function wordsKnown(input, { answers, said, schema }) {
  const described = new Set(leaves(schema ?? {}).map(String));
  const heard = new Set(answers.flatMap(wordsIn));
  const asked = said.flatMap(wordsIn);
  return leaves(input).every((leaf) => {
    if (typeof leaf === 'number' && Number.isInteger(leaf) && Math.abs(leaf) <= 100) return true; // a page number, a limit
    const text = String(leaf);
    if (described.has(text) || answers.some((a) => text.length > 2 && a.includes(text))) return true;
    const words = wordsIn(text);
    if (!words.length) return !/\S/u.test(text) || /^[\p{P}\p{S}\s]{1,20}$/u.test(text);
    return words.every((w) => heard.has(w) || asked.some((a) => sameWord(w, a)));
  });
}
