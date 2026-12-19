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

function hostPlatform(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
  if (host === "meet.google.com") return "meet";
  if (host === "zoom.us" || host.endsWith(".zoom.us")) return "zoom";
  if (host === "teams.microsoft.com" || host === "teams.live.com") return "teams";
  return "";
}

function parseJoinUrl(url) {
  let parsed;
  try { parsed = new URL(String(url || "")); } catch (e) { return null; }
  if (parsed.protocol !== "https:") return null;
  const platform = hostPlatform(parsed.hostname);
  if (!platform) return null;
  return { href: parsed.href, hostname: parsed.hostname.toLowerCase(), platform };
}

function detectPlatform(url, given) {
  const parsed = parseJoinUrl(url);
  if (!parsed) return "";
  const g = String(given || "").toLowerCase();
  if (g && PLATFORMS.indexOf(g) !== -1 && g !== parsed.platform) return "";
  return parsed.platform;
}

function recallBase() {
  return String(process.env.RECALL_API_BASE || "https://us-west-2.recall.ai").replace(/\/$/, "");
}

function livekitHttpBase(url) {
  let s = String(url || "").replace(/\/$/, "");
  if (/^wss:\/\//i.test(s)) s = "https://" + s.slice(6);
  else if (/^ws:\/\//i.test(s)) s = "http://" + s.slice(5);
  return s;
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

function rawBuffer(rawBody) {
  if (Buffer.isBuffer(rawBody)) return rawBody;
  if (rawBody == null) return Buffer.alloc(0);
  return Buffer.from(String(rawBody), "utf8");
}

function verifySvix(raw, headers, secret, now) {
  const id = C.header(headers, "svix-id") || C.header(headers, "webhook-id");
  const ts = C.header(headers, "svix-timestamp") || C.header(headers, "webhook-timestamp");
  const sig = C.header(headers, "svix-signature");
  if (!id || !ts || !sig) return { ok: false, status: 401, error: "missing_signature" };
  const tsMs = C.parseTs(ts);
  if (!C.replayOk(tsMs, now || Date.now(), 5 * 60 * 1000)) return { ok: false, status: 401, error: "replay" };
  const key = String(secret).startsWith("whsec_") ? Buffer.from(String(secret).slice(6), "base64") : secret;
  const signed = id + "." + ts + "." + raw.toString("utf8");
  const expected = C.hmacB64(key, signed);
  const candidates = String(sig).split(" ").map((p) => p.replace(/^v1,/, "").trim()).filter(Boolean);
  const matched = candidates.some((c) => C.safeEqual(c, expected));
  if (!matched) return { ok: false, status: 401, error: "invalid_signature" };
  return { ok: true, provider: "svix" };
}

function verifyWebhook(rawBody, headers, opts) {
  const secret = process.env.RECALL_WEBHOOK_SECRET || process.env.RECALLAI_WEBHOOK_SECRET || "";
  if (!secret) {
    if (P.isProd()) return { ok: false, status: 503, error: "secret_unconfigured" };
    return { ok: false, status: 401, error: "secret_unconfigured" };
  }
  let raw = rawBuffer(rawBody);
  if (!raw.length && opts && (typeof opts.raw === "string" || Buffer.isBuffer(opts.raw))) raw = rawBuffer(opts.raw);
  if (C.header(headers, "svix-signature") || C.header(headers, "svix-id")) {
    return verifySvix(raw, headers, secret, opts && opts.now);
  }
  const sig = C.header(headers, "x-recall-signature") || C.header(headers, "x-webhook-signature");
  if (!sig) return { ok: false, status: 401, error: "missing_signature" };
  if (!raw.length) return { ok: false, status: 401, error: "missing_raw_body" };
  const expected = C.hmacHex(secret, raw, "sha256");
  const given = String(sig).replace(/^sha256=/i, "");
  if (!C.safeEqual(given, expected)) return { ok: false, status: 401, error: "invalid_signature" };
  return { ok: true };
}

async function joinMeeting(ctx, input) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const joinUrl = String(src.join_url || src.joinUrl || src.url || "").trim();
  const parsed = parseJoinUrl(joinUrl);
  const platform = detectPlatform(joinUrl, src.platform);
  if (!parsed || !platform) return { ok: false, error: "invalid_meeting" };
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
      const r = await deps.fetch(recallBase() + "/api/v1/bot/", {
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
    const r = await deps.fetch(livekitHttpBase(process.env.LIVEKIT_URL) + "/twirp/livekit.RoomService/CreateRoom", {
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
      await deps.fetch(recallBase() + "/api/v1/bot/" + encodeURIComponent(row.bot_id) + "/leave_call/", {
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
  const injection = FENCE.looksLikeInjection(text);
  const safe = FENCE.neutralize(text);
  const fenced = FENCE.fence("meeting", safe);
  const summary = injection ? "" : summarize(safe);
  const actions = injection ? [] : extractActions(safe);
  meeting.transcript = { text: safe, fenced, untrusted: true };
  meeting.fenced = fenced;
  meeting.summary = summary;
  meeting.action_items = actions;
  meeting.status = meeting.status === "left" ? "left" : (injection ? "quarantined" : "transcribed");
  meeting.updated_at = new Date().toISOString();
  await STORE.persistMeeting(meeting);
  const saved = [];
  if (!injection) {
    const memCtx = {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      store: process.env.TED_MEMORY_STORE || undefined,
      forceLocalEmbed: true
    };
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
  }
  return {
    ok: true,
    meeting: STORE.publicMeeting(meeting),
    fenced,
    injection,
    quarantined: !!injection,
    summary,
    actions,
    memories: saved
  };
}

async function handleWebhook(rawBody, headers, opts) {
  const verified = verifyWebhook(rawBody, headers, opts);
  if (!verified.ok) return verified;
  let payload = {};
  const raw = rawBuffer(rawBody);
  try {
    if (raw.length) payload = JSON.parse(raw.toString("utf8") || "{}");
    else if (opts && opts.body && typeof opts.body === "object") payload = opts.body;
  } catch (e) { payload = (opts && opts.body) || {}; }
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
  verifyWebhook, extractActions, summarize, detectPlatform, setFetch,
  parseJoinUrl, hostPlatform, livekitHttpBase, recallBase
};
