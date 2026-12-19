// Stage 12 outbound phone: Twilio Voice / ConversationRelay. Approval required on every call.
"use strict";

const C = require("../channels/crypto.js");
const P = require("../runtime/persist.js");
const SAFETY = require("../safety/index.js");
const FENCE = require("../safety/fence.js");
const HOOKS = require("../routines/webhooks.js");
const STORE = require("./store.js");

const deps = {
  fetch: (u, i) => globalThis.fetch(u, i)
};

function setFetch(fn) {
  deps.fetch = typeof fn === "function" ? fn : ((u, i) => globalThis.fetch(u, i));
}

function fromNumber() {
  return process.env.TWILIO_PHONE_NUMBER || process.env.TWILIO_FROM || process.env.TWILIO_PHONE || "";
}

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
  if (process.env.TWILIO_VOICE_WEBHOOK_URL) return process.env.TWILIO_VOICE_WEBHOOK_URL;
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
  if (!P.isProd() && (process.env.TED_VOICE_TEST === "1" || process.env.TED_CHANNEL_TEST === "1")) {
    if (opts && opts.ctx && P.ctxOk(opts.ctx)) return opts.ctx;
    const tenantId = (opts && (opts.tenantId || opts.tenant_id)) || C.header(headers, "x-tenant-id");
    const userId = (opts && (opts.userId || opts.user_id)) || C.header(headers, "x-user-id");
    if (tenantId && userId) return { tenantId, userId, test: true };
  }
  const phone = await HOOKS.resolveWebhookTenant("phone", headers);
  if (phone) return phone;
  return HOOKS.resolveWebhookTenant("sms", headers);
}

function callArgs(input) {
  const src = input && typeof input === "object" ? input : {};
  return {
    to: String(src.to || src.to_number || "").trim(),
    purpose: String(src.purpose || src.text || "").trim()
  };
}

