"use strict";
module.exports = function voiceMeetings(req, res) {
  const u = new URL(req.url, "https://imotinadezhda.bg");
  const fn = u.searchParams.get("fn") || "";
  if (fn === "meeting_webhook") return require("./_voice-http.js").handle(req, res, { fn });
  return require("./_voice-http.js").handle(req, res, { fn: "meetings", action: "meeting_join" });
};
