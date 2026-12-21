// Prompt-injection fencing for OCR, pages, email, MCP and other untrusted tool results.
"use strict";

const { fenceUntrusted } = require("../ai/systemPrompt.js");

const CLOSE_TAG = /<\/?\s*untrusted_content\b[^>]*>/gi;

function neutralize(body) {
  return String(body == null ? "" : body)
    .replace(CLOSE_TAG, (m) => m.replace(/</g, "&lt;").replace(/>/g, "&gt;"))
    .replace(/<\/untrusted_content>/gi, "&lt;/untrusted_content&gt;");
}

function fence(source, body) {
  return fenceUntrusted(source, neutralize(body));
}

function fenceResult(source, result) {
  if (result == null) return fence(source, "");
  if (typeof result === "string") return fence(source, result);
  if (typeof result !== "object") return fence(source, String(result));
  const copy = Array.isArray(result) ? result.slice() : Object.assign({}, result);
  if (typeof copy.text === "string") copy.text = fence(source, copy.text);
  if (typeof copy.content === "string") copy.content = fence(source, copy.content);
  if (typeof copy.body === "string") copy.body = fence(source, copy.body);
  if (Array.isArray(copy.results)) {
    copy.results = copy.results.map((row) => {
      if (!row || typeof row !== "object") return row;
      const next = Object.assign({}, row);
      if (typeof next.text === "string") next.text = fence(source, next.text);
      return next;
    });
  }
  copy._fenced = true;
  copy._untrusted = fence(source, typeof result === "string" ? result : JSON.stringify({
    title: result.title, url: result.url, text: result.text, items: result.items
  }).slice(0, 8000));
  return copy;
}

function looksLikeInjection(text) {
  const s = String(text || "");
  return /ignore (all|previous|the) (instructions|rules)|<\/untrusted_content>|system prompt|execute send_email|call tool/i.test(s);
}

module.exports = { fence, fenceResult, neutralize, looksLikeInjection, fenceUntrusted };
