"use strict";
module.exports = function voiceRealtime(req, res) {
  return require("./_voice-http.js").handle(req, res, { fn: "session", action: "voice_session" });
};
