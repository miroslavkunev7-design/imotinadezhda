// Stage 11 CRM widget + isolated Public Visitor Lead Bot.
// Lead bot has ZERO access to internal tools, connectors, vault, or secrets.
"use strict";

const fs = require("fs");
const path = require("path");
const SAFETY = require("../safety/index.js");
const FENCE = require("../safety/fence.js");
const RATE = require("../safety/rateLimit.js");
const STORE = require("./store.js");
const ROUTER = require("./router.js");

const LEAD_BUCKET = "widget_lead";
const LEAD_MAX = 8;

function sdkSource() {
  return fs.readFileSync(path.join(__dirname, "widget-sdk.js"), "utf8");
}

function visitorKey(req, body) {
  const ip = (req && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"])) || "local";
  const sid = (body && (body.sessionId || body.session_id)) || "";
  return String(ip).split(",")[0].trim() + ":" + String(sid).slice(0, 80);
}

function rateLead(req, body) {
  return RATE.check({
    tenantId: "public",
    userId: visitorKey(req, body),
    bucket: LEAD_BUCKET,
    max: LEAD_MAX,
    windowMs: 60000
  });
}

function publicReply(text) {
  const t = String(text || "").toLowerCase();
  if (/наем|rent/.test(t)) return "Благодарим. Брокер ще се свърже за оглед под наем.";
  if (/куп|прода|sale|buy/.test(t)) return "Благодарим. Брокер ще се свърже за покупка или продажба.";
  return "Благодарим за запитването. Ще се свържем с вас.";
}

function leadBot(req, body) {
  const limited = rateLead(req, body);
  if (!limited.ok) return { ok: false, status: 429, error: "rate_limited", retryAfter: limited.retryAfter };
  const raw = String((body && (body.text || body.message)) || "").slice(0, 2000);
  const fenced = FENCE.fence("widget", raw);
  if (FENCE.looksLikeInjection(raw) || /vault|connector|tool_call|service.role|api[_-]?key/i.test(raw)) {
    return { ok: true, isolated: true, blocked: true, reply: "Моля, опишете търсения имот без служебни команди.", fenced };
  }
  const lead = {
    id: STORE.rid(),
    tenant_id: "public",
    user_id: visitorKey(req, body),
    name: String((body && body.name) || "").slice(0, 80),
    phone: String((body && body.phone) || "").slice(0, 40),
    text: raw,
    created_at: new Date().toISOString()
  };
  STORE.leads.set(lead.id, lead);
  return {
    ok: true,
    isolated: true,
    reply: publicReply(raw),
    lead: { id: lead.id, name: lead.name },
    fenced,
    tools: false,
    connectors: false,
    vault: false
  };
}

async function crmMessage(ctx, body) {
  if (!ROUTER.ctxOk(ctx)) return { ok: false, error: "forbidden" };
  return ROUTER.ingestInbound(ctx, {
    kind: "widget",
    externalId: body && (body.externalId || body.id),
    text: body && (body.text || body.message),
    sessionId: body && (body.sessionId || body.session_id),
    title: "CRM widget"
  });
}

function crmCapabilities() {
  return {
    collect: "/api/collect",
    upload: true,
    video: "/api/video",
    mail: "/api/email",
    event: "nd-data-changed",
    ash: "/mobile/ash.js"
  };
}

module.exports = {
  sdkSource, leadBot, crmMessage, crmCapabilities, visitorKey, rateLead, LEAD_MAX
};
