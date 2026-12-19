// Task-based Model Router with budget guard and primary → secondary → tertiary fallback.
"use strict";

const { costUsd, estimateTokens } = require("./pricing.js");
const BILLING = require("../billing/index.js");
const usage = require("./usage.js");
const { liveProviders } = require("./providers/index.js");
const { compact } = require("./compaction.js");
const { loadSystemPrompt } = require("./systemPrompt.js");

const TASK_CLASSES = Object.freeze(["cheap", "classification", "reasoning", "coding", "vision", "realtime"]);

const ROUTES = Object.freeze({
  cheap: [
    { provider: "gemini", model: "gemini-flash-lite-latest" },
    { provider: "xai", model: "grok-3-mini" },
    { provider: "openai", model: "gpt-4.1-mini" },
    { provider: "anthropic", model: "claude-haiku-4-5" }
  ],
  classification: [
    { provider: "gemini", model: "gemini-flash-lite-latest" },
    { provider: "xai", model: "grok-3-mini" },
    { provider: "openai", model: "gpt-4.1-mini" },
    { provider: "anthropic", model: "claude-haiku-4-5" }
  ],
  reasoning: [
    { provider: "anthropic", model: "claude-sonnet-4-5" },
    { provider: "openai", model: "gpt-4.1" },
    { provider: "xai", model: "grok-4" },
    { provider: "gemini", model: "gemini-flash-latest" }
  ],
  coding: [
    { provider: "anthropic", model: "claude-sonnet-4-5" },
    { provider: "openai", model: "gpt-4.1" },
    { provider: "xai", model: "grok-4" },
    { provider: "gemini", model: "gemini-flash-latest" }
  ],
  vision: [
    { provider: "gemini", model: "gemini-flash-latest" },
    { provider: "openai", model: "gpt-4.1" },
    { provider: "anthropic", model: "claude-sonnet-4-5" },
    { provider: "xai", model: "grok-4" }
  ],
  realtime: [
    { provider: "gemini", model: "gemini-flash-lite-latest" },
    { provider: "xai", model: "grok-4-fast" },
    { provider: "openai", model: "gpt-4.1-mini" },
    { provider: "anthropic", model: "claude-haiku-4-5" }
  ]
});

const spendByTenant = new Map();

