// Stage 11 unified omnichannel facade.
"use strict";

const ROUTER = require("./router.js");
const SLACK = require("./slack.js");
const TEAMS = require("./teams.js");
const EMAIL = require("./email.js");
const PUSH = require("./push.js");
const SMS = require("./sms.js");
const WIDGET = require("./widget.js");
const STORE = require("./store.js");
const CRYPTO = require("./crypto.js");

function resetChannels() {
  ROUTER.resetRouter();
}

async function inbound(kind, rawBody, headers, opts) {
  const k = String(kind || "").toLowerCase();
  if (k === "slack") return SLACK.handleEvent(rawBody, headers, opts);
  if (k === "teams") return TEAMS.handleActivity(rawBody, headers, opts);
  if (k === "email") return EMAIL.handleInbound(rawBody, headers, opts);
  if (k === "sms") return SMS.handleInbound(rawBody, headers, opts);
  return { ok: false, status: 400, error: "unknown_channel" };
}

async function outbound(ctx, body) {
  const kind = ROUTER.normalizeKind(body && body.kind);
  if (kind === "slack") return SLACK.postMessage(ctx, body);
  if (kind === "teams") return TEAMS.reply(ctx, body);
  if (kind === "email") return EMAIL.sendMail(ctx, body);
  if (kind === "sms") return SMS.sendSms(ctx, body);
  if (kind === "push") return PUSH.notify(ctx, body);
  return { ok: false, error: "unknown_channel" };
}

module.exports = {
  ROUTER, SLACK, TEAMS, EMAIL, PUSH, SMS, WIDGET, STORE, CRYPTO,
  resetChannels, inbound, outbound,
  listChannels: ROUTER.listChannels,
  listThreads: ROUTER.listThreads,
  listMessages: ROUTER.listMessages,
  listTasks: ROUTER.listTasks
};
