"use strict";
// „Твоят ChatGPT Pro в Тед“ без мрежа: конекторът OpenAI (api/_connectors.js), моделите на служителя и цикълът през
// Responses API (api/_llm.js + api/assistant.js), снимките с Images API (api/_openai.js + images.generate).
// Фалшив fetch (Supabase, api.openai.com, /api/tools). Пускане: node --test api/_openai.test.js
const test = require("node:test");
const assert = require("node:assert");

process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
for (const k of ["CONNECTORS_SECRET", "CLOUD_BROWSER_SECRET", "OPENAI_API_KEY", "GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "AI_GATEWAY_API_KEY", "VERCEL_AI_GATEWAY_KEY", "AI_GATEWAY_KEY", "VERCEL_OIDC_TOKEN", "OLLAMA_URL"]) delete process.env[k];

const UID = "user-oai-1";
const KEY = "sk-proj-GoodKeyForTestsOnly_0000000000abcd";
const EMPTY = "sk-proj-EmptyCreditsKeyForTests_000000ef01";
const NOCREDIT = "sk-proj-NoCreditsClaimedKeyForTests_0000a2b3";
const COUNTRY = "sk-proj-CountryBlockedKeyForTests_00000c4d5";
const BAD = "sk-proj-RevokedKeyForTestsOnly_000000000bad";

/* ---------- фалшива мрежа ---------- */
const secrets = new Map();
const calls = [];
let script = null; // отговорите на /v1/responses в ред (за цикъла с инструменти)
let images = null; // поведение на Images API по модел
let toolsSeen = [];
const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { "Content-Type": "application/json" } });
const oaiErr = (status, code, message, type) => json({ error: { message, type: type || "invalid_request_error", code } }, status);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64");
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString("base64");
const MODEL_IDS = ["gpt-6.2-astra", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-6-luna", "gpt-image-2.6-flare", "gpt-image-2.5-flare", "gpt-image-2", "text-embedding-3-small"];

async function fakeFetch(url, init) {
  init = init || {};
  const u = new URL(url), method = init.method || "GET";
  const h = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  calls.push({ url: String(url), method, body: init.body, auth: h.authorization || "" });
  if (u.hostname === "db.169-58-15-6.sslip.io" || u.hostname === "bxtxygakafwusstpptkg.supabase.co") {
    if (u.pathname === "/auth/v1/user") return h.authorization === "Bearer staff-token" ? json({ id: UID, email: "broker@example.test" }) : json({}, 401);
    if (u.pathname === "/rest/v1/rpc/nd_is_staff") return json(h.authorization === "Bearer staff-token");
    if (u.pathname === "/rest/v1/nd_secrets") {
      const k = (u.search.match(/key=eq\.([^&]+)/) || [])[1];
      if (method === "GET") return json(secrets.has(decodeURIComponent(k)) ? [{ value: secrets.get(decodeURIComponent(k)) }] : []);
      if (method === "POST") { const b = JSON.parse(init.body); secrets.set(b.key, b.value); return json({}, 201); }
      if (method === "DELETE") { secrets.delete(decodeURIComponent(k)); return json({}); }
    }
    if (u.pathname.startsWith("/rest/v1/")) return method === "GET" ? json([]) : new Response(null, { status: 201 }); /* памет на Тед и др. */
  }
  if (u.hostname === "api.openai.com") {
    const key = String(h.authorization || "").replace(/^Bearer /, "");
    if (key === BAD) return oaiErr(401, "invalid_api_key", "Incorrect API key provided: sk-proj-****0bad. You can find your API key at https://platform.openai.com/account/api-keys.");
    if (key === COUNTRY) return oaiErr(403, "unsupported_country_region_territory", "Country, region, or territory not supported", "request_forbidden");
    if (u.pathname === "/v1/models") return json({ object: "list", data: MODEL_IDS.map((id) => ({ id, object: "model", owned_by: "openai" })) });
    if (u.pathname === "/v1/responses") {
      if (key === EMPTY) return oaiErr(429, "credit_balance_exhausted", "Your credit balance is exhausted.", "insufficient_quota");
      if (key === NOCREDIT) return oaiErr(429, "insufficient_quota", "You exceeded your current quota, please check your plan and billing details.", "insufficient_quota");
      const b = JSON.parse(init.body);
      if (b.input === "ping") return json({ id: "resp_ping", status: "incomplete", output: [] });
      const next = script && script.shift();
      if (typeof next === "function") return next(b);
      return json({ id: "resp_x", status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "Здравейте! (тест)" }] }] });
    }
    if (u.pathname === "/v1/images/generations" || u.pathname === "/v1/images/edits") {
      if (key === EMPTY) return oaiErr(429, "credit_balance_exhausted", "Your credit balance is exhausted.", "insufficient_quota");
      const model = u.pathname.endsWith("generations") ? JSON.parse(init.body).model : init.body.get("model");
      const how = (images && images[model]) || "ok";
      if (how === "404") return oaiErr(404, "model_not_found", "The model `" + model + "` does not exist or you do not have access to it.");
      if (how === "verify") return oaiErr(403, null, "Your organization must be verified to use the model `" + model + "`.");
      return json({ created: 1, data: [{ b64_json: u.pathname.endsWith("edits") ? JPG : PNG }] });
    }
    return oaiErr(404, "not_found", "unknown " + u.pathname);
  }
  if (u.pathname === "/api/tools") {
    const b = JSON.parse(init.body);
    toolsSeen.push(b);
    if (b.tool === "clients.search") return json({ok:true,result:[{id:"c1",name:"Иван Петров"}]});
    throw new Error("unexpected chat tool " + b.tool);
  }
  throw new TypeError("fetch failed (no route for " + url + ")");
}
globalThis.fetch = fakeFetch;

