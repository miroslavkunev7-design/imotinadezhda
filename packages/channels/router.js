// Stage 11 channel router: tenant+user identity, thread_key, memory, dedup, quiet hours, approval.
"use strict";

const P = require("../runtime/persist.js");
const SAFETY = require("../safety/index.js");
const FENCE = require("../safety/fence.js");
const THROTTLE = require("../routines/throttle.js");
const STORE = require("./store.js");

const KINDS = ["slack", "teams", "email", "push", "sms", "widget"];

let memoryImpl = null;
let quietImpl = null;

function resetRouter() {
  STORE.resetStore();
}

function setMemory(fn) { memoryImpl = typeof fn === "function" ? fn : null; }
function setQuiet(fn) { quietImpl = typeof fn === "function" ? fn : null; }

function ctxOk(ctx) { return P.ctxOk(ctx); }

function identity(ctx, claimed) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  if (claimed) {
    const t = claimed.tenantId || claimed.tenant_id;
    const u = claimed.userId || claimed.user_id;
    if (t && String(t) !== String(ctx.tenantId)) return { ok: false, error: "forbidden" };
    if (u && String(u) !== String(ctx.userId)) return { ok: false, error: "forbidden" };
  }
  return { ok: true, tenantId: ctx.tenantId, userId: ctx.userId };
}

function normalizeKind(kind) {
  const k = String(kind || "").toLowerCase();
  return KINDS.includes(k) ? k : "";
}

function threadKey(kind, parts) {
  const p = parts || {};
  const k = normalizeKind(kind) || String(kind || "channel");
  if (k === "slack") {
    const team = p.team || p.team_id || "t";
    const channel = p.channel || p.channel_id || "c";
    const thread = p.thread_ts || p.threadTs || p.ts || p.event_ts || "root";
    return "slack:" + team + ":" + channel + ":" + thread;
  }
  if (k === "teams") {
    return "teams:" + String(p.conversationId || p.conversation_id || (p.conversation && p.conversation.id) || p.id || "conv");
  }
  if (k === "email") {
    const refs = String(p.references || p.References || "").trim().split(/\s+/).filter(Boolean);
    const root = p.inReplyTo || p.in_reply_to || p["In-Reply-To"] || refs[0] || p.messageId || p.message_id || p["Message-ID"] || p.from || "mail";
    return "email:" + String(root).replace(/[<>]/g, "").slice(0, 180);
  }
  if (k === "sms") return "sms:" + String(p.from || p.From || p.to || "sms");
  if (k === "push") return "push:" + String(p.userId || p.user_id || "user");
  if (k === "widget") return "widget:" + String(p.sessionId || p.session_id || p.visitorId || "anon");
  return k + ":" + String(p.key || p.id || "default");
}

async function ensureChannel(ctx, kind, externalId) {
  const k = normalizeKind(kind);
  await STORE.loadChannels(ctx);
  const existing = STORE.listMap(STORE.channels, ctx).find((c) => c.kind === k && (!externalId || c.external_id === externalId));
  if (existing) return existing;
  const now = new Date().toISOString();
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    kind: k,
    external_id: externalId || null,
    status: "active",
    created_at: now,
    updated_at: now
  };
  STORE.channels.set(STORE.keyOf(ctx, row.id), row);
  await STORE.persistChannel(row);
  return row;
}

async function ensureThread(ctx, kind, key, title, channelId) {
  await STORE.loadThreads(ctx);
  const found = STORE.listMap(STORE.threads, ctx).find((t) => t.kind === kind && t.thread_key === key);
  if (found) {
    found.updated_at = new Date().toISOString();
    await STORE.persistThread(found);
    STORE.threads.set(STORE.keyOf(ctx, found.id), found);
    return found;
  }
  const now = new Date().toISOString();
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    channel_id: channelId,
    kind,
    thread_key: key,
    title: title || key,
    status: "open",
    created_at: now,
    updated_at: now
  };
  const saved = await STORE.persistThread(row);
  STORE.threads.set(STORE.keyOf(ctx, saved.id), saved);
  return saved;
}

