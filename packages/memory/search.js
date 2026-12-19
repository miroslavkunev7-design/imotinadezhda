// Embeddings + hybrid Reciprocal Rank Fusion (vector cosine + FTS).
"use strict";

const DIM = 1536;
const RRF_K = 60;

function tokenize(text) {
  return String(text || "")
    .toLocaleLowerCase("bg")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1);
}

function hash32(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function deterministicEmbed(text) {
  const vec = new Array(DIM).fill(0);
  const tokens = tokenize(text);
  tokens.forEach((tok, idx) => {
    const h = hash32(tok);
    vec[h % DIM] += 1;
    vec[(h >>> 9) % DIM] += 0.45;
    vec[hash32(tok + "#" + (idx % 7)) % DIM] += 0.2;
    if (tok.length >= 4) vec[hash32(tok.slice(0, 4)) % DIM] += 0.15;
  });
  let norm = 0;
  for (let i = 0; i < DIM; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < DIM; i++) vec[i] = vec[i] / norm;
  return vec;
}

function cosine(a, b) {
  if (!a || !b) return 0;
  const n = Math.min(a.length, b.length);
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const d = Math.sqrt(na) * Math.sqrt(nb);
  return d ? dot / d : 0;
}

function embeddingLiteral(vec) {
  return "[" + (vec || []).map((n) => Number(n).toFixed(8)).join(",") + "]";
}

async function embed(text, opts) {
  const o = opts || {};
  const key = o.apiKey || process.env.OPENAI_API_KEY || "";
  if (!key || o.forceLocal) return { vector: deterministicEmbed(text), via: "deterministic" };
  try {
    const fetchFn = o.fetch || globalThis.fetch;
    const r = await fetchFn("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ model: o.model || "text-embedding-3-small", input: String(text || "").slice(0, 8000) })
    });
    const j = await r.json().catch(() => null);
    const vec = j && j.data && j.data[0] && j.data[0].embedding;
    if (!r.ok || !Array.isArray(vec) || vec.length !== DIM) {
      return { vector: deterministicEmbed(text), via: "deterministic" };
    }
    return { vector: vec, via: "openai" };
  } catch (e) {
    return { vector: deterministicEmbed(text), via: "deterministic" };
  }
}

function ftsScore(query, content) {
  const q = tokenize(query);
  if (!q.length) return 0;
  const bag = new Set(tokenize(content));
  let hit = 0;
  q.forEach((w) => { if (bag.has(w)) hit += 1; });
  return hit / q.length;
}

function rrfFuse(vectorHits, ftsHits, k) {
  const kk = k || RRF_K;
  const scores = new Map();
  (vectorHits || []).forEach((row, i) => {
    scores.set(row.id, (scores.get(row.id) || 0) + 1 / (kk + i + 1));
  });
  (ftsHits || []).forEach((row, i) => {
    scores.set(row.id, (scores.get(row.id) || 0) + 1 / (kk + i + 1));
  });
  return scores;
}

function hybridRank(rows, query, queryVec, opts) {
  const o = opts || {};
  const limit = Math.max(1, Number(o.limit) || 8);
  const live = (rows || []).filter((r) => r && !r.superseded_by);
  const vectorHits = live
    .map((r) => ({ row: r, score: cosine(queryVec, r.embedding || deterministicEmbed(r.content)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 40)
    .map((x) => x.row);
  const ftsHits = live
    .map((r) => ({ row: r, score: ftsScore(query, r.content) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 40)
    .map((x) => x.row);
  const fused = rrfFuse(vectorHits, ftsHits, o.k);
  return live
    .map((r) => Object.assign({}, r, { rrf_score: fused.get(r.id) || 0 }))
    .filter((r) => r.rrf_score > 0)
    .sort((a, b) => b.rrf_score - a.rrf_score || String(b.created_at || "").localeCompare(String(a.created_at || "")))
    .slice(0, limit);
}

function precisionAtK(hits, relevantIds, k) {
  const top = (hits || []).slice(0, k || 5);
  if (!top.length) return 0;
  const rel = new Set(relevantIds || []);
  const good = top.filter((h) => rel.has(h.id) || rel.has(h.mem_key) || (h.content && rel.has(h.content))).length;
  return good / top.length;
}

module.exports = {
  DIM,
  RRF_K,
  tokenize,
  deterministicEmbed,
  cosine,
  embeddingLiteral,
  embed,
  ftsScore,
  rrfFuse,
  hybridRank,
  precisionAtK
};
