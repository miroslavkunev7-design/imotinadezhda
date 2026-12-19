// Stage 11 Twilio SMS: X-Twilio-Signature, inbound thread, approval-gated outbound.
"use strict";

const C = require("./crypto.js");
const ROUTER = require("./router.js");
const P = require("../runtime/persist.js");
const HOOKS = require("../routines/webhooks.js");

function parseForm(rawBody) {
  const text = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "");
  const out = Object.create(null);
  if (!text) return out;
  if (text.trim().charAt(0) === "{") {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        Object.keys(parsed).forEach((k) => {
          if (k === "__proto__" || k === "constructor" || k === "prototype") return;
          out[k] = parsed[k];
        });
      }
      return out;
    } catch (e) {
      return out;
    }
  }
  try {
    const params = new URLSearchParams(text);
    params.forEach((v, k) => {
      if (!k || k === "__proto__" || k === "constructor" || k === "prototype") return;
      out[k] = v;
    });
  } catch (e) {
    return Object.create(null);
  }
  return out;
}

function signedPayload(url, params) {
  const keys = Object.keys(params || {}).sort();
  let s = String(url || "");
  keys.forEach((k) => { s += k + String(params[k] == null ? "" : params[k]); });
  return s;
}

function webhookUrl(opts) {
  if (process.env.TWILIO_WEBHOOK_URL) return process.env.TWILIO_WEBHOOK_URL;
  if (opts && opts.url) return opts.url;
  const headers = (opts && opts.headers) || {};
  const proto = C.header(headers, "x-forwarded-proto") || "https";
  const host = C.header(headers, "x-forwarded-host") || C.header(headers, "host");
  const path = (opts && opts.path) || "";
  if (host) return proto + "://" + host + path;
  return "";
}

function verify(rawBody, headers, opts) {
  const token = process.env.TWILIO_AUTH_TOKEN || "";
  if (!token) {
    if (P.isProd() || (opts && opts.requireSecret)) return { ok: false, status: 503, error: "secret_unconfigured" };
    return { ok: false, status: 401, error: "secret_unconfigured" };
  }
  const sig = C.header(headers, "x-twilio-signature");
  if (!sig) return { ok: false, status: 401, error: "missing_signature" };
  const params = parseForm(rawBody);
  const url = webhookUrl(Object.assign({}, opts || {}, { headers: headers || (opts && opts.headers) }));
  const expected = C.hmacB64(token, signedPayload(url, params), "sha1");
  if (!C.safeEqual(sig, expected)) return { ok: false, status: 401, error: "invalid_signature" };
  return { ok: true, params };
}

async function resolveCtx(headers, opts) {
  if (!P.isProd() && (process.env.TED_CHANNEL_TEST === "1" || process.env.TED_ROUTINE_TEST === "1")) {
    if (opts && opts.ctx && ROUTER.ctxOk(opts.ctx)) return opts.ctx;
    const tenantId = (opts && (opts.tenantId || opts.tenant_id)) || C.header(headers, "x-tenant-id");
    const userId = (opts && (opts.userId || opts.user_id)) || C.header(headers, "x-user-id");
    if (tenantId && userId) return { tenantId, userId, test: true };
  }
  return HOOKS.resolveWebhookTenant("sms", headers);
}

async function handleInbound(rawBody, headers, opts) {
  const verified = verify(rawBody, headers, opts);
  if (!verified.ok) return verified;
  const params = verified.params || parseForm(rawBody);
  const ctx = await resolveCtx(headers, opts);
  if (!ROUTER.ctxOk(ctx)) {
    const status = P.isProd() && !HOOKS.mappingConfigured() ? 503 : 401;
    return { ok: false, status, error: status === 503 ? "webhook_unmapped" : "tenant_unresolved" };
  }
  const inbound = await ROUTER.ingestInbound(ctx, {
    kind: "sms",
    externalId: params.MessageSid || params.SmsSid || params.SmsMessageSid,
    text: params.Body || params.body || "",
    from: params.From || params.from,
    to: params.To || params.to,
    title: "SMS " + (params.From || "")
  });
  return Object.assign({ ok: true }, inbound);
}

async function sendSms(ctx, input) {
  return ROUTER.sendOutbound(ctx, Object.assign({ kind: "sms" }, input || {}), async () => {
    const sid = process.env.TWILIO_ACCOUNT_SID || "";
    const token = process.env.TWILIO_AUTH_TOKEN || "";
    const from = process.env.TWILIO_FROM || process.env.TWILIO_PHONE || "";
    if (!sid || !token || !from) {
      if (P.isProd() && process.env.TED_CHANNEL_TEST !== "1") return { ok: false, error: "twilio_unconfigured" };
      return { ok: true, mocked: true, externalId: "sms-mock" };
    }
    try {
      const body = new URLSearchParams({ To: input.to, From: from, Body: input.text || input.body || "" });
      const auth = Buffer.from(sid + ":" + token).toString("base64");
      const r = await fetch("https://api.twilio.com/2010-04-01/Accounts/" + encodeURIComponent(sid) + "/Messages.json", {
        method: "POST",
        headers: { Authorization: "Basic " + auth, "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: AbortSignal.timeout(10000)
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: "twilio_failed" };
      return { ok: true, externalId: json.sid };
    } catch (e) {
      return { ok: false, error: "twilio_unavailable" };
    }
  });
}

module.exports = { verify, handleInbound, sendSms, parseForm, signedPayload, webhookUrl };
