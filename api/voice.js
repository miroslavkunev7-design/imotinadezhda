// /api/voice – глас: говорене (tts), разпознаване (transcribe), WebRTC realtime, телефон, срещи, бележки.
// Една Hobby функция. ?fn=browser – облачният браузър. ?fn=connectors – конекторите.
// Старите адреси /api/tts и /api/transcribe се пренасочват тук от vercel.json (?fn=tts | ?fn=transcribe).
"use strict";
const tts = require("./_tts.js"), transcribe = require("./_transcribe.js");
module.exports = async (req, res) => {
  const u = new URL(req.url, "https://imotinadezhda.bg"), fn = u.searchParams.get("fn") || (/transcribe/.test(u.pathname) ? "transcribe" : "tts");
  if(fn==="dot-agenda")return require("./_dot-agenda.js")(req,res);
  if(fn==="dot-notice")return require("./_dot-notice.js")(req,res);
  if(fn==="dot-worker")return require("./_dot-worker.js")(req,res);
  // Vercel Cron. Never pass the shared secret to staff auth or to the browser.
  if (req.method === "GET" && u.pathname === "/api/voice" && !u.search) {
    const expected = process.env.CRON_SECRET;
    const supplied = Buffer.from(String(req.headers.authorization || ""));
    const exact = Buffer.from("Bearer " + expected);
    res.setHeader("Content-Type","application/json; charset=utf-8");
    res.setHeader("Cache-Control","no-store");
    if (!expected || supplied.length !== exact.length || !require("node:crypto").timingSafeEqual(supplied, exact)) {
      res.statusCode = 401;
      return res.end('{"ok":false}');
    }
    const result = await require("./_ted-daily.js").tick().catch(() => ({ok:false}));
    res.statusCode = result.ok ? 200 : 503;
    return res.end(JSON.stringify(result));
  }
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
  return fn === "transcribe" ? transcribe(req, res) : tts(req, res);
};

module.exports.config = { api: { bodyParser: false } };
