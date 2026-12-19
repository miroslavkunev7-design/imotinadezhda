// Stage 12 live meetings: Recall.ai / LiveKit bot, fenced transcript, memory summary.
"use strict";

const C = require("../channels/crypto.js");
const P = require("../runtime/persist.js");
const FENCE = require("../safety/fence.js");
const MEMORY = require("../memory/index.js");
const STORE = require("./store.js");

const PLATFORMS = ["meet", "zoom", "teams"];

const deps = {
  fetch: (u, i) => globalThis.fetch(u, i)
};

function setFetch(fn) {
  deps.fetch = typeof fn === "function" ? fn : ((u, i) => globalThis.fetch(u, i));
}

function recallKey() {
  return process.env.RECALL_API_KEY || process.env.RECALLAI_API_KEY || "";
}

function livekitReady() {
  return !!(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET);
}

function detectPlatform(url, given) {
  const g = String(given || "").toLowerCase();
  if (PLATFORMS.indexOf(g) !== -1) return g;
  const u = String(url || "").toLowerCase();
  if (/meet\.google|google\.com\/meet/.test(u)) return "meet";
  if (/zoom\.us|zoom\.com/.test(u)) return "zoom";
  if (/teams\.microsoft|teams\.live/.test(u)) return "teams";
  return "";
}

function extractActions(text) {
  const lines = String(text || "").split(/\n|[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  lines.forEach((line) => {
    if (/трябва да|задача|action item|follow[- ]?up|обади се|запиши|изпрати|насрочи/i.test(line)) {
      out.push({ title: line.slice(0, 240), status: "open" });
    }
  });
  return out.slice(0, 20);
}

function summarize(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.slice(0, 600);
}

function verifyWebhook(rawBody, headers) {
  const secret = process.env.RECALL_WEBHOOK_SECRET || process.env.RECALLAI_WEBHOOK_SECRET || "";
  if (!secret) {
    if (P.isProd()) return { ok: false, status: 503, error: "secret_unconfigured" };
    return { ok: false, status: 401, error: "secret_unconfigured" };
  }
  const sig = C.header(headers, "x-recall-signature") || C.header(headers, "x-webhook-signature");
  if (!sig) return { ok: false, status: 401, error: "missing_signature" };
  const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ""), "utf8");
  const expected = C.hmacHex(secret, raw, "sha256");
  const given = String(sig).replace(/^sha256=/i, "");
  if (!C.safeEqual(given, expected)) return { ok: false, status: 401, error: "invalid_signature" };
  return { ok: true };
}

async function joinMeeting(ctx, input) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const joinUrl = String(src.join_url || src.joinUrl || src.url || "").trim();
  const platform = detectPlatform(joinUrl, src.platform);
  if (!joinUrl || !platform) return { ok: false, error: "invalid_meeting" };
  const key = recallKey();
  if (!key && !livekitReady()) return { ok: false, status: 501, error: "not_implemented" };
  const now = new Date().toISOString();
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    platform,
    join_url: joinUrl,
    bot_id: null,
    status: "joining",
    transcript: null,
    summary: null,
    action_items: [],
    created_at: now,
    updated_at: now
  };
  STORE.cacheRow(STORE.meetings, ctx, row);
  await STORE.persistMeeting(row);
  if (key) {
    try {
      const r = await deps.fetch("https://api.recall.ai/api/v1/bot/", {
        method: "POST",
        headers: { Authorization: "Token " + key, "Content-Type": "application/json" },
        body: JSON.stringify({
          meeting_url: joinUrl,
          bot_name: src.bot_name || "Ted Dot",
          recording_config: { transcript: { provider: { meeting_captions: {} } } }
        }),
        signal: AbortSignal.timeout(15000)
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) {
        row.status = "failed";
        row.updated_at = new Date().toISOString();
        await STORE.persistMeeting(row);
        return { ok: false, status: 502, error: "recall_failed" };
      }
      row.bot_id = json.id || json.bot_id || null;
      row.status = "joined";
      row.updated_at = new Date().toISOString();
      await STORE.persistMeeting(row);
      return { ok: true, meeting: STORE.publicMeeting(row) };
    } catch (e) {
      row.status = "failed";
      await STORE.persistMeeting(row);
      return { ok: false, status: 502, error: "recall_unavailable" };
    }
  }
  try {
    const crypto = require("crypto");
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({
      iss: process.env.LIVEKIT_API_KEY,
      nbf: now - 10,
      exp: now + 60,
      video: { roomCreate: true, roomAdmin: true }
    })).toString("base64url");
    const sig = crypto.createHmac("sha256", process.env.LIVEKIT_API_SECRET).update(header + "." + payload).digest("base64url");
    const r = await deps.fetch(String(process.env.LIVEKIT_URL).replace(/\/$/, "") + "/twirp/livekit.RoomService/CreateRoom", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + header + "." + payload + "." + sig },
        body: JSON.stringify({ name: "meet-" + row.id }),
        signal: AbortSignal.timeout(12000)
      });
    if (!r.ok) {
      row.status = "failed";
      await STORE.persistMeeting(row);
      return { ok: false, status: 502, error: "livekit_failed" };
    }
    row.bot_id = "livekit-" + row.id;
    row.status = "joined";
    row.updated_at = new Date().toISOString();
    await STORE.persistMeeting(row);
    return { ok: true, meeting: STORE.publicMeeting(row) };
  } catch (e) {
    row.status = "failed";
    await STORE.persistMeeting(row);
    return { ok: false, status: 502, error: "livekit_unavailable" };
  }
}