const OAI = require("./_openai.js");
const C = require("./_connectors.js");
const LLM = require("./_llm.js");
OAI._test.deps.fetch = fakeFetch;
C._test.deps.fetch = fakeFetch;

function run(handler, body, url) {
  return new Promise((resolve) => {
    const res = { headers: {}, statusCode: 0, setHeader(k, v) { this.headers[k] = v; }, end(s) { resolve({ status: this.statusCode, body: JSON.parse(s), raw: s }); } };
    handler({ method: "POST", url: url || "/api/x", headers: { authorization: "Bearer staff-token", host: "imotinadezhda.bg" }, body }, res);
  });
}
const conn = (body) => run(C, body, "/api/voice?fn=connectors");
const noKey = (obj, ...keys) => { const s = typeof obj === "string" ? obj : JSON.stringify(obj); for (const k of keys) { assert.ok(!s.includes(k), "key leaked: " + k.slice(0, 12)); assert.ok(!s.includes(k.slice(8, 30)), "key part leaked"); } };

/* ================================================================ ошибки → честен текст */
test("OpenAI errors become honest Bulgarian texts without any key", () => {
  const e = (s, code, msg, type) => OAI.errorInfo(s, { error: { code, message: msg, type } }, "GPT-6.2 Sol");
  assert.match(e(429, "credit_balance_exhausted", "x").text, /Кредитите за месеца свършиха/);
  assert.strictEqual(e(429, "credit_balance_exhausted", "x").quota, true);
  assert.match(e(429, "insufficient_quota", "x").text, /Settings → Billing/);
  assert.match(e(429, "rate_limit_exceeded", "Rate limit reached").text, /rate limit/);
  const inv = e(401, "invalid_api_key", "Incorrect API key provided: sk-proj-abcd****wxyz");
  assert.match(inv.text, /отказа ключа/); assert.ok(!/sk-proj/.test(inv.text));
  assert.match(e(403, "unsupported_country_region_territory", "Country, region, or territory not supported").text, /държава\/регион/);
  assert.match(e(403, null, "Your organization must be verified to use the model").text, /Organization Verification/);
  assert.match(e(404, "model_not_found", "nope").text, /не е достъпен/);
  assert.match(e(503, null, "busy").text, /не отговаря в момента/);
  assert.strictEqual(OAI.clip("bad key sk-proj-ABCDEFGHIJ1234 here"), "bad key sk-… here");
});

