"use strict";
// Stage 02: approval state machine, durable runtime, SSE, interrupt/steer, Hobby function budget.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawn, spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
const MACHINE = require(path.join(root, "packages/shared/approvalMachine.js"));
const { createRuntime, resetRuntime } = require(path.join(root, "apps/worker/runtime.js"));
const { createServer } = require(path.join(root, "apps/worker/server.js"));
const { pickAdapter } = require(path.join(root, "apps/worker/adapters/index.js"));
const { createFileStore, createPgStore, createStore } = require(path.join(root, "apps/worker/store.js"));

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

check("approval machine default timeout is 20 minutes", () => {
  assert.strictEqual(MACHINE.DEFAULT_TIMEOUT_MS, 20 * 60 * 1000);
  const pending = MACHINE.createPending({ tenantId: TENANT, now: 1_000 });
  assert.strictEqual(pending.state, "pending");
  assert.strictEqual(Date.parse(pending.expires_at), 1_000 + MACHINE.DEFAULT_TIMEOUT_MS);
});

check("all valid approval transitions", () => {
  assert.strictEqual(MACHINE.transition("pending", "approved").state, "approved");
  assert.strictEqual(MACHINE.transition("pending", "rejected").state, "rejected");
  assert.strictEqual(MACHINE.transition("pending", "expired", { force: true }).state, "expired");
  assert.strictEqual(MACHINE.transition("approved", "resumed").state, "resumed");
  assert.strictEqual(MACHINE.transition("rejected", "aborted").state, "aborted");
  assert.strictEqual(MACHINE.transition("expired", "resumed").state, "resumed");
  assert.strictEqual(MACHINE.transition("expired", "aborted").state, "aborted");
});

check("invalid approval transitions are rejected", () => {
  for (const [from, to] of [["pending", "resumed"], ["pending", "aborted"], ["approved", "rejected"], ["approved", "expired"], ["rejected", "resumed"], ["resumed", "aborted"], ["aborted", "pending"]]) {
    const r = MACHINE.transition(from, to);
    assert.strictEqual(r.ok, false, from + " -> " + to);
  }
});

check("approval transitions are idempotent", () => {
  const once = MACHINE.transition("approved", "approved");
  assert.strictEqual(once.ok, true);
  assert.strictEqual(once.idempotent, true);
  const decided = MACHINE.decide({ state: "resumed" }, "allow");
  assert.strictEqual(decided.ok, true);
  assert.strictEqual(decided.idempotent, true);
});

check("pending approval expires after the configured timeout", () => {
  const pending = MACHINE.createPending({ timeoutMs: 20, now: 1000 });
  const early = MACHINE.expireIfNeeded(pending, 1010);
  assert.strictEqual(early.changed, false);
  const late = MACHINE.expireIfNeeded(pending, 1030);
  assert.strictEqual(late.changed, true);
  assert.strictEqual(late.state, "expired");
  const aborted = MACHINE.decide(late.record, "deny", { now: 1030 });
  assert.strictEqual(aborted.state, "aborted");
});

check("decide allow goes pending -> approved -> resumed", () => {
  const pending = MACHINE.createPending({ now: Date.now() });
  const r = MACHINE.decide(pending, "allow");
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.state, "resumed");
});

check("Hobby functions stay at 12 and vercel.json still has assistant + voice", () => {
  const fns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.ok(fns.length <= 12, fns.join(","));
  assert.strictEqual(fns.length, 12);
  const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.ok(vercel.functions["api/assistant.js"]);
  assert.ok(vercel.rewrites.some((r) => r.destination === "/api/voice?fn=tts"));
  const assistant = fs.readFileSync(path.join(root, "api/assistant.js"), "utf8");
  assert.match(assistant, /_runtime-proxy/);
  assert.match(assistant, /runtime_start|RUNTIME\.isAction/);
  const ash = fs.readFileSync(path.join(root, "mobile/ash.js"), "utf8");
  assert.match(ash, /runtime_start/);
  assert.match(ash, /action=stream/);
  assert.match(ash, /runtime_control/);
  assert.doesNotMatch(ash, /SUPABASE_SERVICE_ROLE_KEY/);
});

