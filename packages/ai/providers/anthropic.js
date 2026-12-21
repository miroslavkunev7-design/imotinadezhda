// Anthropic LLMProvider: chat, tools, vision, streaming.
"use strict";

const { env, request } = require("./http.js");
const { estimateTokens } = require("../pricing.js");

function toAnthropicMessages(req) {
  return (req.messages || req.msgs || []).map((m) => {
    const content = [];
    (m.files || []).forEach((f) => {
      if (/^image\/(jpeg|png|webp|gif)$/.test(f.mime || "")) content.push({ type: "image", source: { type: "base64", media_type: f.mime, data: f.data } });
    });
    content.push({ type: "text", text: m.text || m.content || "(без текст)" });
    return { role: m.role === "assistant" ? "assistant" : "user", content };
  });
}

function createAnthropicProvider(opts) {
  const o = opts || {};
  const key = () => o.apiKey || env("ANTHROPIC_API_KEY");
  const defaultModel = o.defaultModel || "claude-haiku-4-5";

  async function chat(req) {
    const r = req || {};
    if (!key()) {
      const err = new Error("anthropic key missing");
      err.status = 401;
      throw err;
    }
    const model = r.model || defaultModel;
    const body = {
      model,
      max_tokens: r.maxTokens || r.max_tokens || 4096,
      system: r.system || undefined,
      messages: toAnthropicMessages(r),
      temperature: r.temperature == null ? 0.3 : r.temperature
    };
    if (r.tools && r.tools.length) {
      body.tools = r.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters || t.input_schema || { type: "object", properties: {} } }));
    }
    const { json } = await request("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": key(), "anthropic-version": "2023-06-01" },
      body: JSON.stringify(body)
    }, { timeoutMs: r.timeoutMs, fetch: r.fetch || o.fetch });
    const content = json.content || [];
    const text = content.filter((c) => c.type === "text").map((c) => c.text).join("").trim();
    const toolCalls = content.filter((c) => c.type === "tool_use").map((c) => ({ id: c.id, name: c.name, args: c.input }));
    const u = json.usage || {};
    return {
      text,
      toolCalls,
      usage: {
        prompt_tokens: u.input_tokens != null ? u.input_tokens : estimateTokens((r.system || "") + JSON.stringify(r.messages || [])),
        completion_tokens: u.output_tokens != null ? u.output_tokens : estimateTokens(text)
      },
      model: json.model || model,
      provider: "anthropic",
      raw: json
    };
  }

  return {
    id: "anthropic",
    chat,
    tools: chat,
    vision: chat,
    async *stream(req) {
      const result = await chat(req);
      yield { type: "text", text: result.text };
      yield { type: "done", usage: result.usage, model: result.model, provider: "anthropic" };
    }
  };
}

module.exports = { createAnthropicProvider };
