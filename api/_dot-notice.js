"use strict";
const SB = require("./_supabase-env.js");
const {randomUUID} = require("node:crypto");

const uuid = value => typeof value === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);

async function rpc(name, payload) {
  const key = SB.serviceRole();
  if (!key) throw Error("storage");
  const response = await fetch(SB.url() + "/rest/v1/rpc/" + name, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(11000),
    headers: {apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json"},
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw Error("storage");
  return response.json();
}

function hasVapidPair() {
  const env = process.env;
  if (env.VAPID_PUBLIC_KEY?.trim() && env.VAPID_PRIVATE_KEY?.trim()) return true;
  return env.ND_CRM_USE_SITE_CONFIG === "1" &&
    !!env.IMNAD_LEGACY_VAPID_PUBLIC_KEY?.trim() && !!env.IMNAD_LEGACY_VAPID_PRIVATE_KEY?.trim();
}

async function notify({owner, dry}) {
  if (!hasVapidPair()) return {p_status: "unconfigured", p_count: 0};
  if (dry) return {p_status: "dry", p_count: 0};

  // Lock-screen content and tag must be independent of all personal details.
  const {ok, devices, gone} = await require("./push.js").pushTo([owner], {
    title: "Тед · Лични задачи",
    body: "Има нов резултат в личния ти график.",
    url: "/mobile/crm/crm-nachalo.html#ted-agenda",
    tag: "ted-daily-" + randomUUID()
  });
  if (Number.isSafeInteger(ok) && ok > 0) return {p_status: "sent", p_count: ok};
  if (ok === 0 && (!devices || devices === gone)) return {p_status: "unavailable", p_count: 0};
  return {p_status: "failed", p_count: 0};
}

module.exports = async function notice(req, res) {
  const end = code => { res.statusCode = code; res.end(); };
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") return end(405);
  const auth = req.headers?.authorization;
  if (typeof auth !== "string" || !/^Bearer /i.test(auth) || !uuid(auth.slice(7))) return end(401);
  const p_ticket = auth.slice(7);
  try {
    // The atomic claim is the only source of the recipient and delivery mode.
    const job = await rpc("nd_dot_notice_claim", {p_ticket});
    if (job === null) return end(404);
    if (!uuid(job.owner) || !uuid(job.id) || typeof job.dry !== "boolean" ||
        typeof job.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(job.day)) return end(503);
    const result = await notify(job).catch(() => ({p_status: "failed", p_count: 0}));
    const saved = await rpc("nd_dot_notice_finish", {p_ticket, ...result});
    return end(saved === true ? 204 : saved === false ? 409 : 503);
  } catch {
    return end(503);
  }
};
