"use strict";
// Stage 03: model router, fallback, cost tracking, compaction, Hobby budget.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
const AI = require(path.join(root, "packages/ai/index.js"));
const LLM = require(path.join(root, "api/_llm.js"));
const WORKER_AI = require(path.join(root, "apps/worker/ai.js"));

let failed = 0;
function check(name, fn) {
  try { fn(); console.log("ok  " + name); }
  catch (e) { failed++; console.error("not ok  " + name + "\n    " + (e && e.stack || e)); }
}
async function checkAsync(name, fn) {
  try { await fn(); console.log("ok  " + name); }
  catch (e) { failed++; console.error("not ok  " + name + "\n    " + (e && e.stack || e)); }
}

const TENANT = "7e0d4a11-0d01-4e0d-8ade-000000000001";

function fail(status, message, extra) {
  const e = new Error(message || ("HTTP " + status));
  e.status = status;
  Object.assign(e, extra || {});
  e.retryable = status === 429 || status >= 500 || !!(extra && (extra.timeout || extra.network));
  return e;
}

function mockProviders(script) {
  const calls = [];
  const make = (id) => ({
    id,
    async chat(req) {
      calls.push({ provider: id, model: req.model });
      const next = script[id];
      if (typeof next === "function") return next(req, calls);
      if (next && next.error) throw next.error;
      return {
        text: (next && next.text) || (id + " ok"),
        toolCalls: [],
        usage: { prompt_tokens: (next && next.prompt_tokens) || 11, completion_tokens: (next && next.completion_tokens) || 7 },
        model: req.model,
        provider: id
      };
    }
  });
  return {
    calls,
    providers: { openai: make("openai"), xai: make("xai"), anthropic: make("anthropic"), gemini: make("gemini") }
  };
}

check("Hobby functions stay at 12 and vercel.json is untouched in shape", () => {
  const fns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.ok(fns.length <= 12, fns.join(","));
  assert.strictEqual(fns.length, 12);
  const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.ok(vercel.functions["api/assistant.js"]);
  assert.ok(vercel.rewrites.some((r) => r.destination === "/api/voice?fn=tts"));
});

check("shared router is reused by api/_llm.js and apps/worker", () => {
  assert.strictEqual(typeof LLM.complete, "function");
  assert.strictEqual(WORKER_AI.complete, AI.complete);
  const llmSrc = fs.readFileSync(path.join(root, "api/_llm.js"), "utf8");
  assert.match(llmSrc, /packages\/ai/);
  assert.match(llmSrc, /XAI_API_KEY/);
  assert.doesNotMatch(llmSrc, /llm_usage_logs/);
  const files = [
    "packages/ai/router.js",
    "packages/ai/pricing.js",
    "packages/ai/providers/openai.js",
    "packages/ai/providers/xai.js",
    "packages/ai/providers/anthropic.js",
    "packages/ai/providers/gemini.js",
    "packages/ai/systemPrompt.md"
  ];
  files.forEach((f) => assert.ok(fs.existsSync(path.join(root, f)), f));
  const blob = files.map((f) => fs.readFileSync(path.join(root, f), "utf8")).join("\n");
  assert.doesNotMatch(blob, /sk-[a-zA-Z0-9]{10,}/);
  assert.doesNotMatch(blob, /AIza[0-9A-Za-z_-]{10,}/);
});

check("classification and watcher pick cheap; reasoning/coding/vision pick the right class", () => {
  const providers = mockProviders({}).providers;
  assert.strictEqual(AI.classifyTask({ text: "класифицирай intent на съобщението" }), "classification");
  assert.strictEqual(AI.classifyTask({ text: "watcher scan", watcher: true }), "cheap");
  assert.strictEqual(AI.classifyTask({ text: "напиши function sort на javascript" }), "coding");
  assert.strictEqual(AI.classifyTask({ files: [{ mime: "image/png", data: "xx" }] }), "vision");
  assert.strictEqual(AI.classifyTask({ text: "защо цената се промени, сравни вариантите" }), "reasoning");
  const cheap = AI.selectRoute("classification", { providers });
  assert.strictEqual(cheap.taskClass, "classification");
  assert.ok(/lite|mini|haiku/.test(cheap.chain[0].model), cheap.chain[0].model);
  const watch = AI.selectRoute("cheap", { providers });
  assert.ok(/lite|mini|haiku/.test(watch.chain[0].model));
  const reasoning = AI.selectRoute("reasoning", { providers });
  assert.strictEqual(reasoning.chain[0].provider, "anthropic");
  assert.match(reasoning.chain[0].model, /sonnet/);
  const coding = AI.selectRoute("coding", { providers });
  assert.strictEqual(coding.taskClass, "coding");
  assert.match(coding.chain[0].model, /sonnet|gpt-4.1$/);
  const vision = AI.selectRoute("vision", { providers });
  assert.strictEqual(vision.taskClass, "vision");
  assert.strictEqual(vision.chain[0].provider, "gemini");
});

