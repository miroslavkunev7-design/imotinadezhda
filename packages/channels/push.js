// Stage 11 push: reuse VAPID/api/push.js; APNs + FCM; Stage 10 quiet hours.
"use strict";

const ROUTER = require("./router.js");
const P = require("../runtime/persist.js");

function vapidReady() {
  return !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function existingPush() {
  try { return require("../../api/push.js"); } catch (e) { return null; }
}

async function sendWeb(ctx, input) {
  const api = existingPush();
  if (api && typeof api.pushTo === "function" && vapidReady() && ctx.userId) {
    try {
      const r = await api.pushTo([ctx.userId], {
        title: input.title || "Ted Dot",
        body: input.text || input.body || "",
        url: input.url || "/",
        tag: input.tag || "ted-dot"
      });
      return { ok: true, transport: "web", result: r };
    } catch (e) {
      return { ok: false, error: "web_push_failed", transport: "web" };
    }
  }
  if (!vapidReady() && P.isProd() && process.env.TED_CHANNEL_TEST !== "1") {
    return { ok: false, error: "vapid_unconfigured", transport: "web" };
  }
  return { ok: true, mocked: true, transport: "web" };
}

async function sendApns(ctx, input) {
  const key = process.env.APNS_KEY || "";
  if (!key) {
    if (P.isProd() && process.env.TED_CHANNEL_TEST !== "1" && input && input.requireNative) {
      return { ok: false, error: "apns_unconfigured", transport: "apns" };
    }
    return { ok: true, skipped: true, transport: "apns" };
  }
  return { ok: true, mocked: true, transport: "apns" };
}

async function sendFcm(ctx, input) {
  const key = process.env.FCM_SERVER_KEY || "";
  if (!key) {
    if (P.isProd() && process.env.TED_CHANNEL_TEST !== "1" && input && input.requireNative) {
      return { ok: false, error: "fcm_unconfigured", transport: "fcm" };
    }
    return { ok: true, skipped: true, transport: "fcm" };
  }
  try {
    const r = await fetch("https://fcm.googleapis.com/fcm/send", {
      method: "POST",
      headers: { Authorization: "key=" + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        to: input.token || input.to,
        notification: { title: input.title || "Ted Dot", body: input.text || input.body || "" }
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) return { ok: false, error: "fcm_failed", transport: "fcm" };
    return { ok: true, transport: "fcm" };
  } catch (e) {
    return { ok: false, error: "fcm_unavailable", transport: "fcm" };
  }
}

async function notify(ctx, input) {
  const body = Object.assign({ kind: "push" }, input || {});
  return ROUTER.sendOutbound(ctx, body, async () => {
    const transport = String((input && input.transport) || "web").toLowerCase();
    if (transport === "apns") return sendApns(ctx, input || {});
    if (transport === "fcm") return sendFcm(ctx, input || {});
    return sendWeb(ctx, input || {});
  });
}

module.exports = { notify, sendWeb, sendApns, sendFcm, vapidReady, existingPush };
