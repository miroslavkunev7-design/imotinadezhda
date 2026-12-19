// Stage 12 WebRTC realtime voice: ephemeral tokens, barge-in, approval-gated tools.
"use strict";

const crypto = require("crypto");
const P = require("../runtime/persist.js");
const SAFETY = require("../safety/index.js");
const STORE = require("./store.js");

const BARGE_IN_MS = 300;
const SESSION_TTL_MS = 60 * 1000;

const deps = {
  fetch: (u, i) => globalThis.fetch(u, i),
  now: () => Date.now()
};

function setFetch(fn) {
  deps.fetch = typeof fn === "function" ? fn : ((u, i) => globalThis.fetch(u, i));
}

function openaiKey() {
  return process.env.OPENAI_API_KEY || process.env.OPENAI_REALTIME_API_KEY || "";
}

function livekitReady() {
  return !!(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET);
}

function publicSession(row, extra) {
  const out = Object.assign({
    ok: true,
    provider: row.provider,
    session_id: row.id,
    expires_at: row.expires_at,
    model: row.model || null,
    webrtc_url: row.webrtc_url || null,
    barge_in_ms: BARGE_IN_MS
  }, extra || {});
  if (row.client_secret) out.client_secret = row.client_secret;
  if (row.livekit_token) out.livekit_token = row.livekit_token;
  if (row.livekit_url) out.livekit_url = row.livekit_url;
  return out;
}

function leakCheck(payload) {
  const blob = JSON.stringify(payload || {});
  const secrets = [openaiKey(), process.env.LIVEKIT_API_SECRET, process.env.LIVEKIT_API_KEY].filter(Boolean);
  return secrets.some((s) => s && blob.indexOf(s) !== -1);
}

function livekitToken(identity, room) {
  const key = process.env.LIVEKIT_API_KEY;
  const secret = process.env.LIVEKIT_API_SECRET;
  const now = Math.floor(deps.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    iss: key,
    sub: identity,
    nbf: now - 10,
    exp: now + 60,
    video: { roomJoin: true, room: room, canPublish: true, canSubscribe: true }
  })).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(header + "." + payload).digest("base64url");
  return header + "." + payload + "." + sig;
}

async function mintSession(ctx, input) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const key = openaiKey();
  const model = src.model || process.env.OPENAI_REALTIME_MODEL || "gpt-4o-realtime-preview";
  if (key) {
    try {
      const r = await deps.fetch("https://api.openai.com/v1/realtime/sessions", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          voice: src.voice || "alloy",
          modalities: ["audio", "text"],
          turn_detection: { type: "server_vad", interrupt_response: true, create_response: true }
        }),
        signal: AbortSignal.timeout(12000)
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, status: r.status >= 500 ? 502 : r.status, error: "realtime_session_failed" };
      const secret = json.client_secret && (json.client_secret.value || json.client_secret);
      if (!secret || typeof secret !== "string") return { ok: false, status: 502, error: "missing_ephemeral_token" };
      const row = {
        id: STORE.rid(),
        tenant_id: ctx.tenantId,
        user_id: ctx.userId,
        provider: "openai",
        model,
        client_secret: secret,
        webrtc_url: "https://api.openai.com/v1/realtime?model=" + encodeURIComponent(model),
        expires_at: new Date(deps.now() + SESSION_TTL_MS).toISOString(),
        speaking: false,
        interrupted: false,
        created_at: new Date(deps.now()).toISOString()
      };
      STORE.sessions.set(STORE.keyOf(ctx, row.id), row);
      await STORE.persistSession(row);
      const out = publicSession(row);
      if (leakCheck(out)) return { ok: false, status: 500, error: "secret_leak_blocked" };
      return out;
    } catch (e) {
      return { ok: false, status: 502, error: "realtime_unavailable" };
    }
  }
  if (livekitReady()) {
    const room = "ted-" + String(ctx.tenantId).slice(0, 8) + "-" + String(ctx.userId).slice(0, 8);
    const token = livekitToken(ctx.userId, room);
    const row = {
      id: STORE.rid(),
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      provider: "livekit",
      model: "livekit",
      livekit_token: token,
      livekit_url: process.env.LIVEKIT_URL,
      expires_at: new Date(deps.now() + SESSION_TTL_MS).toISOString(),
      speaking: false,
      interrupted: false,
      created_at: new Date(deps.now()).toISOString()
    };
    STORE.sessions.set(STORE.keyOf(ctx, row.id), row);
    await STORE.persistSession(row);
    const out = publicSession(row);
    if (leakCheck(out)) return { ok: false, status: 500, error: "secret_leak_blocked" };
    return out;
  }
  return { ok: false, status: 501, error: "not_implemented" };
}

