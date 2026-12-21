// Shared Ted Dot AI package: router, providers, pricing, usage, prompt, compaction.
"use strict";

const router = require("./router.js");
const pricing = require("./pricing.js");
const usage = require("./usage.js");
const compaction = require("./compaction.js");
const prompt = require("./systemPrompt.js");
const providers = require("./providers/index.js");

function hasLiveKeys() {
  return !!(process.env.OPENAI_API_KEY || process.env.XAI_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY);
}

module.exports = {
  complete: router.complete,
  classifyTask: router.classifyTask,
  selectRoute: router.selectRoute,
  resetBudgets: router.resetBudgets,
  ROUTES: router.ROUTES,
  costUsd: pricing.costUsd,
  estimateTokens: pricing.estimateTokens,
  estimateChatTokens: pricing.estimateChatTokens,
  stripBinaryFields: pricing.stripBinaryFields,
  recordUsage: usage.record,
  setUsageSink: usage.setSink,
  compact: compaction.compact,
  loadSystemPrompt: prompt.loadSystemPrompt,
  fenceUntrusted: prompt.fenceUntrusted,
  fencingAppendix: prompt.fencingAppendix,
  createOpenAIProvider: providers.createOpenAIProvider,
  createXaiProvider: providers.createXaiProvider,
  createAnthropicProvider: providers.createAnthropicProvider,
  createGeminiProvider: providers.createGeminiProvider,
  resolveGeminiModels: providers.resolveGeminiModels,
  liveProviders: providers.liveProviders,
  hasLiveKeys
};
