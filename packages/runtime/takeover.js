// Browser takeover state machine: pause on login/2FA/captcha/payment, signed stream, handback/resume.
"use strict";

const crypto = require("crypto");
const P = require("./persist.js");
const BROWSER = require("./browser.js");
const DESKTOP = require("./desktop.js");
const SANDBOX = require("./sandbox.js");

const TOKEN_TTL_MS = 120 * 1000;
const usedTokens = new Map();

function signingSecret() {
  const s = process.env.SANDBOX_SECRET || process.env.TED_SANDBOX_SECRET || process.env.CLOUD_BROWSER_SECRET || process.env.ENCRYPTION_KEY || process.env.TED_OAUTH_SECRET || "";
  if (s) return s;
  if (P.isProd()) return "";
  if (process.env.TED_SANDBOX_TEST === "1") return process.env.TED_SANDBOX_TEST_SECRET || "";
  return "";
}

function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function signToken(payload) {
  const secret = signingSecret();
  if (!secret) return null;
  const body = Object.assign({}, payload, { exp: payload.exp || (Date.now() + TOKEN_TTL_MS), jti: payload.jti || crypto.randomBytes(12).toString("hex") });
  const raw = b64url(JSON.stringify(body));
  const mac = crypto.createHmac("sha256", secret).update(raw).digest();
  const iv = crypto.randomBytes(12);
  const key = crypto.createHash("sha256").update("ted-sandbox-stream|" + secret).digest();
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(Buffer.from(raw, "utf8")), c.final()]);
  return "v1." + Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64url") + "." + b64url(mac);
}

function verifyToken(token, expect) {
  const secret = signingSecret();
  if (!secret || typeof token !== "string") return { ok: false, error: "invalid_token" };
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return { ok: false, error: "invalid_token" };
  try {
    const packed = Buffer.from(parts[1], "base64url");
    const key = crypto.createHash("sha256").update("ted-sandbox-stream|" + secret).digest();
    const d = crypto.createDecipheriv("aes-256-gcm", key, packed.subarray(0, 12));
    d.setAuthTag(packed.subarray(12, 28));
    const raw = Buffer.concat([d.update(packed.subarray(28)), d.final()]).toString("utf8");
    const expectMac = crypto.createHmac("sha256", secret).update(raw).digest();
    const gotMac = Buffer.from(parts[2], "base64url");
    if (gotMac.length !== expectMac.length || !crypto.timingSafeEqual(gotMac, expectMac)) return { ok: false, error: "bad_mac" };
    const payload = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!payload.exp || payload.exp < Date.now()) return { ok: false, error: "expired" };
    if (expect) {
      if (expect.tenantId && payload.tenantId !== expect.tenantId) return { ok: false, error: "forbidden" };
      if (expect.userId && payload.userId !== expect.userId) return { ok: false, error: "forbidden" };
      if (expect.sessionId && payload.sessionId !== expect.sessionId) return { ok: false, error: "forbidden" };
      if (expect.kind && payload.kind !== expect.kind) return { ok: false, error: "kind" };
    }
    if (payload.jti && usedTokens.has(payload.jti) && payload.kind === "takeover") {
      return { ok: false, error: "replay" };
    }
    return { ok: true, payload };
  } catch (e) {
    return { ok: false, error: "invalid_token" };
  }
}

function iceServers() {
  const turn = process.env.TURN_URL || "";
  const secret = process.env.TURN_SECRET || "";
  const servers = [{ urls: "stun:stun.l.google.com:19302" }];
  if (turn && secret) {
    const username = String(Math.floor(Date.now() / 1000) + 120);
    const credential = crypto.createHmac("sha1", secret).update(username).digest("base64");
    servers.push({ urls: turn, username, credential });
  } else if (turn) {
    servers.push({ urls: turn });
  }
  return servers;
}

function liveOf(ctx, agentId) {
  return BROWSER.getLive(ctx, agentId || "dot");
}

async function persistLive(live) {
  if (live) await BROWSER.persistSession(live);
}

async function inspectAndPause(ctx, opts) {
  const opened = await BROWSER.openBrowser(ctx, opts);
  if (!opened.ok) return opened;
  const live = liveOf(ctx, opts && opts.agentId);
  const pause = opened.pause || BROWSER.detectPause(opened.view || {});
  if (pause.pause) {
    live.takeover_state = "paused";
    live.paused_reason = pause.reason;
    live.status = "paused";
    await persistLive(live);
  }
  return Object.assign({}, opened, { session: BROWSER.publicSession(live), pause });
}