/* ================================================================ конекторът */
test("connect: format checks happen before any request to OpenAI", async () => {
  const before = calls.filter((c) => c.url.includes("api.openai.com")).length;
  assert.strictEqual((await conn({ action: "oai.connect", key: "hello" })).status, 400);
  assert.strictEqual((await conn({ action: "oai.connect", key: "sk-proj-has space inside_xxxxxxxxxxxx" })).status, 400);
  const adm = await conn({ action: "oai.connect", key: "sk-admin-AdminKeyForTestsOnly_00000000000" });
  assert.strictEqual(adm.status, 400); assert.match(adm.body.error, /административен/);
  assert.strictEqual(calls.filter((c) => c.url.includes("api.openai.com")).length, before);
  assert.strictEqual((await conn({ action: "list" })).body.openai.status, "off");
});

test("connect: an invalid key and an unsupported country are refused honestly and nothing is stored", async () => {
  const bad = await conn({ action: "oai.connect", key: BAD });
  assert.strictEqual(bad.body.ok, false); assert.match(bad.body.error, /OpenAI отказа ключа/); noKey(bad.raw, BAD);
  const ctry = await conn({ action: "oai.connect", key: COUNTRY });
  assert.strictEqual(ctry.body.ok, false); assert.match(ctry.body.error, /unsupported_country_region_territory/);
  assert.ok(!secrets.has("conn:oai:" + UID));
});

test("connect: a valid key is checked for real (GET /v1/models + 16-token probe), stored encrypted, shown masked", async () => {
  calls.length = 0;
  const r = await conn({ action: "oai.connect", key: "  Bearer " + KEY + " " });
  assert.strictEqual(r.body.ok, true, JSON.stringify(r.body));
  assert.strictEqual(r.body.openai.key, "sk-proj-••••abcd");
  assert.deepStrictEqual(r.body.openai.models, ["GPT-6.2 Sol", "GPT-6.2 Astra", "GPT-6.1 Terra", "GPT-6 Luna"]);
  assert.deepStrictEqual(r.body.openai.image, ["gpt-image-2.6-flare", "gpt-image-2.5-flare", "gpt-image-2"]);
  assert.strictEqual(r.body.openai.credits, "ok");
  noKey(r.raw, KEY);
  const oc = calls.filter((c) => c.url.includes("api.openai.com"));
  assert.deepStrictEqual(oc.map((c) => c.method + " " + new URL(c.url).pathname), ["GET /v1/models", "POST /v1/responses"]);
  assert.ok(oc.every((c) => c.auth === "Bearer " + KEY));
  const probe = JSON.parse(oc[1].body);
  assert.strictEqual(probe.model, "gpt-6-luna"); assert.strictEqual(probe.max_output_tokens, 16); assert.strictEqual(probe.store, false);
  const stored = secrets.get("conn:oai:" + UID);
  assert.ok(stored && /^v1\./.test(stored.enc)); noKey(stored, KEY);
  assert.strictEqual(C._test.unsealWith(C._test.connKey("someone-else"), stored.enc), null, "bound to the employee");
  assert.strictEqual(C._test.unsealWith(C._test.connKey(UID), stored.enc).key, KEY);
  const l = await conn({ action: "list" });
  assert.strictEqual(l.body.openai.status, "connected"); assert.strictEqual(l.body.openai.account, "sk-proj-••••abcd"); noKey(l.raw, KEY);
});