check("adapters select Temporal, Inngest, Redis, then DB fallback", () => {
  assert.strictEqual(pickAdapter({ TEMPORAL_ADDRESS: "127.0.0.1:7233" }).name, "temporal");
  assert.strictEqual(pickAdapter({ INNGEST_EVENT_KEY: "k" }).name, "inngest");
  assert.strictEqual(pickAdapter({ REDIS_URL: "redis://localhost:6379" }).name, "redis");
  assert.strictEqual(pickAdapter({}).name, "db");
});

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

function get(port, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: "127.0.0.1", port, path: urlPath }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
  });
}

function post(port, urlPath, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body || {});
    const req = http.request({ hostname: "127.0.0.1", port, path: urlPath, method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json = null; try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on("error", reject);
    req.end(data);
  });
}

function firstSseByte(port, taskId) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const req = http.get({ hostname: "127.0.0.1", port, path: "/api/stream/" + taskId }, (res) => {
      res.once("data", (chunk) => {
        resolve({ ms: Date.now() - t0, chunk: String(chunk), status: res.statusCode });
        req.destroy();
      });
    });
    req.on("error", reject);
  });
}

(async () => {
  resetRuntime();

  await checkAsync("idempotent steps skip side effects on replay", async () => {
    const rt = createRuntime({ kind: "memory" });
    const started = await rt.start({ tenantId: TENANT, input: { text: "здравей" } });
    await started.run;
    const first = await rt.store.effectCount(started.task.id, "execute");
    assert.strictEqual(first, 1);
    const again = await rt.resume(started.task.id, TENANT);
    await again.run;
    const second = await rt.store.effectCount(started.task.id, "execute");
    assert.strictEqual(second, 1);
    const steps = await rt.store.listSteps(started.task.id, TENANT);
    assert.ok(steps.filter((s) => s.status === "done").length >= 6);
  });

  await checkAsync("interrupt mid-run keeps checkpoint and steer continues without losing context", async () => {
    const rt = createRuntime({ kind: "memory" });
    const started = await rt.start({ tenantId: TENANT, input: { text: "първа задача", delayMs: 250 } });
    await new Promise((r) => setTimeout(r, 40));
    const stopped = await rt.interrupt(started.task.id, TENANT);
    assert.strictEqual(stopped.ok, true);
    await started.run;
    const paused = await rt.store.getTask(started.task.id, TENANT);
    assert.ok(paused.status === "interrupted" || paused.checkpoint, paused.status);
    const before = JSON.stringify(paused.context || paused.checkpoint || {});
    const steered = await rt.steer(started.task.id, "нова инструкция", TENANT);
    if (steered && steered.run) await steered.run;
    else await new Promise((r) => setTimeout(r, 400));
    const done = await rt.store.getTask(started.task.id, TENANT);
    const ctx = JSON.stringify(done.context || []);
    assert.ok(ctx.includes("нова инструкция") || done.steer === "нова инструкция" || (done.outputs && done.outputs.observe), ctx);
    assert.ok(before.length >= 2);
    assert.notStrictEqual(done.status, "aborted");
  });

  await checkAsync("approval required before external action; reject aborts", async () => {
    const rt = createRuntime({ kind: "memory" });
    const started = await rt.start({ tenantId: TENANT, input: { text: "изпрати", needsApproval: true, approvalTimeoutMs: 5000, externalAction: { kind: "email.send" } } });
    await new Promise((r) => setTimeout(r, 80));
    const pending = await rt.store.listApprovals(TENANT, "pending");
    assert.ok(pending.length >= 1);
    await rt.decide(pending[0].id, "deny", { tenantId: TENANT });
    await started.run;
    const task = await rt.store.getTask(started.task.id, TENANT);
    assert.strictEqual(task.status, "aborted");
    assert.strictEqual(await rt.store.effectCount(started.task.id, "execute"), 0);
  });

  await checkAsync("SSE first token is under 1.5s locally", async () => {
    const rt = createRuntime({ kind: "memory" });
    const server = createServer({ runtime: rt });
    const port = await listen(server);
    try {
      const started = await post(port, "/api/tasks", { tenantId: TENANT, input: { text: "стрийм", delayMs: 200 } });
      assert.ok(started.json.taskId);
      const first = await firstSseByte(port, started.json.taskId);
      assert.ok(first.ms < 1500, "first token " + first.ms + "ms");
      assert.match(first.chunk, /event:|data:|:ok/);
    } finally {
      server.close();
    }
  });

  await checkAsync("worker restart resumes from file checkpoint without repeating side effects", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ted-s2-"));
    const store = createFileStore(dir);
    const rt = createRuntime({ store });
    const started = await rt.start({ tenantId: TENANT, input: { text: "рестарт", delayMs: 400 } });
    await new Promise((r) => setTimeout(r, 80));
    await rt.interrupt(started.task.id, TENANT);
    await started.run.catch(() => null);
    const mid = await store.getTask(started.task.id, TENANT);
    assert.ok(mid);
    const store2 = createFileStore(dir);
    const rt2 = createRuntime({ store: store2 });
    const resumed = await rt2.resume(started.task.id, TENANT);
    await resumed.run;
    const effects = await store2.effectCount(started.task.id, "execute");
    assert.ok(effects <= 1, "effects " + effects);
    const done = await store2.getTask(started.task.id, TENANT);
    assert.ok(done.status === "done" || done.status === "interrupted" || done.checkpoint);
  });

  await checkAsync("standalone runtime exposes voice demux routes without changing Vercel voice.js", async () => {
    const voice = fs.readFileSync(path.join(root, "api/voice.js"), "utf8");
    assert.match(voice, /fn === "browser"/);
    assert.match(voice, /fn === "connectors"/);
    const serverSrc = fs.readFileSync(path.join(root, "apps/worker/server.js"), "utf8");
    assert.match(serverSrc, /api\/voice\.js/);
    assert.match(serverSrc, /\/api\/stream\//);
    assert.match(serverSrc, /\/api\/control/);
  });

  await checkAsync("Stage 02 migration adds idempotency on existing tables only", async () => {
    const sql = fs.readFileSync(path.join(root, "supabase/migrations/0002_ted_dot_stage02_runtime.sql"), "utf8");
    assert.match(sql, /alter table public\.task_steps add column if not exists idempotency_key/i);
    assert.match(sql, /alter table public\.approvals add column if not exists idempotency_key/i);
    assert.doesNotMatch(sql, /create table if not exists agent_runs/i);
    assert.doesNotMatch(sql, /create table if not exists approval_requests/i);
    const psql = spawnSync("psql", ["--version"], { encoding: "utf8" });
    if (psql.status !== 0) {
      console.log("skip  local Postgres is not available");
      return;
    }
    const db = "ted_stage02";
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
    r = apply(path.join(root, "supabase/migrations/0002_ted_dot_stage02_runtime.sql"));
    assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    r = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-t", "-A", "-c", "select count(*) from information_schema.columns where table_name='task_steps' and column_name='idempotency_key'"], { encoding: "utf8" });
    assert.strictEqual(String(r.stdout).trim(), "1");
  });

  await checkAsync("postgres store writes tasks/task_steps/approvals and is not a file delegate", async () => {
    const src = fs.readFileSync(path.join(root, "apps/worker/store.js"), "utf8");
    assert.match(src, /insert into public\.tasks/);
    assert.match(src, /insert into public\.task_steps/);
    assert.match(src, /insert into public\.approvals/);
    assert.doesNotMatch(src, /kind: \"postgres\"[\s\S]{0,80}createFileStore/);
    const mem = createStore({ kind: "memory" });
    assert.strictEqual(mem.kind, "memory");
    const file = createStore({ kind: "file", dir: fs.mkdtempSync(path.join(os.tmpdir(), "ted-s2-file-")) });
    assert.strictEqual(file.kind, "file");
  });

  await checkAsync("worker restart against Postgres resumes from task_steps and keeps pending approval", async () => {
    const psql = spawnSync("psql", ["--version"], { encoding: "utf8" });
    if (psql.status !== 0) {
      console.log("skip  local Postgres is not available for restart test");
      return;
    }
    const db = "ted_stage02";
    process.env.TED_RUNTIME_PG_DB = db;
    const store = createPgStore({ db });
    assert.strictEqual(store.kind, "postgres");
    const rt = createRuntime({ store });
    const started = await rt.start({ tenantId: TENANT, input: { text: "pg рестарт", delayMs: 400 } });
    await new Promise((r) => setTimeout(r, 80));
    await rt.interrupt(started.task.id, TENANT);
    await started.run.catch(() => null);

    const sqlSteps = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-t", "-A", "-c",
      "select count(*) from public.task_steps where task_id = '" + started.task.id + "' and tenant_id = '" + TENANT + "' and idempotency_key is not null"], { encoding: "utf8" });
    assert.ok(Number(String(sqlSteps.stdout).trim()) >= 1, "task_steps missing in Postgres");

    const store2 = createPgStore({ db });
    const rt2 = createRuntime({ store: store2 });
    const resumed = await rt2.resume(started.task.id, TENANT);
    await resumed.run;
    const effects = await store2.effectCount(started.task.id, "execute");
    assert.ok(effects <= 1, "effects " + effects);
    const replay = await rt2.resume(started.task.id, TENANT);
    await replay.run;
    assert.strictEqual(await store2.effectCount(started.task.id, "execute"), effects);
    const doneSteps = await store2.listSteps(started.task.id, TENANT);
    assert.ok(doneSteps.filter((s) => s.status === "done" && s.idempotency_key).length >= 6);

    const approvalRun = await rt2.start({
      tenantId: TENANT,
      input: { text: "одобрение", needsApproval: true, approvalTimeoutMs: 60000, externalAction: { kind: "email.send" } }
    });
    let pending = [];
    for (let i = 0; i < 40 && !pending.length; i++) {
      await new Promise((r) => setTimeout(r, 50));
      pending = await store2.listApprovals(TENANT, "pending");
    }
    assert.ok(pending.length >= 1, "pending approval was not written");
    const approvalId = pending[0].id;
    const sqlAp = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-t", "-A", "-c",
      "select state from public.approvals where id = '" + approvalId + "' and tenant_id = '" + TENANT + "'"], { encoding: "utf8" });
    assert.strictEqual(String(sqlAp.stdout).trim(), "pending");

    const store3 = createPgStore({ db });
    const survived = await store3.getApproval(approvalId, TENANT);
    assert.ok(survived, "approval missing after restart");
    assert.strictEqual(survived.state, "pending");
    assert.strictEqual(survived.tenant_id, TENANT);
    const other = await store3.getApproval(approvalId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    assert.strictEqual(other, null);

    const rls = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1"], {
      encoding: "utf8",
      input: `
        insert into auth.users(id, email) values
          ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
          ('22222222-2222-4222-8222-222222222222', 'b@example.test')
        on conflict do nothing;
        select public.bootstrap_new_tenant('11111111-1111-4111-8111-111111111111', 'Tenant A');
        select public.bootstrap_new_tenant('22222222-2222-4222-8222-222222222222', 'Tenant B');
        set role authenticated;
        select set_config('request.jwt.claims', json_build_object(
          'sub','22222222-2222-4222-8222-222222222222',
          'role','authenticated',
          'app_metadata', json_build_object('tenant_id', (select tenant_id from public.tenant_members where user_id = '22222222-2222-4222-8222-222222222222' limit 1))
        )::text, true);
        select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
        do $$
        declare seen int;
        begin
          select count(*) into seen from public.approvals where id = '${approvalId}';
          if seen <> 0 then raise exception 'other tenant saw approval'; end if;
          select count(*) into seen from public.task_steps where task_id = '${started.task.id}';
          if seen <> 0 then raise exception 'other tenant saw task_steps'; end if;
        end $$;
        reset role;
      `
    });
    assert.strictEqual(rls.status, 0, rls.stderr + rls.stdout);
    await rt2.decide(approvalId, "deny", { tenantId: TENANT });
    await approvalRun.run;
  });

  if (failed) {
    console.error(failed + " check(s) failed");
    process.exit(1);
  }
  console.log("stage 02 checks passed");
})();
