// /api/voice – глас: говорене (tts), разпознаване (transcribe), WebRTC realtime, телефон, срещи, бележки.
// Една Hobby функция. ?fn=browser – облачният браузър. ?fn=connectors – конекторите.
// Старите адреси /api/tts и /api/transcribe се пренасочват тук от vercel.json (?fn=tts | ?fn=transcribe).
"use strict";
const tts = require("./_tts.js"), transcribe = require("./_transcribe.js");
module.exports = async (req, res) => {
  const u = new URL(req.url, "https://imotinadezhda.bg"), fn = u.searchParams.get("fn") || (/transcribe/.test(u.pathname) ? "transcribe" : "tts");
  if (["billing","stripe_webhook","telegram_webhook"].includes(fn))
    return require("./_billing-http.js").handle(req,res,fn,u.searchParams);
  try {
    const TENANT = require("./_tenant-auth.js");
    const SAFETY = require("../packages/safety/index.js");
    const token = TENANT.bearer(req);
    if (token) {
      const tenant = await TENANT.resolve(token).catch(() => null);
      if (tenant && tenant.user) {
        const hit = SAFETY.rateLimit.check({ tenantId: tenant.tenantId, userId: tenant.user.id, bucket: "voice" });
        if (!hit.ok) {
          res.statusCode = 429;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("Retry-After", String(hit.retryAfter || 1));
          return res.end(JSON.stringify({ ok: false, error: "rate_limited", retryAfter: hit.retryAfter }));
        }
      }
    }
  } catch (e) { /* rate limit must not take down live voice */ }
  if (fn === "browser") return require("./_cloud-browser.js")(req, res);
  if (fn === "connectors") return require("./_connectors.js")(req, res);
  const VOICE = require("./_voice-http.js");
  if (VOICE.isVoiceFn(fn) || VOICE.isAction(u.searchParams.get("action") || "")) {
    return VOICE.handle(req, res, { fn, rateLimited: true });
  }
  if (req.method === "POST" && !await require("../packages/billing").before(req,res,"voice")) return;
  return fn === "transcribe" ? transcribe(req, res) : tts(req, res);
};

module.exports.config = { api: { bodyParser: false } };
