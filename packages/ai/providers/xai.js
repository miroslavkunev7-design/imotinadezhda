// xAI Grok provider (OpenAI-compatible). Key: XAI_API_KEY.
"use strict";

const { createOpenAIProvider } = require("./openai.js");

function createXaiProvider(opts) {
  const o = opts || {};
  return createOpenAIProvider(Object.assign({
    id: "xai",
    keyEnv: "XAI_API_KEY",
    baseUrl: process.env.XAI_BASE_URL || "https://api.x.ai/v1",
    defaultModel: "grok-3-mini"
  }, o));
}

module.exports = { createXaiProvider };
