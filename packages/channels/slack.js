// Stage 11 Slack: app_mention, message.im, thread_ts, signature + 5-min replay, URL challenge.
"use strict";

const C = require("./crypto.js");
const ROUTER = require("./router.js");
const P = require("../runtime/persist.js");
const HOOKS = require("../routines/webhooks.js");

const REPLAY_MS = 5 * 60 * 1000;

function verify(rawBody, headers, opts) {
  return HOOKS.verifySignature("slack", rawBody, headers, opts);
}

function parse(rawBody) {
  const text = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "");
  try { return JSON.parse(text || "{}"); } catch (e) { return {}; }
}

function isChallenge(payload) {
  return payload && (payload.type === "url_verification" || payload.challenge);
}

function eventOf(payload) {
  const ev = (payload && payload.event) || payload || {};
  return ev;
}

function accepts(ev) {
  const type = String((ev && ev.type) || "");
  if (type === "app_mention") return true;
  if (type === "message" && (ev.channel_type === "im" || ev.channel_type === "mpim")) return true;
  if (type === "message.im") return true;
  return false;
}

function threadTs(ev) {
  return (ev && (ev.thread_ts || ev.ts)) || null;
}

async function resolveCtx(headers, opts) {
  if (!P.isProd() && (process.env.TED_CHANNEL_TEST === "1" || process.env.TED_ROUTINE_TEST === "1")) {
    if (opts && opts.ctx && ROUTER.ctxOk(opts.ctx)) return opts.ctx;
    const tenantId = (opts && (opts.tenantId || opts.tenant_id)) || C.header(headers, "x-tenant-id");
    const userId = (opts && (opts.userId || opts.user_id)) || C.header(headers, "x-user-id");
    if (tenantId && userId) return { tenantId, userId, test: true };
  }
  return HOOKS.resolveWebhookTenant("slack", headers);
}

async function handleEvent(rawBody, headers, opts) {
  const verified = verify(rawBody, headers, opts);
  if (!verified.ok) return verified;
  const payload = parse(rawBody);
  if (isChallenge(payload)) {
    return { ok: true, challenge: payload.challenge, type: "url_verification" };
  }
  const ev = eventOf(payload);
  if (!accepts(ev)) return { ok: true, ignored: true, type: ev.type || payload.type };
  if (ev.bot_id || ev.subtype === "bot_message") return { ok: true, ignored: true, reason: "bot" };
  const ctx = await resolveCtx(headers, opts);
  if (!ROUTER.ctxOk(ctx)) {
    const status = P.isProd() && !HOOKS.mappingConfigured() ? 503 : 401;
    return { ok: false, status, error: status === 503 ? "webhook_unmapped" : "tenant_unresolved" };
  }
  const ts = threadTs(ev);
  const inbound = await ROUTER.ingestInbound(ctx, {
    kind: "slack",
    externalId: ev.client_msg_id || ev.event_ts || ev.ts || payload.event_id,
    text: ev.text || "",
    team: payload.team_id || ev.team,
    channel: ev.channel,
    thread_ts: ts,
    ts: ev.ts,
    title: ev.text ? String(ev.text).slice(0, 80) : "Slack"
  });
  return Object.assign({ ok: true, thread_ts: ts, event: ev.type }, inbound);
}

async function postMessage(ctx, input) {
  return ROUTER.sendOutbound(ctx, Object.assign({ kind: "slack" }, input || {}), async () => {
    const token = process.env.SLACK_BOT_TOKEN || "";
    if (!token) {
      if (P.isProd() && process.env.TED_CHANNEL_TEST !== "1") return { ok: false, error: "slack_unconfigured" };
      return { ok: true, mocked: true, externalId: "slack-mock" };
    }
    const body = {
      channel: input.to || input.channel,
      text: input.text || input.body || "",
      thread_ts: input.thread_ts || input.threadTs || undefined
    };
    try {
      const r = await fetch("https://slack.com/api/chat.postMessage", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000)
      });
      const json = await r.json().catch(() => ({}));
      if (!json.ok) return { ok: false, error: json.error || "slack_post_failed" };
      return { ok: true, externalId: json.ts, channel: json.channel };
    } catch (e) {
      return { ok: false, error: "slack_unavailable" };
    }
  });
}

module.exports = {
  REPLAY_MS, verify, parse, isChallenge, accepts, threadTs, handleEvent, postMessage, resolveCtx
};
