"use strict";
module.exports = function voiceMemos(req, res) {
  return require("./_voice-http.js").handle(req, res, { fn: "memos", action: "memo_save" });
};
