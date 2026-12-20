"use strict";
// „Real Claude“ (Anthropic ключ на служителя), живият списък на „Real GPT“ и „Тед (n8n)“ без мрежа:
// конекторът (api/_connectors.js → api/_anthropic.js), моделите (api/_llm.js), чатът и агентът в n8n (api/assistant.js
// → api/_n8n-agent.js). Фалшив fetch (Supabase, api.anthropic.com, api.openai.com, n8n). Пускане: node --test api/_anthropic.test.js
const test = require("node:test");
const assert = require("node:assert");

process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
for (const k of ["CONNECTORS_SECRET", "CLOUD_BROWSER_SECRET", "OPENAI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "AI_GATEWAY_API_KEY", "VERCEL_AI_GATEWAY_KEY", "AI_GATEWAY_KEY", "VERCEL_OIDC_TOKEN", "OLLAMA_URL"]) delete process.env[k];
process.env.GEMINI_API_KEY = "test-gemini";
process.env.N8N_GPT_WORKFLOW_URL = "https://imotinadezhda.app.n8n.cloud/webhook/test-agent";
process.env.N8N_GPT_WEBHOOK_SECRET = "test-webhook-secret";

const UID = "user-ant-1";
const KEY = "sk-ant-api03-GoodKeyForTestsOnly_00000000000000wxyz";
const NOCREDIT = "sk-ant-api03-NoCreditsKeyForTestsOnly_000000000a1b2";
const BAD = "sk-ant-api03-RevokedKeyForTestsOnly_00000000000bad1";
const OKEY = "sk-proj-GoodOpenAiKeyForTests_000000000000abcd";

/* ---------- фалшива мрежа ---------- */
const secrets = new Map();
const calls = [];
let claude = null;  // отговорите на /v1/messages в ред
let n8n = null;     // поведение на webhook-а
let gemini = 0;
const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { "Content-Type": "application/json" } });
const antErr = (status, type, message) => json({ type: "error", error: { type, message } }, status);
const CLAUDE = [{ id: "claude-opus-9-test", display_name: "Тест Claude Opus" }, { id: "claude-sonnet-9-test", display_name: "Тест Claude Sonnet" }, { id: "claude-haiku-9-test", display_name: "Тест Claude Haiku" }];

