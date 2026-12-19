// Stage 12 voice memos: upload, Deepgram / Whisper transcription, action extraction.
"use strict";

const P = require("../runtime/persist.js");
const FENCE = require("../safety/fence.js");
const MEMORY = require("../memory/index.js");
const STORE = require("./store.js");
const MEET = require("./meetings.js");

const deps = {
  fetch: (u, i) => globalThis.fetch(u, i)
};

function setFetch(fn) {
  deps.fetch = typeof fn === "function" ? fn : ((u, i) => globalThis.fetch(u, i));
}

function decodeAudio(data) {
  if (!data) return null;
  try { return Buffer.from(String(data), "base64"); } catch (e) { return null; }
}

async function transcribeDeepgram(buf, mime) {
  const key = process.env.DEEPGRAM_API_KEY || "";
  if (!key) return null;
  const r = await deps.fetch("https://api.deepgram.com/v1/listen?model=nova-2&language=bg&punctuate=true", {
    method: "POST",
    headers: { Authorization: "Token " + key, "Content-Type": mime || "audio/webm" },
    body: buf,
    signal: AbortSignal.timeout(20000)
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: "deepgram_failed" };
  const text = json && json.results && json.results.channels && json.results.channels[0] &&
    json.results.channels[0].alternatives && json.results.channels[0].alternatives[0] &&
    json.results.channels[0].alternatives[0].transcript;
  return { ok: true, text: String(text || ""), provider: "deepgram" };
}

async function transcribeWhisper(buf, mime) {
  const key = process.env.OPENAI_API_KEY || "";
  if (!key) return null;
  const form = new FormData();
  form.append("model", process.env.OPENAI_WHISPER_MODEL || "whisper-1");
  form.append("language", "bg");
  const blob = new Blob([buf], { type: mime || "audio/webm" });
  form.append("file", blob, "memo.webm");
  const r = await deps.fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: "Bearer " + key },
    body: form,
    signal: AbortSignal.timeout(20000)
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: "whisper_failed" };
  return { ok: true, text: String(json.text || ""), provider: "whisper" };
}

async function transcribe(buf, mime) {
  if (process.env.DEEPGRAM_API_KEY) {
    const d = await transcribeDeepgram(buf, mime);
    if (d && d.ok) return d;
  }
  if (process.env.OPENAI_API_KEY) {
    const w = await transcribeWhisper(buf, mime);
    if (w && w.ok) return w;
  }
  if (!process.env.DEEPGRAM_API_KEY && !process.env.OPENAI_API_KEY) {
    return { ok: false, status: 501, error: "not_implemented" };
  }
  return { ok: false, status: 502, error: "transcribe_failed" };
}

async function saveMemo(ctx, input) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const mime = String(src.mime || "audio/webm");
  const buf = decodeAudio(src.data);
  if (!buf || !buf.length) return { ok: false, error: "missing_audio" };
  if (!/^audio\//.test(mime)) return { ok: false, error: "invalid_mime" };
  const now = new Date().toISOString();
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    storage_path: src.storage_path || ("memos/" + ctx.tenantId + "/" + ctx.userId),
    transcript: null,
    actions: [],
    status: "uploaded",
    created_at: now,
    updated_at: now
  };
  STORE.cacheRow(STORE.memos, ctx, row);
  await STORE.persistMemo(row);
  const heard = await transcribe(buf, mime);
  if (!heard.ok) {
    row.status = "failed";
    row.updated_at = new Date().toISOString();
    await STORE.persistMemo(row);
    return heard;
  }
  const fenced = FENCE.fence("voice_memo", heard.text);
  const actions = MEET.extractActions(heard.text);
  row.transcript = heard.text;
  row.fenced = fenced;
  row.actions = actions;
  row.status = "transcribed";
  row.updated_at = new Date().toISOString();
  await STORE.persistMemo(row);
  const memCtx = {
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    store: process.env.TED_MEMORY_STORE || undefined,
    forceLocalEmbed: true
  };
  const memories = [];
  if (heard.text) {
    const mem = await MEMORY.persistMemory(memCtx, {
      kind: "episode",
      content: "Гласова бележка: " + heard.text.slice(0, 800),
      source: "voice_memo",
      mem_key: "memo_" + row.id
    }).catch(() => null);
    if (mem && mem.memory) memories.push(mem.memory.id);
  }
  for (let i = 0; i < actions.length; i++) {
    const mem = await MEMORY.persistMemory(memCtx, {
      kind: "workstream",
      content: "Задача от бележка: " + actions[i].title,
      source: "voice_memo",
      mem_key: "memo_action_" + row.id + "_" + i
    }).catch(() => null);
    if (mem && mem.memory) memories.push(mem.memory.id);
  }
  return {
    ok: true,
    memo: STORE.publicMemo(row),
    text: heard.text,
    fenced,
    actions,
    provider: heard.provider,
    memories
  };
}

async function listMemos(ctx) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const rows = await STORE.loadMemos(ctx);
  return { ok: true, memos: rows.map(STORE.publicMemo) };
}

module.exports = { saveMemo, listMemos, transcribe, setFetch };