async function requireApprovedCall(ctx, input) {
  const args = callArgs(input);
  if (!args.to) return { ok: false, error: "missing_to" };
  if (input && input.approved === true && !(input.approvalId || input.approval_id)) {
    return { ok: false, error: "approval_required", spoof_rejected: true };
  }
  const approvalId = input && (input.approvalId || input.approval_id);
  if (!approvalId) {
    const gate = await SAFETY.guard(ctx, { tool: "phone.call", args });
    return { ok: false, error: "approval_required", approval: gate && gate.approval, card: gate && gate.card };
  }
  const rec = await SAFETY.loadApproval(ctx, approvalId);
  if (!rec) return { ok: false, error: "approval_required" };
  if (rec.tenant_id !== ctx.tenantId || rec.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  if (rec.state !== "approved" && rec.state !== "resumed") return { ok: false, error: "approval_required", state: rec.state };
  const consumed = await SAFETY.consumeApproval(ctx, "phone.call", args, approvalId);
  if (!consumed.ok) return { ok: false, error: consumed.error || "approval_required" };
  return { ok: true, approval: consumed.record, args };
}

function twiml() {
  const relay = process.env.TWILIO_CONVERSATION_RELAY_URL || process.env.TED_VOICE_RELAY_URL || "";
  if (relay) {
    return '<?xml version="1.0" encoding="UTF-8"?><Response><Connect><ConversationRelay url="' +
      String(relay).replace(/"/g, "") + '" /></Connect></Response>';
  }
  return '<?xml version="1.0" encoding="UTF-8"?><Response><Say language="bg-BG">Тед се свърза. Моля, изчакайте.</Say></Response>';
}

async function placeCall(ctx, input) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const gate = await requireApprovedCall(ctx, input || {});
  if (!gate.ok) return gate;
  const sid = process.env.TWILIO_ACCOUNT_SID || "";
  const token = process.env.TWILIO_AUTH_TOKEN || "";
  const from = fromNumber();
  if (!sid || !token || !from) return { ok: false, status: 501, error: "not_implemented" };
  const now = new Date().toISOString();
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    to_number: gate.args.to,
    purpose: gate.args.purpose,
    status: "queued",
    approval_id: gate.approval && gate.approval.id,
    transcript: null,
    summary: null,
    duration_s: null,
    created_at: now,
    updated_at: now
  };
  STORE.cacheRow(STORE.calls, ctx, row);
  await STORE.persistCall(row);
  try {
    const voiceUrl = process.env.TWILIO_VOICE_WEBHOOK_URL || process.env.TWILIO_WEBHOOK_URL || "";
    const body = new URLSearchParams({ To: gate.args.to, From: from });
    if (voiceUrl) body.set("Url", voiceUrl);
    else body.set("Twiml", twiml());
    if (voiceUrl) body.set("StatusCallback", voiceUrl);
    const auth = Buffer.from(sid + ":" + token).toString("base64");
    const r = await deps.fetch("https://api.twilio.com/2010-04-01/Accounts/" + encodeURIComponent(sid) + "/Calls.json", {
      method: "POST",
      headers: { Authorization: "Basic " + auth, "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(12000)
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      row.status = "failed";
      row.updated_at = new Date().toISOString();
      await STORE.persistCall(row);
      return { ok: false, status: 502, error: "twilio_failed" };
    }
    row.twilio_sid = json.sid || null;
    row.status = json.status || "queued";
    row.updated_at = new Date().toISOString();
    await STORE.persistCall(row);
    return { ok: true, call: STORE.publicCall(row) };
  } catch (e) {
    row.status = "failed";
    row.updated_at = new Date().toISOString();
    await STORE.persistCall(row);
    return { ok: false, status: 502, error: "twilio_unavailable" };
  }
}

async function handleWebhook(rawBody, headers, opts) {
  const verified = verify(rawBody, headers, opts);
  if (!verified.ok) return verified;
  const params = verified.params || parseForm(rawBody);
  const eventId = params.CallSid || params.CallSidEvent || params.SequenceNumber;
  const existing = await STORE.findByExternal("call", params.CallSid);
  let ctx = existing ? { tenantId: existing.tenant_id, userId: existing.user_id } : await resolveCtx(headers, opts);
  if (!P.ctxOk(ctx)) {
    const status = P.isProd() && !HOOKS.mappingConfigured() ? 503 : 401;
    return { ok: false, status, error: status === 503 ? "webhook_unmapped" : "tenant_unresolved" };
  }
  if (eventId && await STORE.seenEvent(ctx, "call:" + eventId + ":" + (params.CallStatus || params.EventType || "evt"))) {
    return { ok: true, duplicate: true };
  }
  if (eventId) await STORE.rememberEvent(ctx, "call:" + eventId + ":" + (params.CallStatus || params.EventType || "evt"), "phone");
  let row = existing;
  if (!row) {
    const now = new Date().toISOString();
    row = {
      id: STORE.rid(),
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      to_number: params.To || params.to || null,
      purpose: params.purpose || null,
      status: params.CallStatus || "in-progress",
      twilio_sid: params.CallSid || null,
      created_at: now,
      updated_at: now
    };
  }
  row.status = params.CallStatus || row.status;
  if (params.CallDuration) row.duration_s = Number(params.CallDuration) || row.duration_s;
  const speech = params.SpeechResult || params.TranscriptionText || params.UnstableSpeechResult || "";
  if (speech) {
    const fenced = FENCE.fence("phone", speech);
    row.transcript = { text: speech, fenced, at: new Date().toISOString() };
    row.fenced = fenced;
  }
  row.updated_at = new Date().toISOString();
  STORE.cacheRow(STORE.calls, ctx, row);
  await STORE.persistCall(row);
  return { ok: true, call: STORE.publicCall(row), twiml: params.CallStatus ? null : twiml(), fenced: row.fenced || null };
}

async function listCalls(ctx) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const rows = await STORE.loadCalls(ctx);
  return { ok: true, calls: rows.map(STORE.publicCall) };
}

module.exports = {
  verify, parseForm, signedPayload, webhookUrl, fromNumber,
  placeCall, handleWebhook, listCalls, requireApprovedCall, setFetch, twiml
};