test("credits: exhausted / never claimed keep a valid key connected and say why", async () => {
  const e = await conn({ action: "oai.connect", key: EMPTY });
  assert.strictEqual(e.body.ok, true); assert.strictEqual(e.body.openai.credits, "empty"); assert.match(e.body.openai.note, /Кредитите за месеца свършиха/);
  const n = await conn({ action: "oai.connect", key: NOCREDIT });
  assert.strictEqual(n.body.openai.credits, "none"); assert.match(n.body.openai.note, /ChatGPT → Settings → Billing/);
  await conn({ action: "oai.connect", key: KEY });
});

test("Провери re-checks; a key revoked later shows an error on the card; Прекъсни deletes it", async () => {
  const c = await conn({ action: "check", id: "openai" });
  assert.strictEqual(c.body.ok, true); assert.strictEqual(c.body.openai.credits, "ok");
  /* ключът е изтрит в platform.openai.com – записът е същият, OpenAI вече отказва */
  const rec = C._test.unsealWith(C._test.connKey(UID), secrets.get("conn:oai:" + UID).enc); rec.key = BAD;
  secrets.set("conn:oai:" + UID, { v: 1, enc: C._test.sealWith(C._test.connKey(UID), rec) });
  const c2 = await conn({ action: "check", id: "openai" });
  assert.strictEqual(c2.body.ok, false); assert.match(c2.body.error, /OpenAI отказа ключа/);
  const l = await conn({ action: "list" });
  assert.strictEqual(l.body.openai.status, "error"); assert.match(l.body.openai.error, /отказа ключа/); noKey(l.raw, BAD);
  const d = await conn({ action: "oai.disconnect" });
  assert.strictEqual(d.body.ok, true); assert.ok(!secrets.has("conn:oai:" + UID));
  assert.strictEqual((await conn({ action: "list" })).body.openai.status, "off");
  assert.match((await conn({ action: "check", id: "openai" })).body.error, /Няма свързан OpenAI ключ/);
});

/* ================================================================ моделите и чатът */
test("userModels: only with a connected key, key is non-enumerable (never serialised)", async () => {
  assert.deepStrictEqual(await LLM.userModels(UID), []);
  await conn({ action: "oai.connect", key: KEY });
  const m = await LLM.userModels(UID);
  assert.deepStrictEqual(m.map((x) => x.id), ["oai:gpt-6.2-sol", "oai:gpt-6.2-astra", "oai:gpt-6.1-terra", "oai:gpt-6-luna"]);
  assert.strictEqual(m[0].provider, "openai_key"); assert.strictEqual(m[0].api, "gpt-6.2-sol"); assert.strictEqual(m[0].key, KEY);
  noKey(JSON.stringify(m), KEY); noKey(JSON.stringify(Object.assign({}, m[0])), KEY);
  assert.deepStrictEqual(LLM.catalog().filter((x) => x.provider === "openai_key"), [], "the global catalog stays untouched");
});