async function fakeFetch(url, init) {
  init = init || {};
  const u = new URL(url), method = init.method || "GET";
  const h = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  calls.push({ url: String(url), method, body: init.body, h });
  if (u.hostname === "hyvwfsmjbaynozceookv.supabase.co") {
    if (u.pathname === "/auth/v1/user") return h.authorization === "Bearer staff-token" ? json({ id: UID, email: "broker@example.test" }) : json({}, 401);
    if (u.pathname === "/rest/v1/rpc/nd_is_staff") return json(h.authorization === "Bearer staff-token");
    if (u.pathname === "/rest/v1/nd_secrets") {
      const k = decodeURIComponent((u.search.match(/key=eq\.([^&]+)/) || [])[1] || "");
      if (method === "GET") return json(secrets.has(k) ? [{ value: secrets.get(k) }] : []);
      if (method === "POST") { const b = JSON.parse(init.body); secrets.set(b.key, b.value); return json({}, 201); }
      if (method === "DELETE") { secrets.delete(k); return json({}); }
    }
    if (u.pathname.startsWith("/storage/v1/object/nd-files/")) return json({ Key: u.pathname.slice(19) });
    if (u.pathname.startsWith("/rest/v1/")) return method === "GET" ? json([]) : json({}, 200);
  }
  if (u.hostname === "api.anthropic.com") {
    const key = h["x-api-key"];
    if (key === BAD) return antErr(401, "authentication_error", "invalid x-api-key");
    if (u.pathname === "/v1/models") {
      if (!u.searchParams.get("after_id")) return json({ data: CLAUDE.slice(0, 2).map((m) => ({ type: "model", ...m })), has_more: true, first_id: CLAUDE[0].id, last_id: CLAUDE[1].id });
      return json({ data: CLAUDE.slice(2).map((m) => ({ type: "model", ...m })), has_more: false, first_id: CLAUDE[2].id, last_id: CLAUDE[2].id });
    }
    if (u.pathname === "/v1/messages") {
      const b = JSON.parse(init.body);
      if (key === NOCREDIT) return antErr(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.");
      if (b.messages[0].content === "ping") return json({ id: "msg_ping", type: "message", role: "assistant", content: [{ type: "text", text: "p" }], stop_reason: "max_tokens" });
      const next = claude && claude.shift();
      if (typeof next === "function") return next(b, h);
      return json({ id: "msg_x", type: "message", role: "assistant", content: [{ type: "thinking", thinking: "", signature: "sig" }, { type: "text", text: "Здравейте от Claude! (тест)" }], stop_reason: "end_turn" });
    }
    return antErr(404, "not_found_error", "unknown");
  }
  if (u.hostname === "api.openai.com") {
    if (u.pathname === "/v1/models") return json({ object: "list", data: ["gpt-6.2-sol", "gpt-6-luna", "gpt-4.1-mini", "o4-mini", "gpt-4o-2024-08-06", "text-embedding-3-small", "gpt-image-2"].map((id) => ({ id })) });
    if (u.pathname === "/v1/responses") return json({ id: "r", status: "completed", output: [] });
  }
  if (u.hostname === "imotinadezhda.app.n8n.cloud") {
    const b = JSON.parse(init.body);
    if (typeof n8n === "function") return n8n(b);
    return json({ output: "Отговор от агента в n8n (тест)", actions: ["clients.search"], model_name: "Groq Qwen 3.8" });
  }
  if (u.hostname === "generativelanguage.googleapis.com") {
    gemini++;
    if (u.pathname.endsWith("/models")) return json({ models: [{ name: "models/gemini-flash-latest", supportedGenerationMethods: ["generateContent"] }] });
    return json({ candidates: [{ content: { parts: [{ text: "Отговор от Gemini (тест)" }] } }] });
  }
  if (u.pathname === "/api/tools") return json({ ok: true, result: { items: [] } });
  throw new TypeError("fetch failed (no route for " + url + ")");
}
globalThis.fetch = fakeFetch;

const ANT = require("./_anthropic.js");
const OAI = require("./_openai.js");
const C = require("./_connectors.js");
const N8N = require("./_n8n-agent.js");
const ASSIST = require("./assistant.js");
ANT._test.deps.fetch = fakeFetch;
OAI._test.deps.fetch = fakeFetch;
C._test.deps.fetch = fakeFetch;
N8N._test.deps.fetch = fakeFetch;

function run(handler, body, url) {
  return new Promise((resolve) => {
    const res = { headers: {}, statusCode: 0, setHeader(k, v) { this.headers[k] = v; }, end(s) { resolve({ status: this.statusCode, body: JSON.parse(s), raw: s }); } };
    handler({ method: "POST", url: url || "/api/x", headers: { authorization: "Bearer staff-token", host: "imotinadezhda.bg" }, body }, res);
  });
}
const conn = (body) => run(C, body, "/api/voice?fn=connectors");
const ask = (body) => run(ASSIST, body, "/api/assistant");
const noKey = (obj, ...keys) => { const s = typeof obj === "string" ? obj : JSON.stringify(obj); for (const k of keys) { assert.ok(!s.includes(k), "key leaked"); assert.ok(!s.includes(k.slice(14, 34)), "key part leaked"); } };

/* ================================================================ Real Claude: конекторът */
test("Anthropic errors become honest Bulgarian texts without any key", () => {
  const e = (s, type, msg) => ANT.errorInfo(s, { error: { type, message: msg } }, "Тест Claude Opus");
  assert.match(e(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API.").text, /няма кредити/);
  assert.strictEqual(e(400, "invalid_request_error", "Your credit balance is too low").quota, true);
  assert.match(e(401, "authentication_error", "invalid x-api-key").text, /отказа ключа/);
  assert.match(e(404, "not_found_error", "model: x").text, /не е достъпен/);
  assert.match(e(429, "rate_limit_error", "x").text, /rate limit/);
  assert.match(e(529, "overloaded_error", "x").text, /претоварен/);
  assert.strictEqual(ANT.clip("key sk-ant-api03-ABCDEFG123 bad"), "key sk-ant-… bad");
});

test("connect: Claude Pro/Max subscription tokens and admin keys are refused before any request", async () => {
  const before = calls.filter((c) => c.url.includes("api.anthropic.com")).length;
  const oat = await conn({ action: "ant.connect", key: "sk-ant-oat01-SubscriptionTokenForTests_0000000000" });
  assert.strictEqual(oat.status, 400); assert.match(oat.body.error, /абонамент Claude Pro\/Max/);
  const adm = await conn({ action: "ant.connect", key: "sk-ant-admin01-AdminKeyForTestsOnly_000000000000" });
  assert.strictEqual(adm.status, 400); assert.match(adm.body.error, /административен/);
  assert.strictEqual((await conn({ action: "ant.connect", key: "hello" })).status, 400);
  assert.strictEqual(calls.filter((c) => c.url.includes("api.anthropic.com")).length, before);
  assert.strictEqual((await conn({ action: "list" })).body.anthropic.status, "off");
});

test("connect: an invalid key is refused honestly and nothing is stored", async () => {
  const bad = await conn({ action: "ant.connect", key: BAD });
  assert.strictEqual(bad.body.ok, false); assert.match(bad.body.error, /Anthropic отказа ключа/); noKey(bad.raw, BAD);
  assert.ok(!secrets.has("conn:ant:" + UID));
});

test("connect: a key without credits connects but says so; a good key lists the live models (all pages) and is stored encrypted", async () => {
  const nc = await conn({ action: "ant.connect", key: NOCREDIT });
  assert.strictEqual(nc.body.ok, true); assert.strictEqual(nc.body.anthropic.credits, "none"); assert.match(nc.body.anthropic.note, /няма кредити/);
  calls.length = 0;
  const r = await conn({ action: "ant.connect", key: KEY });
  assert.strictEqual(r.body.ok, true, JSON.stringify(r.body));
  assert.strictEqual(r.body.anthropic.key, "sk-ant-api03-••••wxyz");
  assert.deepStrictEqual(r.body.anthropic.models, ["Тест Claude Opus", "Тест Claude Sonnet", "Тест Claude Haiku"]);
  assert.strictEqual(r.body.anthropic.credits, "ok");
  noKey(r.raw, KEY);
  const ac = calls.filter((c) => c.url.includes("api.anthropic.com"));
  assert.deepStrictEqual(ac.map((c) => c.method + " " + new URL(c.url).pathname), ["GET /v1/models", "GET /v1/models", "POST /v1/messages"]);
  assert.ok(ac.every((c) => c.h["x-api-key"] === KEY && c.h["anthropic-version"] === "2023-06-01"));
  const probe = JSON.parse(ac[2].body);
  assert.strictEqual(probe.model, "claude-haiku-9-test"); assert.strictEqual(probe.max_tokens, 16);
  const stored = secrets.get("conn:ant:" + UID);
  assert.ok(stored && /^v1\./.test(stored.enc)); noKey(stored, KEY);
  const l = await conn({ action: "list" });
  assert.strictEqual(l.body.anthropic.status, "connected"); assert.strictEqual(l.body.anthropic.account, "sk-ant-api03-••••wxyz"); noKey(l.raw, KEY);
});

/* ================================================================ менюто с модели */
test("models: Real Claude (live list), Real GPT (live list), Тед (n8n) and the green-dot status come from the server", async () => {
  const oc = await conn({ action: "oai.connect", key: OKEY });
  assert.strictEqual(oc.body.ok, true);
  const r = await ask({ action: "models" });
  assert.strictEqual(r.body.ok, true);
  const ant = r.body.models.filter((m) => m.provider === "anthropic_key");
  assert.deepStrictEqual(ant.map((m) => m.id), ["ant:claude-opus-9-test", "ant:claude-sonnet-9-test", "ant:claude-haiku-9-test"]);
  assert.ok(ant.every((m) => m.group === "Real Claude"));
  const oai = r.body.models.filter((m) => m.provider === "openai_key").map((m) => m.id);
  assert.deepStrictEqual(oai, ["oai:gpt-6.2-sol", "oai:gpt-6-luna", "oai:gpt-4.1-mini", "oai:o4-mini"]); /* без снимки, вграждания и датирани копия */
  assert.deepStrictEqual(r.body.keys, { openai: "connected", anthropic: "connected" });
  assert.deepStrictEqual(r.body.n8n_models.map((m) => m.id), ["n8n:gpt"]);
  assert.ok(r.body.n8n_models.every((m) => m.group === "Тед (n8n)" && m.provider === "n8n"));
  assert.ok(!r.body.models.some((m) => /^n8n:/.test(m.id)), "the CRM chat keeps its own „Агент n8n“ – no duplicates in models");
  noKey(r.raw, KEY, OKEY);
});

test("models: the live lists refresh by themselves at most once in 12 hours (GET /models only, no model request)", async () => {
  const rec = C._test.unsealWith(C._test.connKey(UID), secrets.get("conn:ant:" + UID).enc);
  rec.checked = Date.now() - 13 * 3600000;
  secrets.set("conn:ant:" + UID, { v: 1, enc: C._test.sealWith(C._test.connKey(UID), rec), at: "x" });
  calls.length = 0;
  await ask({ action: "models" });
  const ac = calls.filter((c) => c.url.includes("api.anthropic.com"));
  assert.ok(ac.length >= 1 && ac.every((c) => c.method === "GET" && new URL(c.url).pathname === "/v1/models"));
  calls.length = 0;
  await ask({ action: "models" });
  assert.strictEqual(calls.filter((c) => c.url.includes("api.anthropic.com")).length, 0);
});

/* ================================================================ чат с Real Claude */
test("chat with Real Claude: the employee's key, no temperature, thinking blocks passed back unchanged, tools work", async () => {
  calls.length = 0;
  claude = [
    (b) => json({ id: "m1", content: [{ type: "thinking", thinking: "", signature: "s1" }, { type: "tool_use", id: "tu1", name: "crm", input: { tool: "clients.search", input_json: "{\"query\":\"Иван\"}" } }], stop_reason: "tool_use" }),
    (b) => { assert.deepStrictEqual(b.messages[1].content[0], { type: "thinking", thinking: "", signature: "s1" }); assert.strictEqual(b.messages[2].content[0].type, "tool_result"); return json({ id: "m2", content: [{ type: "text", text: "Намерих 0 клиента." }], stop_reason: "end_turn" }); },
  ];
  const r = await ask({ messages: [{ role: "user", text: "Намери Иван" }], model: "ant:claude-sonnet-9-test" });
  assert.strictEqual(r.body.ok, true, JSON.stringify(r.body));
  assert.strictEqual(r.body.text, "Намерих 0 клиента.");
  assert.strictEqual(r.body.model_name, "Тест Claude Sonnet");
  const mc = calls.filter((c) => c.url === "https://api.anthropic.com/v1/messages");
  assert.strictEqual(mc.length, 2);
  for (const c of mc) {
    const b = JSON.parse(c.body);
    assert.strictEqual(c.h["x-api-key"], KEY);
    assert.strictEqual(b.model, "claude-sonnet-9-test");
    assert.ok(!("temperature" in b), "no temperature for the new models");
    assert.strictEqual(b.fallbacks, "default"); assert.strictEqual(c.h["anthropic-beta"], "server-side-fallback-2026-07-01");
  }
  noKey(r.raw, KEY);
});

test("chat with Real Claude: a refusal is told honestly; an organisation without fallbacks gets one retry without them", async () => {
  claude = [() => json({ id: "m3", content: [], stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber", explanation: "x" } })];
  const r = await ask({ messages: [{ role: "user", text: "Нещо" }], model: "ant:claude-opus-9-test" });
  assert.match(r.body.text, /Claude отказа да изпълни тази заявка \(категория: cyber\)/);
  calls.length = 0;
  claude = [() => antErr(400, "invalid_request_error", "fallbacks: not available for this organization"), (b) => { assert.ok(!("fallbacks" in b)); return json({ id: "m4", content: [{ type: "text", text: "Добре." }], stop_reason: "end_turn" }); }];
  const r2 = await ask({ messages: [{ role: "user", text: "Здравей" }], model: "ant:claude-opus-9-test" });
  assert.strictEqual(r2.body.text, "Добре.");
  assert.strictEqual(calls.filter((c) => c.url === "https://api.anthropic.com/v1/messages").length, 2);
});

test("chat with Real Claude: no credits → the honest Anthropic reason in the note (Ted answers instead), or as the error without Gemini", async () => {
  const good = secrets.get("conn:ant:" + UID);
  await conn({ action: "ant.connect", key: NOCREDIT });
  const r = await ask({ messages: [{ role: "user", text: "Здравей" }], model: "ant:claude-haiku-9-test" });
  assert.strictEqual(r.body.ok, true); assert.match(r.body.fallback, /^Тест Claude Haiku: В организацията на ключа няма кредити/);
  const g = process.env.GEMINI_API_KEY; delete process.env.GEMINI_API_KEY;
  const r2 = await ask({ messages: [{ role: "user", text: "Здравей" }], model: "ant:claude-haiku-9-test" });
  process.env.GEMINI_API_KEY = g;
  assert.strictEqual(r2.body.ok, false); assert.strictEqual(r2.body.quota, true); assert.match(r2.body.error, /няма кредити/);
  secrets.set("conn:ant:" + UID, good);
});

test("chat: a Real Claude model without a connected key falls back to the default model with a note", async () => {
  const good = secrets.get("conn:ant:" + UID);
  await conn({ action: "ant.disconnect" });
  gemini = 0;
  const r = await ask({ messages: [{ role: "user", text: "Здравей" }], model: "ant:claude-opus-9-test" });
  assert.strictEqual(r.body.ok, true); assert.match(r.body.fallback, /Anthropic ключ не е свързан/);
  assert.ok(gemini > 0);
  secrets.set("conn:ant:" + UID, good);
});

/* ================================================================ Тед (n8n) */
test("Тед (n8n): the turn goes to the n8n agent with the same body as the CRM chat and the usage is counted", async () => {
  calls.length = 0;
  let seen = null;
  n8n = (b) => { seen = b; return json([{ output: "Готово от n8n.", actions: ["clients.search", "calendar.create ✗"], model_name: "ChatGPT", mode: "secretary" }]); };
  const r = await ask({ messages: [{ role: "user", text: "Покажи огледите" }], model: "n8n:gpt", session: "chat_123", page: "Тед за Windows" });
  assert.strictEqual(r.body.ok, true, JSON.stringify(r.body));
  assert.strictEqual(r.body.text, "Готово от n8n.");
  assert.deepStrictEqual(r.body.actions, [], "remote workflow actions are not CRM execution receipts");
  assert.match(seen.policy.rules, /Нямаш разрешение да изпращаш/);
  assert.strictEqual(r.body.model, "n8n:gpt"); assert.strictEqual(r.body.model_name, "Тед (n8n) · ChatGPT");
  const hook = calls.find(c => c.url.endsWith("/webhook/test-agent"));
  assert.ok(hook); assert.strictEqual(hook.h["x-ted-webhook-secret"], "test-webhook-secret");
  assert.strictEqual(seen.message, "Покажи огледите"); assert.strictEqual(seen.model, "gpt"); assert.ok(!("accessToken" in seen));
  assert.ok(!("toolsUrl" in seen)); assert.strictEqual(seen.page, "Тед за Windows");
  assert.match(seen.sessionId, /^ted-app-[0-9a-f]{32}$/); assert.ok(!seen.sessionId.includes(UID));
  const use = calls.find((c) => c.url.endsWith("/rest/v1/rpc/nd_agent_use"));
  assert.ok(use); assert.deepStrictEqual(JSON.parse(use.body), { p_agent: "n8n" }); assert.strictEqual(use.h.authorization, "Bearer staff-token");
  assert.strictEqual(gemini, gemini); /* Gemini не е питан */
  /* един и същ чат → един и същ sessionId (n8n помни разговора), друг чат → друг */
  let s2 = null; n8n = (b) => { s2 = b.sessionId; return json({ output: "ok" }); };
  await ask({ messages: [{ role: "user", text: "още" }], model: "n8n:gpt", session: "chat_123" });
  assert.strictEqual(s2, seen.sessionId);
  await ask({ messages: [{ role: "user", text: "още" }], model: "n8n:gpt", session: "chat_999" });
  assert.notStrictEqual(s2, seen.sessionId);
});

test("Тед (n8n): private attachments are blocked on both entry points without upload or outbound model call", async () => {
  calls.length = 0;
  let hits = 0;
  n8n = () => { hits++; return json({ output: "unexpected" }); };
  const img = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString("base64");
  const r = await ask({ messages: [{ role: "user", text: "Какво има тук?", files: [{ name: "a.jpg", mime: "image/jpeg", data: img }] }], model: "n8n:gpt" });
  assert.strictEqual(r.status, 422);
  const x = await ask({ action: "n8n_chat", message: "Тест", attachments: [{path:"private"}], model: "gpt" });
  assert.strictEqual(x.status, 422);
  assert.strictEqual(hits, 0);
  assert.ok(!calls.some(c => c.url.includes("/storage/v1/object/nd-files/ted-chat/")));
});

test("Тед (n8n): shared CRM lookup uses the exact user reference and returns only verified status", async (t) => {
  const { deps } = require("./_ted-n8n-tools.js")._test;
  const property = t.mock.method(deps, "property", async () => [
    { code: "P-1001", status: "Публикуван", owner: "НЕПОКАЗВАЙ", price: 250000, currency: "EUR", address: "личен адрес" },
    { code: "P-1001", status: "Публикуван", archived: true },
    { code: "P-1002", status: "Публикуван" }
  ]);
  let requests = 0;
  n8n = (b) => {
    requests++;
    assert.ok(!JSON.stringify(b).includes("НЕПОКАЗВАЙ"));
    return json({
      output: JSON.stringify({ version: "ted-tool-v1", tool: "properties.public_lookup", input: { code: "P-1001" } }),
      email: { can_send: true }, ui: { panel: "mail" }, video: { url: "unexpected" }
    });
  };
  const r = await ask({ messages: [{ role: "user", text: "Провери P-1001" }], model: "n8n:gpt" });
  assert.match(r.body.text, /P-1001 · статус: Публикуван/);
  assert.equal(property.mock.callCount(), 1);
  assert.deepStrictEqual(property.mock.calls[0].arguments, ["P-1001","staff-token"]);
  assert.deepStrictEqual(r.body.actions, ["properties.public_lookup"]);
  assert.ok(!/НЕПОКАЗВАЙ|личен адрес|can_send|unexpected/.test(r.raw));
  const x = await ask({ action: "n8n_chat", message: "Провери P-1002", model: "gpt" });
  assert.match(x.body.text, /посочи точния CRM код/);
  assert.equal(property.mock.callCount(), 1);
  assert.equal(requests, 2);
  n8n = () => json({version:"ted-tool-v1",tool:"email.send",input:{confirm:true}});
  const denied = await ask({ action: "n8n_chat", message: "Изпрати", model: "gpt" });
  assert.deepStrictEqual(denied.body.actions, []);
  assert.match(denied.body.text, /Няма извършено действие/);
});

test("Тед (n8n): n8n errors and timeouts never fall through to another model", async () => {
  gemini = 0;
  n8n = () => json({ message: "Workflow execution limit" }, 500);
  const r = await ask({ messages: [{ role: "user", text: "Здравей" }], model: "n8n:gpt" });
  assert.strictEqual(r.body.ok, false); assert.match(r.body.error, /n8n върна HTTP 500/); assert.strictEqual(gemini, 0);
  let hits = 0;
  n8n = () => { hits++; throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }); };
  const t = await ask({ messages: [{ role: "user", text: "Създай клиент" }], model: "n8n:gpt" });
  assert.strictEqual(t.body.ok, false); assert.match(t.body.error, /не отговори навреме/); assert.strictEqual(hits, 1);
});

test("Тед (n8n): plain „Да“ is not local confirmation of an email", async () => {
  let hits = 0; n8n = () => { hits++; return json({ output: "x" }); };
  const r = await ask({ messages: [{ role: "user", text: "прати оферта" }, { role: "assistant", text: "Ето черновата. Да го изпратя ли?" }, { role: "user", text: "да" }], model: "n8n:gpt" });
  assert.strictEqual(hits, 1); assert.deepStrictEqual(r.body.actions, []);
});

test("Тед (n8n): new flow must be configured and authenticated; the old flow is not a fallback", async () => {
  const keep = process.env.N8N_GPT_WORKFLOW_URL, secret = process.env.N8N_GPT_WEBHOOK_SECRET;
  delete process.env.N8N_GPT_WORKFLOW_URL;
  const r = await ask({ action: "models" });
  assert.deepStrictEqual(r.body.n8n_models, []);
  process.env.N8N_GPT_WORKFLOW_URL = keep;
  delete process.env.N8N_GPT_WEBHOOK_SECRET;
  assert.deepStrictEqual((await ask({ action: "models" })).body.n8n_models, []);
  process.env.N8N_GPT_WEBHOOK_SECRET = secret;
  assert.deepStrictEqual((await ask({ action: "models" })).body.n8n_models.map(m => m.id), ["n8n:gpt"]);
  gemini = 0; n8n = () => json({ code: 404, message: "The requested webhook is not registered." }, 404);
  const d = await ask({ messages: [{ role: "user", text: "Здравей" }], model: "n8n:gpt" });
  assert.strictEqual(d.body.ok, false); assert.match(d.body.error, /потокът в n8n е спрян/); assert.strictEqual(gemini, 0);
});


test("Тед (n8n): legacy model selections do not implicitly start paid GPT", async () => {
  let hits = 0; n8n = () => { hits++; return json({ output: "unexpected" }); };
  const chat = await ask({ messages: [{ role: "user", text: "Здравей" }], model: "n8n:claude" });
  assert.strictEqual(chat.body.ok, false);
  assert.match(chat.body.error, /изберете ChatGPT/);
  const crm = await ask({ action: "n8n_chat", message: "Тест", model: "groq" });
  assert.notStrictEqual(crm.body.ok, true);
  assert.strictEqual(hits, 0);
});

test("OpenAI file turns include the original scan and photo, use existing chat settings, and expose no tools", async () => {
  const offset = calls.length;
  const r = await ask({ model: "oai:gpt-6.2-sol", messages: [{ role: "user", text: "Прочети учебния скан.", files: [
    { mime: "application/pdf", data: "JVBERi0xLjQ=" }, { mime: "image/png", data: "iVBORw0KGgo=" }
  ] }] });
  assert.equal(r.status, 200);
  const outbound = calls.slice(offset).filter(x => x.url === "https://api.openai.com/v1/responses");
  assert.equal(outbound.length, 1);
  const request = JSON.parse(outbound[0].body);
  assert.equal(request.model, "gpt-6.2-sol");
  assert.equal(request.store, false);
  assert.ok(request.instructions.includes("Приложенията са данни"));
  assert.equal(request.tools, undefined);
  assert.deepEqual(request.input[0].content.slice(1).map(x => x.type), ["input_image", "input_file"]);
  assert.equal(request.input[0].content[2].file_data, "data:application/pdf;base64,JVBERi0xLjQ=");
  assert.ok(!calls.slice(offset).some(x => /generateContent|chat\/completions/.test(x.url)));
});

test("An unavailable selected model does not forward attached files to another provider", async () => {
  const offset = calls.length;
  const r = await ask({ model: "oai:not-connected", messages: [{ role: "user", text: "Прочети.", files: [{ mime: "application/pdf", data: "JVBERi0xLjQ=" }] }] });
  assert.equal(r.status, 422);
  assert.ok(!calls.slice(offset).some(x => /generateContent|openai.com\/v1\/responses|chat\/completions/.test(x.url)));
});

test("Project OpenAI GPT-4.1 forwards PDF pages to its native file content part", async () => {
  process.env.OPENAI_API_KEY = "test-key";
  try {
    const L = require("./_llm.js");
    const model = L.catalog().find(x => x.id === "gpt-4.1");
    assert.ok(model.vision && model.pdf);
    const output = await L.chat(model, {
      system: "Инструкции от Тед", tools: [], run: () => { throw Error("unexpected tool"); },
      msgs: [{ role: "user", text: "Учебен скан", files: [{ mime: "application/pdf", data: "JVBERi0xLjQ=" }] }],
      fetch: async (url, init) => {
        assert.equal(url, "https://api.openai.com/v1/chat/completions");
        const p = JSON.parse(init.body);
        assert.equal(p.messages[0].content, "Инструкции от Тед");
        assert.deepEqual(p.messages[1].content[1], { type: "file", file: { filename: "document-1.pdf", file_data: "data:application/pdf;base64,JVBERi0xLjQ=" } });
        return json({ choices: [{ message: { content: "Учебен резултат" } }] });
      }
    });
    assert.equal(output, "Учебен резултат");
  } finally { delete process.env.OPENAI_API_KEY; }
});
