"use strict";
// Stage 05: MCP gateway, OAuth ConnectCard, skill loader, approvals, tenant isolation, Hobby 12.
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
const GW = require(path.join(root, "packages/tools/gateway.js"));
const OAUTH = require(path.join(root, "packages/tools/oauth.js"));
const SCHEMA = require(path.join(root, "packages/tools/schema.js"));
const SKILLS = require(path.join(root, "packages/skills/loader.js"));
const HTTP = require(path.join(root, "api/_gateway-http.js"));
const { createServer } = require(path.join(root, "apps/worker/server.js"));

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
const TENANT_B = "8f1e5b22-1e12-4f1e-9bde-000000000002";
const USER = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

function ctx(extra) {
  return Object.assign({ tenantId: TENANT, userId: USER, allowStdio: true }, extra || {});
}

function manyTools(n) {
  const tools = [];
  for (let i = 0; i < n; i++) {
    tools.push({
      name: "tool_" + i,
      description: "search listings " + i,
      inputSchema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] },
      annotations: { readOnlyHint: true }
    });
  }
  tools.push({
    name: "create_page",
    description: "write a page",
    inputSchema: { type: "object", required: ["title"], properties: { title: { type: "string", minLength: 1 } }, additionalProperties: false },
    scope: "write"
  });
  return tools;
}

