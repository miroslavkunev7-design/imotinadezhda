"use strict";

const { createOpenAIProvider } = require("./openai.js");
const { createXaiProvider } = require("./xai.js");
const { createAnthropicProvider } = require("./anthropic.js");
const { createGeminiProvider, resolveGeminiModels } = require("./gemini.js");

function liveProviders(opts) {
  const o = opts || {};
  const out = {};
  if (o.providers) return o.providers;
  if (process.env.OPENAI_API_KEY) out.openai = createOpenAIProvider(o.openai);
  if (process.env.XAI_API_KEY) out.xai = createXaiProvider(o.xai);
  if (process.env.ANTHROPIC_API_KEY) out.anthropic = createAnthropicProvider(o.anthropic);
  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY) out.gemini = createGeminiProvider(o.gemini);
  return out;
}

module.exports = {
  createOpenAIProvider,
  createXaiProvider,
  createAnthropicProvider,
  createGeminiProvider,
  resolveGeminiModels,
  liveProviders
};