function envNum(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function budgetLimit(tenantId, override) {
  if (override && override.limitUsd != null) return Number(override.limitUsd);
  if (tenantId && process.env["TED_BUDGET_USD_" + String(tenantId).replace(/-/g, "_")]) {
    return envNum("TED_BUDGET_USD_" + String(tenantId).replace(/-/g, "_"), 25);
  }
  return envNum("TED_TENANT_BUDGET_USD", 25);
}

function spent(tenantId) {
  return spendByTenant.get(tenantId || "_") || 0;
}

function addSpend(tenantId, usd) {
  const k = tenantId || "_";
  spendByTenant.set(k, spent(k) + (Number(usd) || 0));
}

function resetBudgets() { spendByTenant.clear(); }

function classifyTask(input) {
  const o = input || {};
  if (o.taskClass && TASK_CLASSES.indexOf(o.taskClass) !== -1) return o.taskClass === "classification" ? "classification" : o.taskClass;
  if (o.task_class && TASK_CLASSES.indexOf(o.task_class) !== -1) return o.task_class;
  if (o.watcher || o.light) return "cheap";
  const text = String(o.text || o.prompt || "").toLowerCase();
  const files = o.files || [];
  const hasImage = !!(o.vision || files.some((f) => f && /^image\//.test(f.mime || "")));
  if (hasImage) return "vision";
  if (o.realtime || /глас|realtime|voice|stream/.test(text)) return "realtime";
  if (/класифиц|classify|classification|intent|наблюда|евтин|cheap/.test(text)) return "classification";
  if (/код|code|function |stack trace|typescript|javascript|python|sql\b/.test(text)) return "coding";
  if (/план|анализ|reasoning|защо|сравни|докажи/.test(text)) return "reasoning";
  return "reasoning";
}

function normalizeClass(taskClass) {
  const c = String(taskClass || "reasoning");
  if (c === "classification" || c === "watcher") return "classification";
  if (ROUTES[c]) return c;
  return "reasoning";
}

function selectRoute(taskClass, opts) {
  const o = opts || {};
  let cls = normalizeClass(taskClass);
  const tenantId = o.tenantId || o.tenant_id;
  const limit = budgetLimit(tenantId, o.budget);
  if (spent(tenantId) >= limit && cls !== "cheap" && cls !== "classification") cls = "cheap";
  const chain = (ROUTES[cls] || ROUTES.reasoning).slice();
  const available = o.providers || liveProviders(o);
  const filtered = chain.filter((step) => available[step.provider]);
  const usable = filtered.length ? filtered : chain;
  return { taskClass: cls, chain: usable, budgetUsd: limit, spentUsd: spent(tenantId) };
}

function isFailover(err) {
  if (!err) return false;
  if (err.retryable || err.timeout || err.network || err.quota) return true;
  const status = Number(err.status);
  if (status === 429 || (status >= 500 && status <= 599) || status === 0) return true;
  return /timeout|network|fetch failed|ECONN|429|50[0-9]/i.test(String(err.message || err));
}

function failoverReason(err) {
  if (!err) return "unknown";
  if (err.timeout) return "timeout";
  if (err.network) return "network";
  if (err.status === 429 || err.quota) return "http_429";
  if (err.status >= 500) return "http_" + err.status;
  return String(err.message || err).slice(0, 120);
}

async function complete(opts) {
  const o = opts || {};
  const tenantId = o.tenantId || o.tenant_id || process.env.TED_DEFAULT_TENANT_ID || null;
  const taskClass = classifyTask(o);
  const selected = selectRoute(taskClass, o);
  const providers = o.providers || liveProviders(o);
  const system = o.system || loadSystemPrompt();
  const compacted = compact(o.messages || o.msgs || [], { system, limitTokens: o.limitTokens, keepRecent: o.keepRecent });
  const failovers = [];
  let lastErr = null;

  for (let i = 0; i < selected.chain.length; i++) {
    const step = selected.chain[i];
    const provider = providers[step.provider];
    if (!provider) {
      failovers.push({ provider: step.provider, model: step.model, reason: "unavailable" });
      continue;
    }
    const started = Date.now();
    try {
      const settle = await BILLING.llm({...o,tenantId},i === 0 && o.model || step.model,
        {system,messages:compacted.messages,tools:o.tools,files:o.files},4096,step.provider,selected.taskClass);
      const result = await provider.chat({
        maxTokens: settle ? 4096 : undefined,
        model: o.model && i === 0 ? o.model : step.model,
        system,
        messages: compacted.messages,
        tools: o.tools,
        files: o.files,
        stream: !!o.stream,
        timeoutMs: o.timeoutMs,
        fetch: o.fetch,
        temperature: o.temperature
      });
      const latency = Date.now() - started;
      const promptTokens = result.usage && result.usage.prompt_tokens != null ? result.usage.prompt_tokens : estimateTokens(system + JSON.stringify(compacted.messages));
      const completionTokens = result.usage && result.usage.completion_tokens != null ? result.usage.completion_tokens : estimateTokens(result.text);
      const usd = costUsd(result.model || step.model, promptTokens, completionTokens);
      addSpend(tenantId, usd);
      const rec = settle ? await settle(result,failovers.map(f => f.reason).join(",")) : await usage.record({
        tenant_id: tenantId,
        user_id: o.userId || o.user_id || null,
        kind: "llm",
        model: result.model || step.model,
        provider: result.provider || step.provider,
        task_class: selected.taskClass,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        latency_ms: latency,
        cost_usd: usd,
        failover_reason: failovers.length ? failovers.map((f) => f.reason).join(",") : null
      });
      return {
        text: result.text,
        toolCalls: result.toolCalls || [],
        provider: result.provider || step.provider,
        model: result.model || step.model,
        taskClass: selected.taskClass,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        latency_ms: latency,
        cost_usd: usd,
        failovers,
        compacted: compacted.compacted,
        usageWrite: rec,
        messages: compacted.messages
      };
    } catch (e) {
      if (e.billing) throw e;
      lastErr = e;
      const reason = failoverReason(e);
      failovers.push({ provider: step.provider, model: step.model, reason });
      if (typeof console !== "undefined" && console.warn) console.warn("[ted-ai] failover", step.provider, step.model, reason);
      if (!isFailover(e) && i === selected.chain.length - 1) throw e;
      if (!isFailover(e) && o.stopOnClientError) throw e;
    }
  }
  const err = lastErr || new Error("no_provider_available");
  err.failovers = failovers;
  throw err;
}

module.exports = {
  TASK_CLASSES,
  ROUTES,
  classifyTask,
  selectRoute,
  complete,
  isFailover,
  budgetLimit,
  spent,
  resetBudgets
};
