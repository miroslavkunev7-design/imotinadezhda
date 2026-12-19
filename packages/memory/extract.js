// Extract structured memories after a chat turn. Cheap model when keys exist; regex fallback otherwise.
"use strict";

const TYPES = Object.freeze(["profile", "fact", "preference", "episode", "workstream"]);

function messageText(m) {
  if (!m) return "";
  if (typeof m === "string") return m;
  return String(m.text || m.content || "");
}

function slugKey(text) {
  return String(text || "")
    .toLocaleLowerCase("bg")
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80) || "topic";
}

function item(kind, content, key, confidence) {
  const k = TYPES.indexOf(kind) !== -1 ? kind : "fact";
  const c = String(content || "").trim().slice(0, 1500);
  if (!c) return null;
  return {
    kind: k,
    content: c,
    mem_key: key || slugKey(c),
    confidence: Number.isFinite(confidence) ? confidence : 0.7
  };
}

function regexExtract(messages) {
  const out = [];
  const seen = new Set();
  const push = (row) => {
    if (!row) return;
    const sig = row.kind + "|" + row.mem_key + "|" + row.content;
    if (seen.has(sig)) return;
    seen.add(sig);
    out.push(row);
  };
  (messages || []).forEach((m) => {
    if (m && m.role && m.role !== "user") return;
    const t = messageText(m);
    const pref = t.match(/(?:предпочитам|искам винаги|отсега нататък|i prefer|always reply|from now on)\s*[:\-]?\s*(.+)$/im);
    if (pref) push(item("preference", pref[0].trim(), "preference:" + slugKey(pref[1]), 0.86));
    const remember = t.match(/(?:запомни(?:\s+че)?|имай предвид|remember(?:\s+that)?)\s*[:\-]?\s*(.+)$/im);
    if (remember) push(item("fact", remember[1].trim(), "fact:" + slugKey(remember[1]), 0.84));
    const office = t.match(/(?:офисът е в|office is in)\s+([^\n.]+)/i);
    if (office) push(item("fact", office[0].trim(), "office_city", 0.8));
    const name = t.match(/(?:казвам се|my name is|аз съм)\s+([^\n.]+)/i);
    if (name) push(item("profile", name[0].trim(), "profile:name", 0.82));
    const work = t.match(/(?:работя по|workstream|казус(?:ът)? е)\s*[:\-]?\s*(.+)$/im);
    if (work) push(item("workstream", work[0].trim(), "workstream:" + slugKey(work[1]), 0.74));
    if (t.length > 24) push(item("episode", t.slice(0, 400), "episode:" + slugKey(t.slice(0, 48)), 0.55));
  });
  return out.slice(0, 12);
}

function parseModelJson(text) {
  const raw = String(text || "");
  const start = raw.indexOf("[");
  const end = raw.lastIndexOf("]");
  if (start === -1 || end <= start) return [];
  try {
    const arr = JSON.parse(raw.slice(start, end + 1));
    if (!Array.isArray(arr)) return [];
    return arr.map((row) => item(row.kind || row.type, row.content || row.text, row.mem_key || row.key, Number(row.confidence))).filter(Boolean);
  } catch (e) {
    return [];
  }
}

async function extract(messages, opts) {
  const o = opts || {};
  const local = regexExtract(messages);
  if (o.forceLocal || o.providers === null) return local;
  let AI;
  try { AI = require("../ai/index.js"); } catch (e) { return local; }
  if (!o.providers && !AI.hasLiveKeys()) return local;
  try {
    const transcript = (messages || []).map((m) => ((m && m.role) || "user") + ": " + messageText(m).slice(0, 1200)).join("\n");
    const result = await AI.complete({
      tenantId: o.tenantId || o.tenant_id,
      userId: o.userId || o.user_id,
      taskClass: "cheap",
      providers: o.providers,
      system: "Extract durable memories as a JSON array. Each item: {kind, content, mem_key, confidence}. kind is one of profile, fact, preference, episode, workstream. No PII. Bulgarian or English as spoken. Reply with JSON only.",
      messages: [{ role: "user", text: transcript.slice(0, 6000) }],
      timeoutMs: o.timeoutMs || 8000
    });
    const parsed = parseModelJson(result && result.text);
    return parsed.length ? parsed : local;
  } catch (e) {
    return local;
  }
}

module.exports = { extract, regexExtract, parseModelJson, TYPES, slugKey };
