"use strict";
module.exports = function voicePhone(req, res) {
  const u = new URL(req.url, "https://imotinadezhda.bg");
  const fn = u.searchParams.get("fn") || "";
  if (fn === "phone_webhook" || fn === "twiml") {
    return require("./_voice-http.js").handle(req, res, { fn });
  }
  return require("./_voice-http.js").handle(req, res, { fn: "phone", action: "phone_call" });
};
