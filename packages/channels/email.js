// Stage 11 inbound Dot email: Resend/Postmark/SendGrid signatures, SPF/DKIM/DMARC, threading.
"use strict";

const C = require("./crypto.js");
const ROUTER = require("./router.js");
const P = require("../runtime/persist.js");
const HOOKS = require("../routines/webhooks.js");

const REPLAY_MS = 5 * 60 * 1000;

function parse(rawBody) {
  const text = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "");
  try { return JSON.parse(text || "{}"); } catch (e) { return { text }; }
}

function detectProvider(headers, payload) {
  if (C.header(headers, "svix-signature") || C.header(headers, "resend-signature")) return "resend";
  if (C.header(headers, "x-postmark-signature") || (payload && payload.MessageID && payload.From)) return "postmark";
  if (C.header(headers, "x-twilio-email-event-webhook-signature") || C.header(headers, "x-sendgrid-signature")) return "sendgrid";
  return "generic";
}

function headerBag(payload, headers) {
  const h = Object.assign({}, headers || {});
  const src = (payload && (payload.headers || (payload.data && payload.data.headers))) || {};
  if (Array.isArray(src)) {
    src.forEach((row) => {
      if (row && row.name) h[row.name] = row.value;
    });
  } else if (src && typeof src === "object") {
    Object.keys(src).forEach((k) => { h[k] = src[k]; });
  }
  return h;
}

function authResult(headers) {
  const blob = [
    C.header(headers, "authentication-results"),
    C.header(headers, "received-spf"),
    C.header(headers, "x-spam-status")
  ].join(" ");
  function pick(name) {
    const m = blob.match(new RegExp("\\b" + name + "=(pass|fail|softfail|neutral|none|temperror|permerror)", "i"));
    return m ? m[1].toLowerCase() : "";
  }
  const spf = pick("spf") || (/pass/i.test(C.header(headers, "received-spf")) ? "pass" : "");
  const dkim = pick("dkim");
  const dmarc = pick("dmarc");
  const failed = [spf, dkim, dmarc].some((v) => v === "fail" || v === "softfail" || v === "permerror");
  return { spf, dkim, dmarc, failed, blob: blob.slice(0, 500) };
}

function verifyResend(raw, headers, secret, now) {
  const id = C.header(headers, "svix-id") || C.header(headers, "webhook-id");
  const ts = C.header(headers, "svix-timestamp") || C.header(headers, "webhook-timestamp");
  const sig = C.header(headers, "svix-signature") || C.header(headers, "resend-signature");
  if (!id || !ts || !sig) return { ok: false, status: 401, error: "missing_signature" };
  const tsMs = C.parseTs(ts);
  if (!C.replayOk(tsMs, now, REPLAY_MS)) return { ok: false, status: 401, error: "replay" };
  const key = secret.startsWith("whsec_") ? Buffer.from(secret.slice(6), "base64") : secret;
  const signed = id + "." + ts + "." + raw.toString("utf8");
  const expected = C.hmacB64(key, signed);
  const candidates = sig.split(" ").map((p) => p.replace(/^v1,/, "").trim()).filter(Boolean);
  const matched = candidates.some((c) => C.safeEqual(c, expected));
  if (!matched) return { ok: false, status: 401, error: "invalid_signature" };
  return { ok: true, provider: "resend" };
}

function verifyHmac(raw, headers, secret, now, sigHeader, tsHeader) {
  const sig = C.header(headers, sigHeader) || C.header(headers, "x-email-signature") || C.header(headers, "x-webhook-signature");
  const ts = C.header(headers, tsHeader) || C.header(headers, "x-email-timestamp") || C.header(headers, "x-webhook-timestamp");
  if (!sig || !ts) return { ok: false, status: 401, error: "missing_signature" };
  const tsMs = C.parseTs(ts);
  if (!C.replayOk(tsMs, now, REPLAY_MS)) return { ok: false, status: 401, error: "replay" };
  const signed = String(ts) + "." + raw.toString("utf8");
  const hex = C.hmacHex(secret, signed);
  const b64 = C.hmacB64(secret, signed);
  const given = sig.replace(/^sha256=/i, "");
  if (!C.safeEqual(given, hex) && !C.safeEqual(given, b64)) return { ok: false, status: 401, error: "invalid_signature" };
  return { ok: true };
}