test("chat via Responses API: tools as function tools (strict:false), reasoning passed back, results by call_id", async () => {
  const [model] = await LLM.userModels(UID);
  const bodies = [];
  script = [
    (b) => { bodies.push(b); return json({ id: "r1", status: "completed", output: [{ type: "reasoning", id: "rs_1", encrypted_content: "ENC", summary: [] }, { type: "function_call", id: "fc_1", call_id: "call_1", name: "crm", arguments: '{"tool":"clients.search","input_json":"{\\"query\\":\\"Иван\\"}"}', status: "completed" }] }); },
    (b) => { bodies.push(b); return json({ id: "r2", status: "completed", output: [{ type: "message", id: "msg_1", role: "assistant", content: [{ type: "output_text", text: "Намерих 1 клиент: Иван (тест)." }] }] }); },
  ];
  const ran = [];
  const tools = [{ name: "crm", description: "CRM", parameters: { type: "OBJECT", properties: { tool: { type: "STRING", enum: ["clients.search"] }, input_json: { type: "STRING" } }, required: ["tool", "input_json"] } }];
  const text = await LLM.chat(model, { system: "Ти си Тед.", msgs: [{ role: "user", text: "Намери Иван" }, { role: "assistant", text: "Кой Иван?" }, { role: "user", text: "Иван Петров", files: [{ mime: "image/png", data: "QUJD" }] }], tools, run: async (c) => { ran.push(c); return { ok: true, result: [{ id: "c1", name: "Иван" }] }; }, uid: UID });
  assert.strictEqual(text, "Намерих 1 клиент: Иван (тест).");
  assert.deepStrictEqual(ran, [{ name: "crm", args: { tool: "clients.search", input_json: '{"query":"Иван"}' } }]);
  const b1 = bodies[0];
  assert.strictEqual(b1.model, "gpt-6.2-sol"); assert.strictEqual(b1.instructions, "Ти си Тед."); assert.strictEqual(b1.store, false);
  assert.deepStrictEqual(b1.include, ["reasoning.encrypted_content"]); assert.deepStrictEqual(b1.reasoning, { effort: "low" });
  assert.strictEqual(b1.temperature, undefined, "reasoning models get no temperature");
  assert.deepStrictEqual(b1.tools[0], { type: "function", name: "crm", description: "CRM", parameters: { type: "object", properties: { tool: { type: "string", enum: ["clients.search"] }, input_json: { type: "string" } }, required: ["tool", "input_json"] }, strict: false });
  assert.deepStrictEqual(b1.input[1], { role: "assistant", content: "Кой Иван?" });
  assert.deepStrictEqual(b1.input[2].content[1], { type: "input_image", image_url: "data:image/png;base64,QUJD" });
  assert.ok(/^[0-9a-f]{40}$/.test(b1.safety_identifier) && !b1.safety_identifier.includes(UID), "hashed, not the user id");
  const b2 = bodies[1];
  assert.deepStrictEqual(b2.input.slice(3).map((x) => x.type), ["reasoning", "function_call", "function_call_output"]);
  assert.strictEqual(b2.input[3].encrypted_content, "ENC");
  assert.strictEqual(b2.input[5].call_id, "call_1"); assert.deepStrictEqual(JSON.parse(b2.input[5].output), { ok: true, result: [{ id: "c1", name: "Иван" }] });
  script = null;
});

test("chat: exhausted credits throw an honest quota error (no key in it)", async () => {
  await conn({ action: "oai.connect", key: EMPTY });
  const [model] = await LLM.userModels(UID);
  await assert.rejects(LLM.chat(model, { system: "s", msgs: [{ role: "user", text: "x" }], tools: [], run: async () => ({}) }), (e) => e.quota === true && e.oai === "credit_balance_exhausted" && /Кредитите за месеца свършиха/.test(e.message) && !e.message.includes(EMPTY));
  await conn({ action: "oai.connect", key: KEY });
});

/* ================================================================ /api/assistant */
const A = require("./assistant.js");
const ask = (body) => run(A, body, "/api/assistant");
test("/api/assistant models: a connected OpenAI key adds nothing to the chat – its models stay for the other features, the green dot stays", async () => {
  const r = await ask({ action: "models" });
  assert.strictEqual(r.body.ok, true);
  assert.deepStrictEqual(r.body.models, []); assert.strictEqual(r.body.onyx.configured, false);
  assert.strictEqual(r.body.keys.openai, "connected");
  noKey(r.raw, KEY);
  const own = (await LLM.userModels(UID)).filter((m) => m.provider === "openai_key");
  assert.deepStrictEqual(own.map((m) => m.id), ["oai:gpt-6.2-sol", "oai:gpt-6.2-astra", "oai:gpt-6.1-terra", "oai:gpt-6-luna"]);
  assert.strictEqual(own[0].group, "Вашият ChatGPT Pro (API)"); assert.strictEqual(own[0].vision, true);
});