function dedupKey(ctx, kind, externalId) {
  return String(ctx.tenantId) + ":" + String(ctx.userId) + ":" + String(kind) + ":" + String(externalId || "");
}

async function seenExternal(ctx, kind, externalId, channelId) {
  if (!externalId) return null;
  const k = dedupKey(ctx, kind, externalId);
  if (STORE.dedup.has(k)) return STORE.dedup.get(k);
  await STORE.loadMessages(ctx);
  const row = STORE.listMap(STORE.messages, ctx).find((m) => m.external_id === externalId);
  if (row) return row;
  return STORE.findExternal(ctx, channelId, externalId);
}

async function remember(ctx, text, source) {
  const payload = { role: "user", text: String(text || ""), source: source || "channel" };
  if (memoryImpl) {
    try { await memoryImpl(ctx, payload); } catch (e) { /* memory hook must not drop inbound */ }
    return;
  }
  try {
    const MEM = require("../memory/index.js");
    if (MEM && MEM.ingestTurn) await MEM.ingestTurn(Object.assign({ forceLocal: true, source: source || "channel" }, ctx), [payload]);
  } catch (e) { /* optional */ }
}

function quietPrefs(ctx) {
  if (quietImpl) return quietImpl(ctx) || {};
  try {
    const ENG = require("../routines/index.js");
    const got = ENG.getQuietHours(ctx);
    if (got && got.ok && got.prefs) return got.prefs;
  } catch (e) { /* default quiet hours */ }
  return { timezone: "Europe/Sofia", quiet_hours: THROTTLE.DEFAULT_QUIET };
}

function inQuiet(ctx, now) {
  const prefs = quietPrefs(ctx);
  return THROTTLE.inQuietHours(now || new Date(), prefs.quiet_hours || prefs.quietHours, prefs.timezone || "Europe/Sofia");
}

function toolName(kind) {
  if (kind === "slack") return "slack.send";
  if (kind === "teams") return "teams.send";
  if (kind === "email") return "email.send";
  if (kind === "sms") return "sms.send";
  if (kind === "push") return "push.notify";
  return String(kind || "channel") + ".send";
}

async function approveOutbound(ctx, kind, args, approvalId) {
  const gate = await SAFETY.guard(ctx, {
    tool: toolName(kind),
    args: args || {},
    approvalId: approvalId || (args && (args.approvalId || args.approval_id))
  });
  if (gate && gate.ok) return gate;
  return { ok: false, error: (gate && gate.error) || "approval_required", approval: gate && gate.approval, card: gate && gate.card };
}

async function ingestInbound(ctx, input) {
  const idn = identity(ctx, input);
  if (!idn.ok) return idn;
  const kind = normalizeKind(input && input.kind);
  if (!kind) return { ok: false, error: "unknown_channel" };
  const externalId = input.externalId || input.external_id || input.id || null;
  const channel = await ensureChannel(ctx, kind, input.channelExternalId || input.channel_external_id);
  const prior = await seenExternal(ctx, kind, externalId, channel.id);
  if (prior) return { ok: true, duplicate: true, message: STORE.publicMessage(prior), thread: null };

  const rawText = String((input && (input.text || input.body || input.message)) || "");
  const fenced = FENCE.fence(kind, rawText);
  const injection = FENCE.looksLikeInjection(rawText);
  const key = input.thread_key || threadKey(kind, input);
  const thread = await ensureThread(ctx, kind, key, input.title || input.subject || key, channel.id);
  const now = new Date().toISOString();
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    channel_id: channel.id,
    thread_id: thread.id,
    kind,
    direction: "in",
    external_id: externalId,
    body: rawText.slice(0, 20000),
    fenced,
    status: injection ? "fenced" : "received",
    created_at: now
  };
  const persisted = await STORE.persistMessage(row);
  if (persisted && persisted.created === false) {
    const existing = await seenExternal(ctx, kind, externalId, channel.id);
    return { ok: true, duplicate: true, message: STORE.publicMessage(existing || row), thread: STORE.publicThread(thread) };
  }
  STORE.messages.set(STORE.keyOf(ctx, row.id), row);
  if (externalId) STORE.dedup.set(dedupKey(ctx, kind, externalId), row);
  await remember(ctx, fenced, kind);
  return {
    ok: true,
    duplicate: false,
    injection,
    fenced,
    channel: STORE.publicChannel(channel),
    thread: STORE.publicThread(thread),
    message: STORE.publicMessage(row)
  };
}