check("budget guard downgrades expensive classes to cheap", () => {
  AI.resetBudgets();
  const providers = mockProviders({}).providers;
  const over = AI.selectRoute("reasoning", { providers, tenantId: TENANT, budget: { limitUsd: 0 } });
  assert.strictEqual(over.taskClass, "cheap");
});

check("compaction shortens long chat and keeps system prompt plus recent turns", () => {
  const system = AI.loadSystemPrompt();
  assert.match(system, /untrusted_content/);
  assert.match(system, /Approval/);
  const messages = [];
  for (let i = 0; i < 40; i++) messages.push({ role: i % 2 ? "assistant" : "user", text: ("turn-" + i + " decision client_id=abc ").repeat(20) });
  messages.push({ role: "user", text: "последен въпрос за оглед утре" });
  const packed = AI.compact(messages, { system, limitTokens: 400, keepRecent: 4, triggerRatio: 0.8 });
  assert.strictEqual(packed.compacted, true);
  assert.ok(packed.tokensAfter < packed.tokensBefore);
  assert.strictEqual(packed.system, system);
  assert.ok(packed.messages.some((m) => /последен въпрос/.test(m.text)));
  assert.ok(packed.messages[0].compacted);
  assert.match(packed.messages[0].text, /Ключови факти|compacted history/);
});

