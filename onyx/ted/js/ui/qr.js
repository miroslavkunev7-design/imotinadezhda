// A small QR encoder for the pairing links: byte mode, error correction M, versions 1–10 (up to 213 bytes).
// Everything is drawn here: the link holds a pairing code, so it is never sent to a service that makes pictures.
const SVG = 'http://www.w3.org/2000/svg';
const QUIET = 4; // empty modules around the code, as the standard asks

// per version, error correction M: [correction bytes per block, data bytes of each block]
const BLOCKS = [
  [10, [16]], [16, [28]], [26, [44]], [18, [32, 32]], [24, [43, 43]], [16, [27, 27, 27, 27]], [18, [31, 31, 31, 31]],
  [22, [38, 38, 39, 39]], [22, [36, 36, 36, 37, 37]], [26, [43, 43, 43, 43, 44]],
];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const MASKS = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

// arithmetic in GF(256) with the polynomial 0x11d
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i += 1) {
  EXP[i] = x;
  EXP[i + 255] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 128 ? 0x11d : 0);
}
const times = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function correction(data, count) {
  let poly = [1];
  for (let i = 0; i < count; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    poly.forEach((v, n) => { next[n] ^= v; next[n + 1] ^= times(v, EXP[i]); });
    poly = next;
  }
  const rest = [...data, ...new Array(count).fill(0)];
  for (let i = 0; i < data.length; i += 1) {
    const lead = rest[i];
    if (lead) poly.forEach((v, n) => { rest[i + n] ^= times(v, lead); });
  }
  return rest.slice(data.length);
}

/** `value` followed by the remainder of its division, for the format and version marks. */
function withRemainder(value, poly, bits) {
  let rest = value << bits;
  for (let i = 31 - Math.clz32(rest); i >= bits; i -= 1) if ((rest >> i) & 1) rest ^= poly << (i - bits);
  return (value << bits) | rest;
}

function codewords(bytes, version) {
  const [ecc, sizes] = BLOCKS[version - 1];
  const capacity = sizes.reduce((a, b) => a + b, 0);
  const bits = [];
  const push = (value, n) => { for (let i = n - 1; i >= 0; i -= 1) bits.push((value >> i) & 1); };
  push(4, 4); // byte mode
  push(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);
  let at = 0;
  const blocks = sizes.map((n) => data.slice(at, (at += n)));
  const checks = blocks.map((b) => correction(b, ecc));
  const out = [];
  for (let i = 0; i < Math.max(...sizes); i += 1) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ecc; i += 1) for (const c of checks) out.push(c[i]);
  return out;
}

/** How hard a pattern is to read: long runs, 2×2 squares, shapes like the corner marks, too much of one colour. */
function penalty(m) {
  const n = m.length;
  let score = 0;
  for (const line of [...m, ...m.map((_, c) => m.map((row) => row[c]))]) {
    let run = 1;
    for (let i = 1; i <= n; i += 1) {
      if (i < n && line[i] === line[i - 1]) run += 1;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    const text = line.map(Number).join('');
    for (let i = 0; i + 11 <= n; i += 1) if (['10111010000', '00001011101'].includes(text.slice(i, i + 11))) score += 40;
  }
  let dark = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (m[r][c]) dark += 1;
      if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3;
    }
  }
  return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

/**
 * The code as rows of modules, true = dark.
 * @param {string} text @returns {boolean[][]}
 */
export function encodeQr(text) {
  const bytes = new TextEncoder().encode(String(text));
  const version = BLOCKS.findIndex(([, sizes], i) => bytes.length + (i < 9 ? 2 : 3) <= sizes.reduce((a, b) => a + b, 0)) + 1;
  if (!version) throw new RangeError('too long for a QR code');
  const size = version * 4 + 17;
  const base = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const put = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    base[r][c] = Boolean(dark);
    fixed[r][c] = true;
  };
  for (let i = 0; i < size; i += 1) {
    put(6, i, i % 2 === 0);
    put(i, 6, i % 2 === 0);
  }
  for (const [r0, c0] of [[3, 3], [3, size - 4], [size - 4, 3]]) {
    for (let r = -4; r <= 4; r += 1) for (let c = -4; c <= 4; c += 1) put(r0 + r, c0 + c, ![2, 4].includes(Math.max(Math.abs(r), Math.abs(c))));
  }
  const marks = ALIGN[version - 1];
  const last = marks.at(-1);
  for (const r0 of marks) {
    for (const c0 of marks) {
      if ((r0 === 6 && c0 === 6) || (r0 === 6 && c0 === last) || (r0 === last && c0 === 6)) continue; // the corners
      for (let r = -2; r <= 2; r += 1) for (let c = -2; c <= 2; c += 1) put(r0 + r, c0 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
    }
  }
  const putFormat = (mask) => {
    const mark = withRemainder(mask, 0x537, 10) ^ 0x5412; // level M is 00
    const bit = (i) => (mark >> i) & 1;
    for (let i = 0; i < 15; i += 1) {
      put(i < 6 ? i : i < 8 ? i + 1 : size - 15 + i, 8, bit(i));
      put(8, i < 8 ? size - 1 - i : i === 8 ? 7 : 14 - i, bit(i));
    }
    put(size - 8, 8, true);
  };
  putFormat(0);
  if (version >= 7) {
    const mark = withRemainder(version, 0x1f25, 12);
    for (let i = 0; i < 18; i += 1) {
      put(Math.floor(i / 3), size - 11 + (i % 3), (mark >> i) & 1);
      put(size - 11 + (i % 3), Math.floor(i / 3), (mark >> i) & 1);
    }
  }
  const words = codewords(bytes, version);
  let at = 0;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right -= 1; // the timing column
    const up = ((right + 1) & 2) === 0;
    for (let i = 0; i < size; i += 1) {
      const r = up ? size - 1 - i : i;
      for (const c of [right, right - 1]) {
        if (fixed[r][c]) continue;
        base[r][c] = at < words.length * 8 && ((words[at >> 3] >> (7 - (at & 7))) & 1) === 1;
        at += 1;
      }
    }
  }
  let best = null;
  MASKS.forEach((flip, n) => {
    putFormat(n);
    const m = base.map((row, r) => row.map((dark, c) => (fixed[r][c] ? dark : dark !== flip(r, c))));
    const score = penalty(m);
    if (!best || score < best.score) best = { m, score };
  });
  return best.m;
}

/**
 * The code as a picture: always dark on white, whatever the colours of the page.
 * @param {string} text @param {{label:string, size?:number}} o label = what the code does, for screen readers
 * @returns {SVGElement}
 */
export function qrCode(text, { label, size = 208 }) {
  const m = encodeQr(text);
  const side = m.length + QUIET * 2;
  const make = (tag, attrs) => {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  };
  const el = make('svg', { viewBox: `0 0 ${side} ${side}`, width: size, height: size, role: 'img', 'aria-label': label, 'shape-rendering': 'crispEdges' });
  let path = '';
  m.forEach((row, r) => row.forEach((dark, c) => { if (dark) path += `M${c + QUIET} ${r + QUIET}h1v1h-1z`; }));
  el.append(make('rect', { width: side, height: side, rx: 2, fill: '#fff' }), make('path', { d: path, fill: '#04142b' }));
  return el;
}