test("/api/assistant: a saved oai:… choice is answered by Onyx with a note and Ted's server tools still run", async () => {
  toolsSeen = []; calls.length = 0;
  process.env.ONYX_API_URL = "https://onyx.example.test"; process.env.ONYX_API_TOKEN = "test-onyx-token";
  const answers = [
    { tool_calls: [{ id: "call_9", type: "function", function: { name: "crm", arguments: JSON.stringify({ tool: "clients.search", input_json: JSON.stringify({ query: "Иван" }) }) } }] },
    { content: "Намерих Иван Петров." }
  ];
  const prev = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).startsWith("https://onyx.example.test/") ? json({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: null, ...answers.shift() } }] }) : prev(url, init));
  try {
    const r = await ask({ messages: [{ role: "user", text: "Намери Иван" }], model: "oai:gpt-6.2-sol" });
    assert.strictEqual(r.status, 200); assert.strictEqual(r.body.ok, true, JSON.stringify(r.body));
    assert.match(r.body.text, /Иван Петров/);
    assert.strictEqual(r.body.model, "onyx-7.3"); assert.strictEqual(r.body.model_name, "Onyx 7.3"); assert.match(r.body.fallback, /вече не се предлага/);
    assert.deepStrictEqual(r.body.actions, ["clients.search"]);
    assert.deepStrictEqual(toolsSeen, [{ tool: "clients.search", input: { query: "Иван" } }]);
    assert.ok(!calls.some((c) => c.url.includes("api.openai.com")), "the employee's OpenAI key is not used for the chat");
    noKey(r.raw, KEY);
  } finally { globalThis.fetch = prev; delete process.env.ONYX_API_URL; delete process.env.ONYX_API_TOKEN; }
});

test("/api/assistant: Onyx returns site media without calling a second image provider", async () => {
  toolsSeen = []; calls.length = 0;
  process.env.ONYX_API_URL = "https://onyx.example.test"; process.env.ONYX_API_TOKEN = "test-onyx-token";
  const answers = [
    { tool_calls: [{ id: "call_9", type: "function", function: { name: "crm", arguments: JSON.stringify({ tool: "images.generate", input_json: JSON.stringify({ prompt: "обзаведен хол" }) }) } }] },
    { content: "Готово: [AI снимка 1](https://onyx.example.test/api/v1/site-media/unique-image-test123.jpg)" }
  ];
  const prev = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).startsWith("https://onyx.example.test/") ? json({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: null, ...answers.shift() } }] }) : prev(url, init));
  try {
    const r = await ask({ messages: [{ role: "user", text: "Направи снимка на обзаведен хол" }], model: "oai:gpt-6.2-sol" });
    assert.strictEqual(r.status, 200); assert.strictEqual(r.body.ok, true, JSON.stringify(r.body));
    assert.ok(r.body.text.includes("https://imotinadezhda.bg/sm/unique-image-test123.jpg"),r.body.text);
    assert.doesNotMatch(r.body.text, /не е ясно дали е изпълнено/i);
    assert.strictEqual(r.body.model, "onyx-7.3"); assert.strictEqual(r.body.model_name, "Onyx 7.3"); assert.match(r.body.fallback, /вече не се предлага/);
    assert.deepStrictEqual(r.body.actions, []);
    assert.deepStrictEqual(toolsSeen, []);
    assert.ok(!calls.some((c) => c.url.includes("api.openai.com")), "the employee's OpenAI key is not used for the chat");
    noKey(r.raw, KEY);
  } finally { globalThis.fetch = prev; delete process.env.ONYX_API_URL; delete process.env.ONYX_API_TOKEN; }
});

test("/api/assistant without Onyx: a clear message, never a silent switch to another provider that has a key", async () => {
  process.env.OPENROUTER_API_KEY = "test-openrouter"; calls.length = 0;
  try {
    const r = await ask({ messages: [{ role: "user", text: "Здравей" }], model: "oai:gpt-6.2-sol" });
    assert.strictEqual(r.status, 503); assert.strictEqual(r.body.ok, false); assert.strictEqual(r.body.code, "onyx_not_configured");
    assert.match(r.body.error, /още не е настроен/);
    assert.ok(!calls.some((c) => /openai\.com|openrouter\.ai/.test(c.url)));
  } finally { delete process.env.OPENROUTER_API_KEY; }
});