check("Hobby functions stay at 12, no marketplace/connectors functions, vercel.json untouched", () => {
  const fns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.strictEqual(fns.length, 12, fns.join(","));
  assert.ok(!fns.includes("marketplace.js"));
  assert.ok(!fns.includes("connectors.js"));
  assert.ok(!fs.existsSync(path.join(root, "api/marketplace.js")));
  assert.ok(!fs.existsSync(path.join(root, "api/connectors.js")));
  const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.ok(vercel.functions["api/tools.js"]);
  const tools = fs.readFileSync(path.join(root, "api/tools.js"), "utf8");
  assert.match(tools, /_gateway-http/);
  const worker = fs.readFileSync(path.join(root, "apps/worker/server.js"), "utf8");
  assert.match(worker, /\/api\/marketplace/);
  assert.match(worker, /\/api\/connectors\//);
  assert.match(worker, /\/connect/);
  ["gateway.js", "oauth.js", "schema.js", "adapters.js"].forEach((f) => {
    assert.ok(fs.existsSync(path.join(root, "packages/tools", f)), f);
  });
  assert.ok(fs.existsSync(path.join(root, "packages/skills/loader.js")));
  const sql = fs.readFileSync(path.join(root, "supabase/migrations/0005_ted_dot_stage05_gateway.sql"), "utf8");
  assert.match(sql, /add column if not exists/i);
  assert.match(sql, /oauth_user_select/);
  assert.doesNotMatch(sql, /drop table/i);
});

check("JSON Schema rejects missing required and extra properties", () => {
  const schema = { type: "object", required: ["title"], properties: { title: { type: "string" } }, additionalProperties: false };
  assert.strictEqual(SCHEMA.validateArgs(schema, {}).ok, false);
  assert.strictEqual(SCHEMA.validateArgs(schema, { title: "ok", extra: 1 }).ok, false);
  assert.strictEqual(SCHEMA.validateArgs(schema, { title: "ok" }).ok, true);
});

(async () => {
  await checkAsync("dynamic MCP register per tenant, discover/search ≤80, schema validate", async () => {
    GW.resetGateway();
    const a = ctx();
    const reg = await GW.registerMcpServer(a, { name: "local-a", transport: "memory", tools: manyTools(90) });
    assert.ok(reg.ok, JSON.stringify(reg));
    const found = GW.discoverTools(a, "search listings", 80);
    assert.ok(found.length <= 80);
    assert.strictEqual(found.length, 80);
    const all = GW.discoverTools(a, "", 200);
    assert.ok(all.length <= 80);
    const bad = await GW.callTool(a, { tool: "tool_0", args: {} });
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.error, "invalid_args");
    const good = await GW.callTool(a, { tool: "tool_0", args: { q: "Шумен" } });
    assert.ok(good.ok, JSON.stringify(good));
    assert.match(good.result.text, /untrusted_content/);
  });

  await checkAsync("stdio transport works on worker context", async () => {
    GW.resetGateway();
    const script = path.join(root, "tests", "fixtures-mcp-stdio.cjs");
    fs.writeFileSync(script, [
      "const readline = require('readline');",
      "const rl = readline.createInterface({ input: process.stdin });",
      "rl.on('line', (line) => {",
      "  let msg; try { msg = JSON.parse(line); } catch (e) { return; }",
      "  if (msg.method === 'notifications/initialized') return;",
      "  let result = {};",
      "  if (msg.method === 'initialize') result = { protocolVersion: '2025-06-18', serverInfo: { name: 'stdio-mcp', version: '1' }, capabilities: { tools: {} } };",
      "  if (msg.method === 'tools/list') result = { tools: [{ name: 'ping', description: 'read ping', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }] };",
      "  if (msg.method === 'tools/call') result = { content: [{ type: 'text', text: 'pong' }] };",
      "  if (msg.id != null) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\\n');",
      "});"
    ].join("\n"));
    const denied = await GW.registerMcpServer(ctx({ allowStdio: false }), { name: "stdio", transport: "stdio", command: process.execPath, args: [script] });
    assert.strictEqual(denied.ok, false);
    const ok = await GW.registerMcpServer(ctx({ allowStdio: true }), { name: "stdio", transport: "stdio", command: process.execPath, args: [script] });
    assert.ok(ok.ok, JSON.stringify(ok));
    const call = await GW.callTool(ctx({ allowStdio: true }), { tool: "ping", args: {} });
    assert.ok(call.ok, JSON.stringify(call));
    assert.match(call.result.text, /pong/);
    try { fs.unlinkSync(script); } catch (e) {}
    GW.resetGateway();
  });

  await checkAsync("OAuth ConnectCard generates valid PKCE/state for Notion and never leaks tokens", async () => {
    GW.resetGateway();
    const started = await GW.startConnectorOAuth(ctx(), { provider: "notion" });
    assert.ok(started.ok);
    assert.strictEqual(started.provider, "notion");
    assert.strictEqual(started.code_challenge_method, "S256");
    assert.ok(started.state && started.state.length >= 16);
    assert.ok(started.nonce && started.nonce.length >= 8);
    assert.ok(started.code_challenge && started.code_challenge.length >= 40);
    const u = new URL(started.authorizeUrl);
    assert.strictEqual(u.searchParams.get("code_challenge_method"), "S256");
    assert.strictEqual(u.searchParams.get("state"), started.state);
    assert.ok(!started.access_token && !started.refresh_token && !started.code_verifier);
    const pending = OAUTH.peekPending(started.state);
    assert.ok(pending && pending.verifier);
    const expect = require("crypto").createHash("sha256").update(pending.verifier).digest("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    assert.strictEqual(started.code_challenge, expect);
    const done = await GW.finishOAuth(ctx(), { state: started.state, code: "test-code" });
    assert.ok(done.ok);
    const dumped = JSON.stringify(done);
    assert.doesNotMatch(dumped, /access_token|refresh_token|code_verifier/);
    const pub = GW.publicCredential(ctx(), done.connector_id);
    assert.ok(pub && pub.connected);
    assert.doesNotMatch(JSON.stringify(pub), /access_token|refresh_token/);
    const secret = GW.readCredentialSecret(ctx(), done.connector_id);
    assert.ok(secret && secret.access_token);
  });

  await checkAsync("skill loader catalog is metadata only; body loads only when relevant", async () => {
    SKILLS.resetSkills();
    const cat = SKILLS.catalog(ctx());
    assert.ok(cat.length >= 2);
    cat.forEach((s) => {
      assert.ok(s.name);
      assert.ok(s.description !== undefined);
      assert.strictEqual(s.body, undefined);
      assert.strictEqual(s.helpers, undefined);
    });
    const skip = SKILLS.loadSkill(ctx(), "notion-workspace", "покажи клиентите в CRM");
    assert.strictEqual(skip.loaded, false);
    assert.strictEqual(skip.body, undefined);
    const load = SKILLS.loadSkill(ctx(), "notion-workspace", "отвори Notion бележка");
    assert.strictEqual(load.loaded, true);
    assert.match(load.body, /ConnectCard|OAuth|Notion/);
    const runs = SKILLS.listRuns(ctx());
    assert.ok(runs.some((r) => r.status === "skipped"));
    assert.ok(runs.some((r) => r.status === "loaded"));
    assert.ok(runs.every((r) => r.tenant_id === TENANT && r.user_id === USER));
  });

  await checkAsync("external write without approval is blocked; tool_calls recorded", async () => {
    GW.resetGateway();
    await GW.registerMcpServer(ctx(), { name: "writer", transport: "memory", tools: manyTools(1) });
    const blocked = await GW.callTool(ctx(), { tool: "create_page", args: { title: "Нова" } });
    assert.strictEqual(blocked.ok, false);
    assert.strictEqual(blocked.error, "approval_required");
    const calls = GW.listCalls(ctx());
    assert.ok(calls.some((c) => c.status === "blocked" && c.tool_name === "create_page"));
    const decided = GW.decideApproval(ctx(), blocked.approval.id, "allow");
    assert.ok(decided.ok);
    const ran = await GW.callTool(ctx(), { tool: "create_page", args: { title: "Нова" }, approvalId: blocked.approval.id });
    assert.ok(ran.ok, JSON.stringify(ran));
    const after = GW.listCalls(ctx());
    assert.ok(after.some((c) => c.status === "ok" && c.tool_name === "create_page"));
    after.forEach((c) => {
      const dump = JSON.stringify(c);
      assert.doesNotMatch(dump, /access_token|refresh_token/);
      assert.ok(c.tenant_id && c.user_id && c.status);
      assert.ok(typeof c.latency_ms === "number");
    });
  });

  await checkAsync("tenant A cannot access, modify or delete tenant B connectors or tokens", async () => {
    GW.resetGateway();
    const a = ctx();
    const b = ctx({ tenantId: TENANT_B, userId: USER_B });
    const reg = await GW.registerMcpServer(b, { name: "secret-b", transport: "memory", tools: manyTools(1) });
    const started = await GW.startConnectorOAuth(b, { provider: "notion" });
    const done = await GW.finishOAuth(b, { state: started.state, code: "x" });
    assert.strictEqual(GW.listServers(a).length, 0);
    assert.ok(GW.listServers(b).some((s) => s.id === reg.server.id));
    const steal = GW.uninstall(a, reg.server.id);
    assert.strictEqual(steal.ok, false);
    assert.ok(GW.listServers(b).some((s) => s.id === reg.server.id));
    const cred = GW.credentialFor(a, done.connector_id);
    assert.strictEqual(cred.ok, false);
    const del = GW.deleteCredential(a, done.connector_id);
    assert.strictEqual(del.ok, false);
    assert.ok(GW.publicCredential(b, done.connector_id));
    const otherUser = GW.credentialFor(ctx({ userId: USER_B }), done.connector_id);
    assert.strictEqual(otherUser.ok, false);
  });

  await checkAsync("HTTP marketplace, connect, skills and worker REST never return tokens", async () => {
    GW.resetGateway();
    SKILLS.resetSkills();
    const orig = global.fetch;
    const json = (o, s) => ({ ok: (s || 200) < 400, status: s || 200, json: async () => o });
    global.fetch = async (url, init) => {
      const u = String(url);
      if (u.startsWith("http://127.0.0.1") || u.startsWith("http://localhost")) return orig(url, init);
      if (u.includes("/auth/v1/user")) return json({ id: USER, email: "a@b.c" });
      if (u.includes("nd_is_staff")) return json(true);
      if (u.includes("tenant_members")) return json([]);
      return json({}, 404);
    };
    try {
      const listed = await invoke(HTTP.handle, { method: "GET", url: "/api/tools?action=marketplace", headers: { authorization: "Bearer staff-token" } });
      assert.strictEqual(listed.status, 200);
      assert.ok(listed.body.ok);
      assert.ok(Array.isArray(listed.body.items));
      const skills = await invoke(HTTP.handle, { method: "GET", url: "/api/tools?action=skills", headers: { authorization: "Bearer staff-token" } });
      assert.ok(skills.body.skills.every((s) => s.body === undefined));
      const start = await invoke(HTTP.handle, {
        method: "POST",
        url: "/api/tools?action=connector_connect",
        headers: { authorization: "Bearer staff-token" },
        body: { provider: "notion" }
      });
      assert.ok(start.body.authorizeUrl);
      assert.doesNotMatch(JSON.stringify(start.body), /access_token|refresh_token|code_verifier/);
      const toolsJs = fs.readFileSync(path.join(root, "api/tools.js"), "utf8");
      assert.match(toolsJs, /matchesToolsAction/);

      const server = createServer();
      await new Promise((resolve) => server.listen(0, resolve));
      const port = server.address().port;
      const market = await fetchJson("http://127.0.0.1:" + port + "/api/marketplace", { headers: { Authorization: "Bearer staff-token" } });
      assert.strictEqual(market.status, 200);
      assert.ok(market.body.ok);
      const conn = await fetchJson("http://127.0.0.1:" + port + "/api/connectors/notion/connect", {
        method: "POST",
        headers: { Authorization: "Bearer staff-token", "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "notion" })
      });
      assert.strictEqual(conn.status, 200);
      assert.ok(conn.body.authorizeUrl);
      assert.doesNotMatch(JSON.stringify(conn.body), /access_token|refresh_token/);
      await new Promise((resolve) => server.close(resolve));
    } finally {
      global.fetch = orig;
    }
  });

  await checkAsync("migration 0005 applies twice and keeps oauth tokens unreadable", async () => {
    const psql = spawnSync("psql", ["--version"], { encoding: "utf8" });
    if (psql.status !== 0) {
      console.log("skip  local Postgres is not available");
      return;
    }
    const db = "ted_stage05";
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
    r = apply(path.join(root, "supabase/migrations/0005_ted_dot_stage05_gateway.sql"));
    assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    r = apply(path.join(root, "supabase/migrations/0005_ted_dot_stage05_gateway.sql"));
    assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    r = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-t", "-A", "-c",
      "select count(*) from information_schema.columns where table_name='tool_calls' and column_name in ('user_id','status','tool_name','created_at')"], { encoding: "utf8" });
    assert.strictEqual(String(r.stdout).trim(), "4");
    r = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-t", "-A", "-c",
      "select count(*) from information_schema.columns where table_name='oauth_credentials' and column_name in ('enc_access_token','enc_refresh_token')"], { encoding: "utf8" });
    assert.strictEqual(String(r.stdout).trim(), "2");

    process.env.TED_GATEWAY_PG_DB = db;
    GW.resetGateway();
    await GW.registerMcpServer(ctx(), { name: "pg-mcp", transport: "memory", tools: manyTools(1) });
    await GW.callTool(ctx(), { tool: "tool_0", args: { q: "x" } });
    r = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-t", "-A", "-c",
      "select count(*) from public.tool_calls where tenant_id = '" + TENANT + "' and user_id = '" + USER + "'"], { encoding: "utf8" });
    assert.ok(Number(String(r.stdout).trim()) >= 1, r.stdout + r.stderr);
    SKILLS.loadSkill(ctx(), "crm-documents", "направи pdf договор");
    r = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-t", "-A", "-c",
      "select count(*) from public.skill_runs where tenant_id = '" + TENANT + "'"], { encoding: "utf8" });
    assert.ok(Number(String(r.stdout).trim()) >= 1, r.stdout + r.stderr);
    delete process.env.TED_GATEWAY_PG_DB;
  });

  await checkAsync("existing connectors MCP tests still pass", async () => {
    const r = spawnSync(process.execPath, ["--test", "api/_connectors.test.js"], { cwd: root, encoding: "utf8" });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  });

  if (failed) {
    console.error(failed + " check(s) failed");
    process.exit(1);
  }
  GW.resetGateway();
  console.log("stage 05 checks passed");
  process.exit(0);
})();

function invoke(handler, req) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      end(body) { resolve({ status: this.statusCode, body: JSON.parse(body || "{}") }); }
    };
    Promise.resolve(handler(req, res)).catch((e) => resolve({ status: 500, body: { ok: false, error: String(e) } }));
  });
}

function fetchJson(url, init) {
  return fetch(url, init).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
}