async function startTakeover(ctx, opts) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  if (!signingSecret()) return { ok: false, error: "signing_secret_required" };
  const opened = await inspectAndPause(ctx, opts);
  if (!opened.ok) return opened;
  const live = liveOf(ctx, opts && opts.agentId);
  live.takeover_state = "takeover";
  live.status = "takeover";
  const token = signToken({
    kind: "takeover",
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    sessionId: live.id,
    agentId: live.agent_id
  });
  const stream = signToken({
    kind: "stream",
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    sessionId: live.id,
    agentId: live.agent_id
  });
  live.takeover_url = "/api/tools?action=sandbox_stream&token=" + encodeURIComponent(stream);
  await persistLive(live);
  const shot = await DESKTOP.screenshotDisplay(ctx, live.agent_id).catch(() => null);
  return {
    ok: true,
    session: BROWSER.publicSession(live),
    takeover_token: token,
    stream_token: stream,
    stream: {
      kind: shot && shot.shot ? "screenshot" : "novnc",
      url: live.takeover_url,
      iceServers: iceServers(),
      webrtc: !!(process.env.TURN_URL),
      display: live.display
    },
    view: opened.view,
    pause: opened.pause
  };
}

async function attachTakeover(ctx, token, opts) {
  const live = liveOf(ctx, opts && opts.agentId);
  if (!live) return { ok: false, error: "not_found" };
  const verified = verifyToken(token, { tenantId: ctx.tenantId, userId: ctx.userId, sessionId: live.id, kind: "takeover" });
  if (!verified.ok) return verified;
  if (verified.payload.jti) usedTokens.set(verified.payload.jti, Date.now());
  live.takeover_state = "takeover";
  live.status = "takeover";
  await persistLive(live);
  return { ok: true, session: BROWSER.publicSession(live) };
}

async function handback(ctx, opts) {
  const live = liveOf(ctx, opts && opts.agentId);
  if (!live) return { ok: false, error: "not_found" };
  if (live.tenant_id !== ctx.tenantId || live.user_id !== ctx.userId) return { ok: false, error: "forbidden" };
  live.takeover_state = "resuming";
  await persistLive(live);
  const snap = await BROWSER.look(ctx, opts);
  const pause = BROWSER.detectPause({
    url: snap.view && snap.view.url,
    title: snap.view && snap.view.title,
    text: snap.view && snap.view.text,
    html: snap.view && snap.view.html
  });
  if (pause.pause) {
    live.takeover_state = "paused";
    live.paused_reason = pause.reason;
    live.status = "paused";
    await persistLive(live);
    return { ok: true, resumed: false, session: BROWSER.publicSession(live), pause, view: snap.view };
  }
  live.takeover_state = "running";
  live.paused_reason = null;
  live.status = "running";
  await persistLive(live);
  return { ok: true, resumed: true, session: BROWSER.publicSession(live), view: snap.view };
}

async function streamInfo(ctx, token, opts) {
  const live = liveOf(ctx, opts && opts.agentId);
  const verified = token ? verifyToken(token, { tenantId: ctx.tenantId, userId: ctx.userId, kind: "stream" }) : { ok: true };
  if (token && !verified.ok) return verified;
  if (live && verified.payload && verified.payload.sessionId && verified.payload.sessionId !== live.id) {
    return { ok: false, error: "forbidden" };
  }
  const look = live ? await BROWSER.look(ctx, opts) : { view: null };
  const box = await SANDBOX.statusBox(ctx);
  return {
    ok: true,
    session: live ? BROWSER.publicSession(live) : null,
    sandbox: box.sandbox,
    view: look.view || null,
    iceServers: iceServers(),
    fallback: "screenshot"
  };
}

async function evalTakeover(ctx, html, opts) {
  const page = await BROWSER.setPageContent(ctx, html, opts);
  if (!page.ok) return page;
  if (page.pause && page.pause.pause) {
    const started = await startTakeover(ctx, opts);
    return Object.assign({ eval: true, paused: true }, started, { pause: page.pause });
  }
  return Object.assign({ eval: true, paused: false }, page);
}

function resetTakeover() {
  usedTokens.clear();
}

module.exports = {
  TOKEN_TTL_MS,
  signingSecret,
  signToken,
  verifyToken,
  iceServers,
  inspectAndPause,
  startTakeover,
  attachTakeover,
  handback,
  streamInfo,
  evalTakeover,
  resetTakeover
};
