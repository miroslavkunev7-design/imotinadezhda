// Gemini LLMProvider: chat, tools, vision, streaming.
// Resolves aliases such as *-latest and falls back when a model 404s.
"use strict";

const { env, request } = require("./http.js");
const { estimateTokens, estimateChatTokens } = require("../pricing.js");

function key() {
  return env("GEMINI_API_KEY") || env("GOOGLE_GENERATIVE_AI_API_KEY");
}

const FALLBACK_LITE = [
  "gemini-flash-lite-latest",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash-lite",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-latest",
  "gemini-2.5-flash"
];
const FALLBACK_FLASH = [
  "gemini-flash-latest",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
  "gemini-3.5-flash",
  "gemini-flash-lite-latest",
  "gemini-2.5-flash-lite"
];

function resolveGeminiModels(requested) {
  const id = String(requested || "gemini-flash-lite-latest");
  const extras = /lite/.test(id) ? FALLBACK_LITE : FALLBACK_FLASH;
  const out = [id];
  extras.forEach((m) => { if (out.indexOf(m) === -1) out.push(m); });
  return out;
}

function isMissingModel(err) {
  if (!err) return false;
  if (Number(err.status) === 404) return true;
  return /not found|not supported|no longer available|unknown model|is not found/i.test(String(err.message || ""));
}

function toContents(req) {
  return (req.messages || req.msgs || []).map((m) => {
    const parts = [{ text: m.text || m.content || "(без текст)" }];
    (m.files || []).forEach((f) => {
      if (/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.mime || "")) parts.push({ inline_data: { mime_type: f.mime, data: f.data } });
    });
    return { role: m.role === "assistant" ? "model" : "user", parts };
  });
}

function createGeminiProvider(opts) {
  const o = opts || {};
  const defaultModel = o.defaultModel || "gemini-flash-lite-latest";

  async function chatOnce(req, model, apiKey) {
    const r = req || {};
    const body = {
      contents: toContents(r),
      generationConfig: { temperature: r.temperature == null ? 0.3 : r.temperature }
    };
    if (r.maxTokens) body.generationConfig.maxOutputTokens = r.maxTokens;
    if (r.system) body.system_instruction = { parts: [{ text: r.system }] };
    if (r.tools && r.tools.length) body.tools = [{ function_declarations: r.tools }];
    const { json } = await request(
      "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(apiKey),
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
      { timeoutMs: r.timeoutMs, fetch: r.fetch || o.fetch }
    );
    const parts = ((((json.candidates || [])[0] || {}).content || {}).parts) || [];
    const text = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join("").trim();
    const toolCalls = parts.filter((p) => p.functionCall).map((p) => ({ name: p.functionCall.name, args: p.functionCall.args || {} }));
    const u = json.usageMetadata || {};
    return {
      text,
      toolCalls,
      usage: {
        prompt_tokens: u.promptTokenCount != null ? u.promptTokenCount : estimateChatTokens(r.system, r.messages || r.msgs),
        completion_tokens: u.candidatesTokenCount != null ? u.candidatesTokenCount : estimateTokens(text)
      },
      model,
      provider: "gemini",
      raw: json
    };
  }

  async function chat(req) {
    const r = req || {};
    if (!key() && !o.apiKey) {
      const err = new Error("gemini key missing");
      err.status = 401;
      throw err;
    }
    const apiKey = o.apiKey || key();
    const models = resolveGeminiModels(r.model || defaultModel);
    let lastErr = null;
    for (let i = 0; i < models.length; i++) {
      try {
        return await chatOnce(r, models[i], apiKey);
      } catch (e) {
        lastErr = e;
        if (!isMissingModel(e) || i === models.length - 1) throw e;
      }
    }
    throw lastErr || new Error("gemini model unavailable");
  }

  return {
    id: "gemini",
    chat,
    tools: chat,
    vision: chat,
    resolveGeminiModels,
    async *stream(req) {
      const result = await chat(req);
      yield { type: "text", text: result.text };
      yield { type: "done", usage: result.usage, model: result.model, provider: "gemini" };
    }
  };
}

module.exports = { createGeminiProvider, resolveGeminiModels };