(async () => {
  await checkAsync("primary 429/500/timeout falls through to a later provider", async () => {
    AI.resetBudgets();
    const timeoutErr = fail(0, "timeout", { timeout: true });
    const pack = mockProviders({
      anthropic: { error: fail(429, "rate limited") },
      openai: { error: fail(500, "upstream") },
      xai: { error: timeoutErr },
      gemini: { text: "fallback ok", prompt_tokens: 9, completion_tokens: 4 }
    });
    const writes = [];
    AI.setUsageSink((row) => writes.push(row));
    const out = await AI.complete({
      tenantId: TENANT,
      taskClass: "reasoning",
      messages: [{ role: "user", text: "сложен план" }],
      providers: pack.providers,
      timeoutMs: 50
    });
    assert.strictEqual(out.text, "fallback ok");
    assert.strictEqual(out.provider, "gemini");
    assert.ok(out.failovers.length >= 3);
    assert.ok(out.failovers.some((f) => f.reason === "http_429"));
    assert.ok(out.failovers.some((f) => f.reason === "http_500"));
    assert.ok(out.failovers.some((f) => f.reason === "timeout"));
    AI.setUsageSink(null);
  });

  await checkAsync("HTTP provider 429 then secondary provider succeeds", async () => {
    let openaiCalls = 0;
    const gemini = AI.createGeminiProvider({
      apiKey: "test-gemini",
      fetch: async () => {
        openaiCalls++;
        return new Response(JSON.stringify({ error: { message: "rate" } }), { status: 429, headers: { "Content-Type": "application/json" } });
      }
    });
    const xai = AI.createXaiProvider({
      apiKey: "test-xai",
      fetch: async () => new Response(JSON.stringify({
        model: "grok-3-mini",
        choices: [{ message: { content: "xai recovered" } }],
        usage: { prompt_tokens: 5, completion_tokens: 3 }
      }), { status: 200, headers: { "Content-Type": "application/json" } })
    });
    const out = await AI.complete({
      tenantId: TENANT,
      taskClass: "cheap",
      messages: [{ role: "user", text: "класифицирай" }],
      providers: { gemini, xai }
    });
    assert.ok(openaiCalls >= 1);
    assert.strictEqual(out.text, "xai recovered");
    assert.strictEqual(out.provider, "xai");
  });

  await checkAsync("each call records tokens, latency, and cost; missing creds degrade", async () => {
    const prevUrl = process.env.SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.ND_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const skipped = await AI.recordUsage({ tenant_id: TENANT, prompt_tokens: 1, completion_tokens: 1, cost_usd: 0, model: "x", provider: "openai" });
    assert.strictEqual(skipped.skipped, "no_credentials");
    if (prevUrl) process.env.SUPABASE_URL = prevUrl;
    if (prevKey) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;

    const pack = mockProviders({ gemini: { text: "classified", prompt_tokens: 12, completion_tokens: 3 } });
    const out = await AI.complete({
      tenantId: TENANT,
      taskClass: "classification",
      messages: [{ role: "user", text: "класифицирай" }],
      providers: pack.providers
    });
    assert.strictEqual(out.prompt_tokens, 12);
    assert.strictEqual(out.completion_tokens, 3);
    assert.ok(out.latency_ms >= 0);
    assert.ok(out.cost_usd > 0);
    assert.ok(/lite|mini|haiku/.test(out.model));
  });

  await checkAsync("usage_events migration is additive and CI Postgres stores every routed call", async () => {
    const sql = fs.readFileSync(path.join(root, "supabase/migrations/0003_ted_dot_stage03_usage.sql"), "utf8");
    assert.match(sql, /add column if not exists prompt_tokens/i);
    assert.match(sql, /add column if not exists latency_ms/i);
    assert.match(sql, /add column if not exists task_class/i);
    assert.match(sql, /add column if not exists provider/i);
    assert.doesNotMatch(sql, /create table/i);
    const usageTables = spawnSync("bash", ["-lc", "grep -R llm_usage_logs -n packages api apps supabase/migrations/0003_ted_dot_stage03_usage.sql || true"], { encoding: "utf8", cwd: root });
    assert.strictEqual(String(usageTables.stdout || "").trim(), "");
    const psql = spawnSync("psql", ["--version"], { encoding: "utf8" });
    if (psql.status !== 0) {
      console.log("skip  local Postgres is not available");
      return;
    }
    const db = "ted_stage03";
    spawnSync("sudo", ["-u", "postgres", "psql", "-c", "DROP DATABASE IF EXISTS " + db], { encoding: "utf8" });
    const created = spawnSync("sudo", ["-u", "postgres", "psql", "-c", "CREATE DATABASE " + db], { encoding: "utf8" });
    assert.strictEqual(created.status, 0, created.stderr);
    const setup = `
      create schema if not exists auth;
      create table if not exists auth.users (id uuid primary key, email text);
      create or replace function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create or replace function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
      $$;
      create table if not exists public.nd_staff (user_id uuid primary key, role text);
    `;
    let r = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-c", setup], { encoding: "utf8" });
    assert.strictEqual(r.status, 0, r.stderr);
    const apply = (p) => spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1"], { encoding: "utf8", input: fs.readFileSync(p, "utf8") });
    r = apply(path.join(root, "supabase/migrations/0001_ted_dot_multitenant.sql"));
    assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    r = apply(path.join(root, "supabase/migrations/0002_ted_dot_stage02_runtime.sql"));
    assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    r = apply(path.join(root, "supabase/migrations/0003_ted_dot_stage03_usage.sql"));
    assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    r = apply(path.join(root, "supabase/migrations/0003_ted_dot_stage03_usage.sql"));
    assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    r = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-t", "-A", "-c",
      "select count(*) from information_schema.columns where table_name='usage_events' and column_name in ('prompt_tokens','completion_tokens','latency_ms','provider','task_class','cost_usd')"], { encoding: "utf8" });
    assert.strictEqual(String(r.stdout).trim(), "6");
    r = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-t", "-A", "-c",
      "select relrowsecurity from pg_class where relname='usage_events'"], { encoding: "utf8" });
    assert.strictEqual(String(r.stdout).trim(), "t");

    process.env.TED_USAGE_PG_DB = db;
    const pack = mockProviders({
      gemini: { text: "ok-cheap", prompt_tokens: 21, completion_tokens: 8 }
    });
    const out = await AI.complete({
      tenantId: TENANT,
      taskClass: "classification",
      messages: [{ role: "user", text: "класифицирай заявката" }],
      providers: pack.providers
    });
    const row = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-t", "-A", "-c",
      "select prompt_tokens||','||completion_tokens||','||latency_ms||','||cost_usd||','||provider||','||task_class from public.usage_events where tenant_id = '" + TENANT + "' order by created_at desc limit 1"], { encoding: "utf8" });
    assert.strictEqual(row.status, 0, row.stderr);
    const parts = String(row.stdout).trim().split(",");
    assert.strictEqual(parts[0], "21");
    assert.strictEqual(parts[1], "8");
    assert.ok(Number(parts[2]) >= 0);
    assert.ok(Number(parts[3]) > 0);
    assert.strictEqual(parts[4], out.provider);
    assert.strictEqual(parts[5], "classification");
    delete process.env.TED_USAGE_PG_DB;
  });

  await checkAsync("xAI joins the existing _llm catalog only when XAI_API_KEY is set", async () => {
    const prev = process.env.XAI_API_KEY;
    delete process.env.XAI_API_KEY;
    assert.ok(!LLM.catalog().some((m) => m.provider === "xai"));
    process.env.XAI_API_KEY = "test-xai-key";
    assert.ok(LLM.catalog().some((m) => m.provider === "xai" && m.id === "grok-3-mini"));
    if (prev) process.env.XAI_API_KEY = prev; else delete process.env.XAI_API_KEY;
  });

  if (failed) {
    console.error(failed + " check(s) failed");
    process.exit(1);
  }
  console.log("stage 03 checks passed");
})();