/* ================================================================ снимки */
test("OAI.image: gpt-image-2.6-flare first; an unavailable model falls to the next; no credits stops at once", async () => {
  calls.length = 0; images = null;
  const g = await OAI.image(KEY, { prompt: "хол", aspect: "16:9", models: ["gpt-image-2.6-flare", "gpt-image-2"], uid: UID });
  assert.strictEqual(g.model, "gpt-image-2.6-flare"); assert.strictEqual(g.mime, "image/png"); assert.ok(g.buf.length > 4);
  const b = JSON.parse(calls.filter((c) => c.url.endsWith("/v1/images/generations"))[0].body);
  assert.deepStrictEqual({ model: b.model, size: b.size, quality: b.quality, n: b.n, output_format: b.output_format }, { model: "gpt-image-2.6-flare", size: "1536x1024", quality: "medium", n: 1, output_format: "jpeg" });
  images = { "gpt-image-2.6-flare": "404", "gpt-image-2.5-flare": "verify" };
  calls.length = 0;
  const g2 = await OAI.image(KEY, { prompt: "хол" });
  assert.strictEqual(g2.model, "gpt-image-2");
  assert.deepStrictEqual(calls.map((c) => c.body && JSON.parse(c.body).model), ["gpt-image-2.6-flare", "gpt-image-2.5-flare", "gpt-image-2"]);
  images = null; calls.length = 0;
  await assert.rejects(OAI.image(EMPTY, { prompt: "хол" }), (e) => e.code === "credit_balance_exhausted");
  assert.strictEqual(calls.length, 1, "exhausted credits: no second model");
  const ed = await OAI.image(KEY, { prompt: "по-светла", src: { buf: Buffer.from([0xff, 0xd8, 1]), mime: "image/jpeg" } });
  assert.strictEqual(ed.mime, "image/jpeg");
  const fd = calls.filter((c) => c.url.endsWith("/v1/images/edits"))[0].body;
  assert.strictEqual(fd.get("model"), "gpt-image-2.6-flare"); assert.strictEqual(fd.get("input_fidelity"), "high"); assert.ok(fd.get("image") instanceof Blob);
});

test("images.generate: with a key the picture is made with the employee's ChatGPT Pro and stored like other server pictures", async () => {
  const S = require("./_ted-skills.js");
  const uploads = [];
  const sb = { storage: { from: () => ({ upload: async (p, buf, o) => { uploads.push({ p, n: buf.length, type: o.contentType }); return { error: null }; }, createSignedUrl: async (p) => ({ data: { signedUrl: "https://example.test/signed/" + p }, error: null }) }) } };
  const ctx = { userId: UID, sb, token: "staff-token" };
  const r = await S.tools["images.generate"].run(ctx, { prompt: "виртуално обзаведен хол" });
  assert.strictEqual(r.model, "gpt-image-2.6-flare"); assert.match(r.via, /вашия OpenAI ключ/); assert.match(r.note, /направо тук, без ChatGPT/);
  assert.strictEqual(r.saved_to, "папка „Тед“"); assert.strictEqual(uploads.length, 1); assert.match(uploads[0].p, /^ted\/images\/\d{4}-\d{2}-\d{2}\/\d+-0\.png$/);
  assert.match(r.images[0].download_url, /^https:\/\/example\.test\/signed\/ted\/images\//);
  noKey(r, KEY);
  /* свършили кредити и няма резерва на сървъра → честна грешка */
  await conn({ action: "oai.connect", key: EMPTY });
  await assert.rejects(S.tools["images.generate"].run(ctx, { prompt: "хол" }), (e) => e.status === 429 && /с вашия OpenAI ключ: Кредитите за месеца свършиха/.test(e.message));
  /* без ключ и без ключове на сървъра – както досега */
  await conn({ action: "oai.disconnect" });
  await assert.rejects(S.tools["images.generate"].run(ctx, { prompt: "хол" }), /Няма ключ за снимки/);
});
