// Stage 11 push: reuse VAPID/api/push.js; APNs + FCM HTTP v1; Stage 10 quiet hours.
"use strict";

const crypto = require("crypto");
const ROUTER = require("./router.js");
const P = require("../runtime/persist.js");

function vapidReady() {
  return !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function existingPush() {
  try { return require("../../api/push.js"); } catch (e) { return null; }
}

function prodStrict() {
  return P.isProd() && process.env.TED_CHANNEL_TEST !== "1";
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
  if (!vapidReady() && prodStrict()) {
    return { ok: false, status: 501, error: "not_implemented", transport: "web" };
  }
  return { ok: true, mocked: true, transport: "web" };
}

function apnsJwt() {
  const key = process.env.APNS_KEY || "";
  const kid = process.env.APNS_KEY_ID || "";
  const team = process.env.APNS_TEAM_ID || "";
  if (!key || !kid || !team) return "";
  const header = Buffer.from(JSON.stringify({ alg: "ES256", kid })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iss: team, iat: Math.floor(Date.now() / 1000) })).toString("base64url");
  const signer = crypto.createSign("SHA256");
  signer.update(header + "." + payload);
  const sig = signer.sign(key).toString("base64url");
  return header + "." + payload + "." + sig;
}

async function sendApns(ctx, input) {
  const token = (input && (input.token || input.to)) || "";
  const jwt = apnsJwt();
  const bundle = process.env.APNS_BUNDLE_ID || "";
  if (!jwt || !token || !bundle) {
    if (prodStrict()) return { ok: false, status: 501, error: "not_implemented", transport: "apns" };
    return { ok: true, mocked: true, transport: "apns" };
  }
  try {
    const host = process.env.APNS_HOST || "https://api.push.apple.com";
    const r = await fetch(host + "/3/device/" + encodeURIComponent(token), {
      method: "POST",
      headers: {
        authorization: "bearer " + jwt,
        "apns-topic": bundle,
        "apns-push-type": "alert",
        "content-type": "application/json"
      },
      body: JSON.stringify({
        aps: { alert: { title: input.title || "Ted Dot", body: input.text || input.body || "" } }
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) return { ok: false, error: "apns_failed", transport: "apns" };
    return { ok: true, transport: "apns" };
  } catch (e) {
    return { ok: false, error: "apns_unavailable", transport: "apns" };
  }
}

async function fcmAccessToken() {
  if (process.env.FCM_ACCESS_TOKEN) return process.env.FCM_ACCESS_TOKEN;
  return "";
}

async function sendFcm(ctx, input) {
  const project = process.env.FCM_PROJECT_ID || "";
  const access = await fcmAccessToken();
  const device = (input && (input.token || input.to)) || "";
  if (project && access && device) {
    try {
      const r = await fetch("https://fcm.googleapis.com/v1/projects/" + encodeURIComponent(project) + "/messages:send", {
        method: "POST",
        headers: { Authorization: "Bearer " + access, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token: device,
            notification: { title: input.title || "Ted Dot", body: input.text || input.body || "" }
          }
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) return { ok: false, error: "fcm_failed", transport: "fcm" };
      return { ok: true, transport: "fcm" };
    } catch (e) {
      return { ok: false, error: "fcm_unavailable", transport: "fcm" };
    }
  }
  if (prodStrict()) return { ok: false, status: 501, error: "not_implemented", transport: "fcm" };
  return { ok: true, mocked: true, transport: "fcm" };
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
