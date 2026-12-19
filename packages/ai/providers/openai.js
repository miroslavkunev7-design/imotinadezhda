// OpenAI-compatible LLMProvider: chat, tools, vision, streaming. Used by xAI as well.
"use strict";

const { env, request, iterateSse } = require("./http.js");
const { estimateTokens } = require("../pricing.js");

function toMessages(req) {
  const out = [];
  if (req.system) out.push({ role: "system", content: req.system });
  (req.messages || req.msgs || []).forEach((m) => {
    const files = m.files || [];
    const imgs = files.filter((f) => f && /^image\//.test(f.mime || ""));
    const text = m.text || m.content || "";
    if (imgs.length && m.role !== "assistant") {
      out.push({
        role: "user",
        content: [{ type: "text", text: text || "(без текст)" }].concat(imgs.map((f) => ({
          type: "image_url",
          image_url: { url: f.url || ("data:" + f.mime + ";base64," + f.data) }
        })))
      });
    } else {
      out.push({ role: m.role === "assistant" ? "assistant" : "user", content: text });
    }
  });
  return out;
}

function usageOf(json, req, text) {
  const u = json && json.usage || {};
  const prompt = u.prompt_tokens != null ? u.prompt_tokens : estimateTokens((req.system || "") + JSON.stringify(req.messages || req.msgs || []));
  const completion = u.completion_tokens != null ? u.completion_tokens : estimateTokens(text);
  return { prompt_tokens: prompt, completion_tokens: completion };
}

function createOpenAIProvider(opts) {
  const o = opts || {};
  const id = o.id || "openai";
  const base = () => String(o.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
  const key = () => o.apiKey || env(o.keyEnv || "OPENAI_API_KEY");
  const defaultModel = o.defaultModel || "gpt-4.1-mini";

  async function chat(req) {
    const r = req || {};
    if (!key() && !o.allowMissingKey) {
      const err = new Error(id + " key missing");
      err.status = 401;
      throw err;
    }
    const model = r.model || defaultModel;
    const body = {
      model,
      messages: toMessages(r),
      temperature: r.temperature == null ? 0.3 : r.temperature
    };
    if (r.maxTokens) body.max_tokens = r.maxTokens;
    if (r.tools && r.tools.length) {
      body.tools = r.tools.map((t) => t.function ? t : { type: "function", function: { name: t.name, description: t.description, parameters: t.parameters || { type: "object", properties: {} } } });
      body.tool_choice = "auto";
    }
    if (r.stream) body.stream = true;
    const { json, text } = await request(base() + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key() },
      body: JSON.stringify(body)
    }, { timeoutMs: r.timeoutMs, fetch: r.fetch || o.fetch });
    if (r.stream) {
      const parts = [];
      for await (const ev of iterateSse(text)) {
        const delta = (((ev.choices || [])[0] || {}).delta || {}).content;
        if (delta) parts.push(delta);
      }
      const out = parts.join("");
      return { text: out, toolCalls: [], usage: usageOf({}, r, out), model, provider: id, raw: text };
    }
    const msg = ((json.choices || [])[0] || {}).message || {};
    const toolCalls = (msg.tool_calls || []).map((c) => ({ id: c.id, name: c.function && c.function.name, args: c.function && c.function.arguments }));
    const out = String(msg.content || "").trim();
    return { text: out, toolCalls, usage: usageOf(json, r, out), model: json.model || model, provider: id, raw: json };
  }

  return {
    id,
    chat,
    tools: chat,
    vision: chat,
    async *stream(req) {
      const result = await chat(Object.assign({}, req, { stream: true }));
      yield { type: "text", text: result.text };
      yield { type: "done", usage: result.usage, model: result.model, provider: id };
    }
  };
}

module.exports = { createOpenAIProvider, toMessages };