function verify(rawBody, headers, opts) {
  const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ""), "utf8");
  const now = (opts && opts.now) || Date.now();
  const payload = parse(raw);
  const provider = detectProvider(headers, payload);
  const secret = provider === "resend" ? (process.env.RESEND_WEBHOOK_SECRET || "")
    : provider === "postmark" ? (process.env.POSTMARK_WEBHOOK_SECRET || "")
    : provider === "sendgrid" ? (process.env.SENDGRID_WEBHOOK_SECRET || "")
    : (process.env.EMAIL_WEBHOOK_SECRET || "");
  if (!secret) {
    if (P.isProd() || (opts && opts.requireSecret)) return { ok: false, status: 503, error: "secret_unconfigured" };
    return { ok: false, status: 401, error: "secret_unconfigured" };
  }
  if (provider === "resend") return verifyResend(raw, headers, secret, now);
  if (provider === "postmark") return Object.assign(verifyHmac(raw, headers, secret, now, "x-postmark-signature", "x-postmark-timestamp"), { provider: "postmark" });
  if (provider === "sendgrid") return Object.assign(verifyHmac(raw, headers, secret, now, "x-sendgrid-signature", "x-sendgrid-timestamp"), { provider: "sendgrid" });
  return Object.assign(verifyHmac(raw, headers, secret, now, "x-email-signature", "x-email-timestamp"), { provider: "generic" });
}

function fieldsOf(payload, headers) {
  const data = payload.data && typeof payload.data === "object" ? payload.data : payload;
  const bag = headerBag(payload, headers);
  const from = data.from || data.From || data.from_email || C.header(bag, "from");
  const to = data.to || data.To || C.header(bag, "to");
  const subject = data.subject || data.Subject || C.header(bag, "subject") || "";
  const text = data.text || data.TextBody || data.body || data.html || payload.text || "";
  const messageId = data.message_id || data.MessageID || data.messageId || C.header(bag, "message-id");
  const inReplyTo = data.in_reply_to || data.inReplyTo || C.header(bag, "in-reply-to");
  const references = data.references || C.header(bag, "references");
  return { from, to, subject, text, messageId, inReplyTo, references, bag };
}

async function resolveCtx(headers, opts) {
  if (!P.isProd() && (process.env.TED_CHANNEL_TEST === "1" || process.env.TED_ROUTINE_TEST === "1")) {
    if (opts && opts.ctx && ROUTER.ctxOk(opts.ctx)) return opts.ctx;
    const tenantId = (opts && (opts.tenantId || opts.tenant_id)) || C.header(headers, "x-tenant-id");
    const userId = (opts && (opts.userId || opts.user_id)) || C.header(headers, "x-user-id");
    if (tenantId && userId) return { tenantId, userId, test: true };
  }
  return HOOKS.resolveWebhookTenant("email", headers);
}

function addressedToTed(fields) {
  const to = String(fields.to || "").toLowerCase();
  const dest = String(process.env.TED_INBOUND_EMAIL || process.env.MAIL_FROM || "ted@imotinadezhda.bg").toLowerCase();
  if (!to) return false;
  return to.indexOf("ted@") !== -1 || to.indexOf(dest) !== -1 || /dot@|office@imotinadezhda/.test(to);
}

async function handleInbound(rawBody, headers, opts) {
  const verified = verify(rawBody, headers, opts);
  if (!verified.ok) return verified;
  const payload = parse(rawBody);
  const fields = fieldsOf(payload, headers);
  const auth = authResult(fields.bag);
  if (auth.failed) return { ok: false, status: 401, error: "email_auth_failed", auth };
  const ctx = await resolveCtx(headers, opts);
  if (!ROUTER.ctxOk(ctx)) {
    const status = P.isProd() && !HOOKS.mappingConfigured() ? 503 : 401;
    return { ok: false, status, error: status === 503 ? "webhook_unmapped" : "tenant_unresolved" };
  }
  const inbound = await ROUTER.ingestInbound(ctx, {
    kind: "email",
    externalId: fields.messageId || payload.id || (payload.data && payload.data.email_id),
    text: fields.text,
    subject: fields.subject,
    title: fields.subject,
    from: fields.from,
    inReplyTo: fields.inReplyTo,
    references: fields.references,
    messageId: fields.messageId
  });
  let task = null;
  if (!inbound.duplicate && addressedToTed(fields)) {
    task = ROUTER.createTask(ctx, { title: "Имейл: " + (fields.subject || fields.from || "входящо"), source: "email" });
  }
  return Object.assign({ ok: true, provider: verified.provider, auth, task }, inbound);
}

async function sendMail(ctx, input) {
  return ROUTER.sendOutbound(ctx, Object.assign({ kind: "email" }, input || {}), async () => {
    const key = process.env.RESEND_API_KEY || "";
    if (!key) {
      if (P.isProd() && process.env.TED_CHANNEL_TEST !== "1") return { ok: false, error: "resend_unconfigured" };
      return { ok: true, mocked: true, externalId: "email-mock" };
    }
    try {
      const from = process.env.MAIL_FROM || "office@imotinadezhda.bg";
      const body = {
        from,
        to: [input.to],
        subject: input.subject || "(без тема)",
        text: input.text || input.body || ""
      };
      if (input.inReplyTo) body.headers = { "In-Reply-To": input.inReplyTo, References: input.references || input.inReplyTo };
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000)
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: "resend_failed" };
      return { ok: true, externalId: json.id };
    } catch (e) {
      return { ok: false, error: "resend_unavailable" };
    }
  });
}

module.exports = {
  verify, handleInbound, sendMail, authResult, fieldsOf, detectProvider, addressedToTed, parse
};
