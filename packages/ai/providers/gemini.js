// Gemini LLMProvider: chat, tools, vision, streaming.
"use strict";

const { env, request } = require("./http.js");
const { estimateTokens } = require("../pricing.js");

function key() {
  return env("GEMINI_API_KEY") || env("GOOGLE_GENERATIVE_AI_API_KEY");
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

  async function chat(req) {
    const r = req || {};
    if (!key() && !o.apiKey) {
      const err = new Error("gemini key missing");
      err.status = 401;
      throw err;
    }
    const model = r.model || defaultModel;
    const body = {
      contents: toContents(r),
      generationConfig: { temperature: r.temperature == null ? 0.3 : r.temperature }
    };
    if (r.system) body.system_instruction = { parts: [{ text: r.system }] };
    if (r.tools && r.tools.length) body.tools = [{ function_declarations: r.tools }];
    const apiKey = o.apiKey || key();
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
        prompt_tokens: u.promptTokenCount != null ? u.promptTokenCount : estimateTokens((r.system || "") + JSON.stringify(r.messages || [])),
        completion_tokens: u.candidatesTokenCount != null ? u.candidatesTokenCount : estimateTokens(text)
      },
      model,
      provider: "gemini",
      raw: json
    };
  }

  return {
    id: "gemini",
    chat,
    tools: chat,
    vision: chat,
    async *stream(req) {
      const result = await chat(req);
      yield { type: "text", text: result.text };
      yield { type: "done", usage: result.usage, model: result.model, provider: "gemini" };
    }
  };
}

module.exports = { createGeminiProvider };