function loadSession(ctx, sessionId) {
  if (!P.ctxOk(ctx) || !sessionId) return null;
  const row = STORE.sessions.get(STORE.keyOf(ctx, sessionId));
  if (!row || row.tenant_id !== ctx.tenantId || row.user_id !== ctx.userId) return null;
  return row;
}

async function loadSessionAsync(ctx, sessionId) {
  const mem = loadSession(ctx, sessionId);
  if (mem) return mem;
  return STORE.loadSessionMeta(ctx, sessionId);
}

function markSpeaking(ctx, sessionId, speaking) {
  const row = loadSession(ctx, sessionId);
  if (!row) return { ok: false, error: "not_found" };
  row.speaking = !!speaking;
  if (speaking) row.interrupted = false;
  return { ok: true, speaking: row.speaking };
}

async function interrupt(ctx, sessionId) {
  const t0 = deps.now();
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  let row = await loadSessionAsync(ctx, sessionId);
  if (!row) {
    const foreign = [...STORE.sessions.values()].find((s) => s.id === sessionId);
    if (foreign && (foreign.tenant_id !== ctx.tenantId || foreign.user_id !== ctx.userId)) {
      return { ok: false, error: "not_found" };
    }
    row = {
      id: sessionId || STORE.rid(),
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      provider: "unknown",
      speaking: false,
      interrupted: true,
      created_at: new Date(deps.now()).toISOString()
    };
    STORE.sessions.set(STORE.keyOf(ctx, row.id), row);
  }
  row.interrupted = true;
  row.speaking = false;
  row.interrupted_at = t0;
  await STORE.persistSession(row).catch(() => null);
  const latency = deps.now() - t0;
  return { ok: true, interrupted: true, latency_ms: latency, barge_in_ms: BARGE_IN_MS, within_budget: latency < BARGE_IN_MS };
}

async function handleToolCall(ctx, input) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const tool = String(src.name || src.tool || "");
  if (!tool) return { ok: false, error: "missing_tool" };
  const args = src.arguments || src.args || {};
  if (src.approved === true && !src.approvalId && !src.approval_id) {
    return { ok: false, error: "approval_required", spoof_rejected: true };
  }
  const gate = await SAFETY.guard(ctx, {
    tool,
    args,
    approvalId: src.approvalId || src.approval_id
  });
  if (!gate || !gate.ok) {
    return {
      ok: false,
      error: (gate && gate.error) || "approval_required",
      approval: gate && gate.approval,
      card: gate && gate.card,
      needs_approval: true
    };
  }
  return { ok: true, allowed: true, tool, decision: gate.decision || "allow" };
}

async function sessionStatus(ctx, sessionId) {
  const row = await loadSessionAsync(ctx, sessionId);
  if (!row) return { ok: false, error: "not_found" };
  return {
    ok: true,
    session_id: row.id,
    provider: row.provider,
    speaking: !!row.speaking,
    interrupted: !!row.interrupted,
    expires_at: row.expires_at
  };
}

module.exports = {
  BARGE_IN_MS,
  mintSession,
  interrupt,
  markSpeaking,
  handleToolCall,
  sessionStatus,
  loadSession,
  setFetch,
  leakCheck,
  deps
};