async function sendOutbound(ctx, input, deliver) {
  const idn = identity(ctx, input);
  if (!idn.ok) return idn;
  const kind = normalizeKind(input && input.kind);
  if (!kind) return { ok: false, error: "unknown_channel" };
  const now = (input && input.now) ? new Date(input.now) : new Date();
  if ((kind === "push" || kind === "sms") && inQuiet(ctx, now) && !(input && input.critical)) {
    const item = {
      id: STORE.rid(),
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      kind,
      body: String((input && (input.text || input.body)) || "").slice(0, 4000),
      deferred: true,
      created_at: now.toISOString()
    };
    STORE.rememberDeferred(ctx, item);
    return { ok: true, deferred: true, reason: "quiet_hours", item };
  }
  const args = {
    to: input.to || input.channel || input.recipients || "",
    text: input.text || input.body || "",
    subject: input.subject || "",
    thread_key: input.thread_key || threadKey(kind, input)
  };
  const gate = await approveOutbound(ctx, kind, args, input.approvalId || input.approval_id);
  if (!gate.ok) return gate;

  const channel = await ensureChannel(ctx, kind, input.channelExternalId);
  const thread = await ensureThread(ctx, kind, args.thread_key, input.title || args.thread_key, channel.id);
  let delivered = { ok: true, mocked: true };
  if (typeof deliver === "function") delivered = await deliver(ctx, Object.assign({}, input, args));
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    channel_id: channel.id,
    thread_id: thread.id,
    kind,
    direction: "out",
    external_id: delivered && delivered.externalId || null,
    body: String(args.text || "").slice(0, 20000),
    fenced: null,
    status: delivered && delivered.ok === false ? "failed" : "sent",
    created_at: new Date().toISOString()
  };
  STORE.messages.set(STORE.keyOf(ctx, row.id), row);
  await STORE.persistMessage(row);
  return {
    ok: delivered && delivered.ok !== false,
    sent: delivered && delivered.ok !== false,
    deferred: false,
    thread: STORE.publicThread(thread),
    message: STORE.publicMessage(row),
    delivery: delivered
  };
}

async function listChannels(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const rows = await STORE.loadChannels(ctx);
  return { ok: true, channels: rows.map(STORE.publicChannel) };
}

async function listThreads(ctx, kind) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const rows = (await STORE.loadThreads(ctx)).filter((t) => !kind || t.kind === kind).map(STORE.publicThread);
  return { ok: true, threads: rows };
}

async function listMessages(ctx, threadId) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const rows = (await STORE.loadMessages(ctx))
    .filter((m) => !threadId || m.thread_id === threadId)
    .map(STORE.publicMessage);
  return { ok: true, messages: rows };
}

function listTasks(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  return { ok: true, tasks: STORE.listMap(STORE.tasks, ctx) };
}

function createTask(ctx, fields) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    title: String((fields && fields.title) || "Задача").slice(0, 200),
    status: "queued",
    source: (fields && fields.source) || "channel",
    created_at: new Date().toISOString()
  };
  STORE.tasks.set(STORE.keyOf(ctx, row.id), row);
  return row;
}

module.exports = {
  KINDS, STORE, SAFETY, FENCE, THROTTLE,
  resetRouter, setMemory, setQuiet, identity, threadKey, normalizeKind,
  ensureChannel, ensureThread, ingestInbound, sendOutbound, approveOutbound,
  listChannels, listThreads, listMessages, listTasks, createTask,
  inQuiet, quietPrefs, ctxOk
};