async function leaveMeeting(ctx, input) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const id = input && (input.id || input.meeting_id);
  await STORE.loadMeetings(ctx);
  const row = [...STORE.meetings.values()].find((m) => STORE.owns(ctx, m) && (m.id === id || m.bot_id === id));
  if (!row) return { ok: false, error: "not_found" };
  const key = recallKey();
  if (key && row.bot_id && !String(row.bot_id).startsWith("livekit-")) {
    try {
      await deps.fetch("https://api.recall.ai/api/v1/bot/" + encodeURIComponent(row.bot_id) + "/leave_call/", {
        method: "POST",
        headers: { Authorization: "Token " + key },
        signal: AbortSignal.timeout(12000)
      });
    } catch (e) { /* persist leave locally even if provider is slow */ }
  }
  row.status = "left";
  row.updated_at = new Date().toISOString();
  await STORE.persistMeeting(row);
  return { ok: true, meeting: STORE.publicMeeting(row) };
}

async function ingestTranscript(ctx, meeting, rawText, eventId) {
  if (eventId && await STORE.seenEvent(ctx, "meet:" + eventId)) return { ok: true, duplicate: true };
  if (eventId) await STORE.rememberEvent(ctx, "meet:" + eventId, "meeting");
  const text = String(rawText || "");
  const fenced = FENCE.fence("meeting", text);
  const injection = FENCE.looksLikeInjection(text);
  const summary = summarize(text);
  const actions = extractActions(text);
  meeting.transcript = { text, fenced, untrusted: true };
  meeting.fenced = fenced;
  meeting.summary = summary;
  meeting.action_items = actions;
  meeting.status = meeting.status === "left" ? "left" : "transcribed";
  meeting.updated_at = new Date().toISOString();
  await STORE.persistMeeting(meeting);
  const memCtx = {
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    store: process.env.TED_MEMORY_STORE || undefined,
    forceLocalEmbed: true
  };
  const saved = [];
  if (summary) {
    const mem = await MEMORY.persistMemory(memCtx, {
      kind: "episode",
      content: "Резюме от среща: " + summary,
      source: "meeting",
      mem_key: "meeting_" + meeting.id
    }).catch(() => null);
    if (mem && mem.memory) saved.push(mem.memory.id);
  }
  for (let i = 0; i < actions.length; i++) {
    const mem = await MEMORY.persistMemory(memCtx, {
      kind: "workstream",
      content: "Задача от среща: " + actions[i].title,
      source: "meeting",
      mem_key: "meeting_action_" + meeting.id + "_" + i
    }).catch(() => null);
    if (mem && mem.memory) saved.push(mem.memory.id);
  }
  return {
    ok: true,
    meeting: STORE.publicMeeting(meeting),
    fenced,
    injection,
    summary,
    actions,
    memories: saved
  };
}

async function handleWebhook(rawBody, headers, opts) {
  const verified = verifyWebhook(rawBody, headers);
  if (!verified.ok) return verified;
  let payload = {};
  try { payload = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "{}")); } catch (e) { payload = {}; }
  const botId = payload.bot_id || payload.botId || (payload.data && payload.data.bot_id) || payload.id;
  const eventId = payload.event_id || payload.id || botId;
  const row = await STORE.findByExternal("meeting", botId);
  const ctx = row
    ? { tenantId: row.tenant_id, userId: row.user_id }
    : ((opts && opts.ctx && P.ctxOk(opts.ctx)) ? opts.ctx : null);
  if (!row || !P.ctxOk(ctx)) return { ok: false, status: 401, error: "tenant_unresolved" };
  const text = payload.transcript || payload.text || (payload.data && (payload.data.transcript || payload.data.text)) || "";
  return ingestTranscript(ctx, row, text, eventId);
}

async function applyTranscript(ctx, input) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await STORE.loadMeetings(ctx);
  const id = input && (input.id || input.meeting_id);
  const row = [...STORE.meetings.values()].find((m) => STORE.owns(ctx, m) && m.id === id);
  if (!row) return { ok: false, error: "not_found" };
  return ingestTranscript(ctx, row, input.transcript || input.text || "", input.event_id);
}

async function listMeetings(ctx) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const rows = await STORE.loadMeetings(ctx);
  return { ok: true, meetings: rows.map(STORE.publicMeeting) };
}

module.exports = {
  joinMeeting, leaveMeeting, handleWebhook, applyTranscript, listMeetings,
  verifyWebhook, extractActions, summarize, detectPlatform, setFetch
};
