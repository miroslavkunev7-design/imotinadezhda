"use strict";
// Stage 10: 24/7 routines, verified webhooks, watchers, quiet hours, Hobby 12.
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
const ENGINE = require(path.join(root, "packages/routines/index.js"));
const HTTP = require(path.join(root, "api/_routines-http.js"));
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
  return Object.assign({ tenantId: TENANT, userId: USER }, extra || {});
}
function ctxB() {
  return { tenantId: TENANT_B, userId: USER_B };
}

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

function hmac(secret, payload) {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

process.env.TED_ROUTINE_TEST = "1";
process.env.TED_SAFETY_TEST = "1";
process.env.SLACK_SIGNING_SECRET = "slack-test-secret";
process.env.GITHUB_WEBHOOK_SECRET = "github-test-secret";
process.env.LINEAR_WEBHOOK_SECRET = "linear-test-secret";
process.env.SENTRY_WEBHOOK_SECRET = "sentry-test-secret";
process.env.PAGERDUTY_WEBHOOK_SECRET = "pagerduty-test-secret";
process.env.EMAIL_WEBHOOK_SECRET = "email-test-secret";
process.env.GROUP_WEBHOOK_SECRET = "group-test-secret";

check("Hobby functions stay at 12, no new api/*.js, vercel.json untouched", () => {
  const fns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.strictEqual(fns.length, 12, fns.join(","));
  ["webhooks.js", "routines.js", "watchers.js"].forEach((f) => assert.ok(!fns.includes(f), f));
  const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.ok(vercel.functions["api/tools.js"]);
  const tools = fs.readFileSync(path.join(root, "api/tools.js"), "utf8");
  assert.match(tools, /_routines-http/);
  const assistant = fs.readFileSync(path.join(root, "api/assistant.js"), "utf8");
  assert.match(assistant, /_routines-http/);
  const worker = fs.readFileSync(path.join(root, "apps/worker/server.js"), "utf8");
  assert.match(worker, /\/api\/webhooks\//);
  assert.match(worker, /\/api\/routines/);
  ["scheduler.js", "webhooks.js", "filters.js", "throttle.js"].forEach((f) => {
    assert.ok(fs.existsSync(path.join(root, "packages/routines", f)), f);
  });
  ["bills.js", "prices.js", "followups.js", "listings.js", "briefing.js"].forEach((f) => {
    assert.ok(fs.existsSync(path.join(root, "packages/watchers", f)), f);
  });
  const sql = fs.readFileSync(path.join(root, "supabase/migrations/0010_ted_dot_stage10_routines.sql"), "utf8");
  assert.match(sql, /add column if not exists/i);
  assert.match(sql, /revoke all on public\.routines from public/i);
  assert.match(sql, /revoke all on public\.watcher_events from authenticated, anon/i);
  assert.doesNotMatch(sql, /grant insert/i);
  assert.doesNotMatch(sql, /grant update/i);
  assert.doesNotMatch(sql, /grant delete/i);
  assert.doesNotMatch(sql, /drop table/i);
  const cloud = fs.readFileSync(path.join(root, "apps/ted-desktop/electron/backend/cloud.js"), "utf8");
  ["routine_list", "watcher_create", "quiet_hours_set", "briefing_get"].forEach((a) => assert.match(cloud, new RegExp(a)));
  const page = fs.readFileSync(path.join(root, "apps/ted-desktop/src/components/layout/ScheduledPage.jsx"), "utf8");
  const dot = fs.readFileSync(path.join(root, "apps/ted-desktop/src/components/layout/DotPage.jsx"), "utf8");
  assert.match(page, /ted\.cloud\.call/);
  assert.match(dot, /ted\.cloud\.call/);
  assert.doesNotMatch(page, /localStorage/);
  const ci = fs.readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(ci, /stage-10-routines/);
});

check("cron parser accepts 5-field expressions and rejects junk", () => {
  assert.ok(ENGINE.SCHED.parseCron("0 8 * * *"));
  assert.ok(ENGINE.SCHED.parseCron("*/15 9-17 * * 1-5"));
  assert.strictEqual(ENGINE.SCHED.parseCron("not a cron"), null);
  assert.strictEqual(ENGINE.SCHED.parseCron("0 8 * *"), null);
});

check("finite token budget rejects NaN and Infinity", () => {
  ENGINE.resetEngine();
  const bad = ENGINE.createRoutine(ctx(), { cron: "0 8 * * *", token_budget: Infinity });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.error, "invalid_budget");
  const nan = ENGINE.createRoutine(ctx(), { cron: "0 8 * * *", tokenBudget: Number.NaN });
  assert.strictEqual(nan.ok, false);
});

(async () => {
  await checkAsync("exact cron fires once and second tick is idempotent", async () => {
    ENGINE.resetEngine();
    const created = ENGINE.createRoutine(ctx(), { title: "Сутрин", cron: "0 8 * * *", timezone: "Europe/Sofia", timing: "exact", prompt: "преглед" });
    assert.ok(created.ok, JSON.stringify(created));
    // 2026-12-21 08:00 Europe/Sofia = 06:00 UTC (EET, UTC+2)
    const at = new Date("2026-12-21T06:00:00.000Z");
    const first = await ENGINE.tick(ctx(), at);
    const succeeded = (first.ran || []).filter((r) => r.ok && !r.skipped);
    assert.strictEqual(succeeded.length, 1, JSON.stringify(first));
    const second = await ENGINE.tick(ctx(), at);
    const skipped = (second.ran || []).filter((r) => r.skipped && r.reason === "idempotent");
    assert.ok(skipped.length >= 1, JSON.stringify(second));
    const runs = ENGINE.listRuns(ctx(), created.routine.id);
    assert.strictEqual(runs.runs.filter((r) => r.status === "succeeded").length, 1);
  });

  await checkAsync("flexible cron runs inside early/late window", async () => {
    ENGINE.resetEngine();
    ENGINE.createRoutine(ctx(), {
      title: "Гъвкав", cron: "0 8 * * *", timezone: "Europe/Sofia",
      timing: "flexible", earlyMinutes: 30, lateMinutes: 15, prompt: "flex"
    });
    const early = new Date("2026-12-21T05:40:00.000Z"); // 07:40 Sofia
    const miss = new Date("2026-12-21T05:20:00.000Z"); // 07:20 Sofia
    const missed = await ENGINE.tick(ctx(), miss);
    assert.strictEqual((missed.ran || []).filter((r) => r.ok && !r.skipped).length, 0, JSON.stringify(missed));
    ENGINE.resetEngine();
    ENGINE.createRoutine(ctx(), {
      title: "Гъвкав", cron: "0 8 * * *", timezone: "Europe/Sofia",
      timing: "flexible", earlyMinutes: 30, lateMinutes: 15, prompt: "flex"
    });
    const hit = await ENGINE.tick(ctx(), early);
    assert.strictEqual((hit.ran || []).filter((r) => r.ok && !r.skipped).length, 1, JSON.stringify(hit));
  });

  await checkAsync("exact cron does not fire 20 minutes early", async () => {
    ENGINE.resetEngine();
    ENGINE.createRoutine(ctx(), { cron: "0 8 * * *", timezone: "Europe/Sofia", timing: "exact", prompt: "x" });
    const early = new Date("2026-12-21T05:40:00.000Z");
    const out = await ENGINE.tick(ctx(), early);
    assert.strictEqual((out.ran || []).length, 0, JSON.stringify(out));
  });

  check("webhook signatures: valid passes, missing/invalid/expired fail closed", () => {
    const raw = Buffer.from(JSON.stringify({ type: "message", text: "hello" }));
    const ts = String(Math.floor(Date.now() / 1000));
    const slackSig = "v0=" + hmac(process.env.SLACK_SIGNING_SECRET, "v0:" + ts + ":" + raw.toString("utf8"));
    const ok = ENGINE.HOOKS.verifySignature("slack", raw, { "x-slack-signature": slackSig, "x-slack-request-timestamp": ts });
    assert.ok(ok.ok, JSON.stringify(ok));
    const missing = ENGINE.HOOKS.verifySignature("slack", raw, {});
    assert.strictEqual(missing.ok, false);
    assert.strictEqual(missing.status, 401);
    const bad = ENGINE.HOOKS.verifySignature("slack", raw, { "x-slack-signature": "v0=deadbeef", "x-slack-request-timestamp": ts });
    assert.strictEqual(bad.ok, false);
    const expiredTs = String(Math.floor(Date.now() / 1000) - 600);
    const expiredSig = "v0=" + hmac(process.env.SLACK_SIGNING_SECRET, "v0:" + expiredTs + ":" + raw.toString("utf8"));
    const expired = ENGINE.HOOKS.verifySignature("slack", raw, { "x-slack-signature": expiredSig, "x-slack-request-timestamp": expiredTs });
    assert.strictEqual(expired.ok, false);
    assert.strictEqual(expired.error, "replay");

    const gh = "sha256=" + hmac(process.env.GITHUB_WEBHOOK_SECRET, raw);
    assert.ok(ENGINE.HOOKS.verifySignature("github", raw, { "x-hub-signature-256": gh }).ok);
    assert.strictEqual(ENGINE.HOOKS.verifySignature("github", raw, {}).ok, false);

    const linearRaw = Buffer.from(JSON.stringify({ type: "Issue", webhookTimestamp: Date.now() }));
    const lin = hmac(process.env.LINEAR_WEBHOOK_SECRET, linearRaw);
    assert.ok(ENGINE.HOOKS.verifySignature("linear", linearRaw, { "linear-signature": lin }).ok);
    assert.strictEqual(ENGINE.HOOKS.verifySignature("linear", raw, { "linear-signature": hmac(process.env.LINEAR_WEBHOOK_SECRET, raw) }).ok, false);
    const sen = hmac(process.env.SENTRY_WEBHOOK_SECRET, raw);
    assert.ok(ENGINE.HOOKS.verifySignature("sentry", raw, { "sentry-hook-signature": sen }).ok);
    const pd = "v1=" + hmac(process.env.PAGERDUTY_WEBHOOK_SECRET, raw);
    assert.ok(ENGINE.HOOKS.verifySignature("pagerduty", raw, { "x-pagerduty-signature": pd }).ok);
    const emTs = String(Math.floor(Date.now() / 1000));
    const em = hmac(process.env.EMAIL_WEBHOOK_SECRET, emTs + "." + raw.toString("utf8"));
    assert.ok(ENGINE.HOOKS.verifySignature("email", raw, { "x-email-signature": em, "x-email-timestamp": emTs }).ok);
    assert.strictEqual(ENGINE.HOOKS.verifySignature("email", raw, { "x-email-signature": em }).ok, false);
    const grTs = String(Math.floor(Date.now() / 1000));
    const gr = hmac(process.env.GROUP_WEBHOOK_SECRET, grTs + "." + raw.toString("utf8"));
    assert.ok(ENGINE.HOOKS.verifySignature("group", raw, { "x-group-signature": gr, "x-group-timestamp": grTs }).ok);
  });

  await checkAsync("production webhook fails closed when secret is unconfigured", async () => {
    const prev = process.env.NODE_ENV;
    const secret = process.env.SLACK_SIGNING_SECRET;
    process.env.NODE_ENV = "production";
    delete process.env.SLACK_SIGNING_SECRET;
    const raw = Buffer.from("{}");
    const out = ENGINE.HOOKS.verifySignature("slack", raw, { "x-slack-signature": "v0=abc", "x-slack-request-timestamp": "1" });
    assert.strictEqual(out.ok, false);
    assert.strictEqual(out.status, 503);
    process.env.SLACK_SIGNING_SECRET = secret;
    if (prev == null) delete process.env.NODE_ENV; else process.env.NODE_ENV = prev;
  });

  await checkAsync("pre-LLM filter drops noise without waking the model", async () => {
    ENGINE.resetEngine();
    const before = ENGINE.llmCount();
    const watcher = ENGINE.createWatcher(ctx(), { kind: "generic", source: "slack", filter: { sources: ["github"], keywords: ["urgent-pr"] } });
    const dropped = await ENGINE.ingestEvent(ctx(), { source: "slack", type: "message", title: "hello noise", text: "hello" }, { watcherId: watcher.watcher.id, wake: true });
    assert.ok(dropped.dropped, JSON.stringify(dropped));
    assert.strictEqual(dropped.llm, false);
    assert.strictEqual(ENGINE.llmCount(), before);
    const runs = ENGINE.listRuns(ctx());
    assert.ok(runs.runs.some((r) => r.status === "skipped" && r.filter_decision === "drop"));
  });

  await checkAsync("identical event within TTL produces 0 duplicate notifications", async () => {
    ENGINE.resetEngine();
    ENGINE.setQuietHours(ctx(), { quiet_hours: { start: "03:00", end: "03:01" }, cooldown_ms: 0, max_per_hour: 50 });
    const ev = { source: "github", type: "push", title: "same-push", id: "abc" };
    const first = await ENGINE.ingestEvent(ctx(), ev, { now: new Date("2026-12-21T10:00:00.000Z") });
    assert.strictEqual(first.notifications, 1, JSON.stringify(first));
    const second = await ENGINE.ingestEvent(ctx(), ev, { now: new Date("2026-12-21T10:00:05.000Z") });
    assert.ok(second.duplicate, JSON.stringify(second));
    assert.strictEqual(second.notifications, 0);
    const notes = ENGINE.listNotifications(ctx()).notifications.filter((n) => n.sent_at);
    assert.strictEqual(notes.length, 1);
  });

  await checkAsync("non-urgent event during 22:00–08:00 is deferred, never sent immediately", async () => {
    ENGINE.resetEngine();
    ENGINE.setQuietHours(ctx(), { timezone: "Europe/Sofia", quiet_hours: { start: "22:00", end: "08:00" }, cooldown_ms: 0 });
    // 23:00 Sofia = 21:00 UTC
    const night = new Date("2026-12-21T21:00:00.000Z");
    const out = await ENGINE.ingestEvent(ctx(), { source: "email", type: "mail", title: "newsletter", score: 20 }, { now: night });
    assert.ok(out.deferred, JSON.stringify(out));
    assert.strictEqual(out.notifications, 0);
    const notes = ENGINE.listNotifications(ctx()).notifications;
    assert.ok(notes.some((n) => n.deferred && !n.sent_at), JSON.stringify(notes));
    const briefing = ENGINE.buildBriefing(ctx(), new Date("2026-12-22T06:00:00.000Z"));
    assert.ok(briefing.deferred >= 1, JSON.stringify(briefing));
    assert.match(briefing.text, /Отложени/);
  });

  await checkAsync("anti-spam cooldown and priority scoring", async () => {
    ENGINE.resetEngine();
    ENGINE.setQuietHours(ctx(), { quiet_hours: { start: "03:00", end: "03:01" }, cooldown_ms: 60000, max_per_hour: 5 });
    const t0 = new Date("2026-12-21T10:00:00.000Z");
    const a = await ENGINE.ingestEvent(ctx(), { source: "github", type: "push", title: "one", id: "1", score: 80 }, { now: t0 });
    assert.strictEqual(a.notifications, 1, JSON.stringify(a));
    const b = await ENGINE.ingestEvent(ctx(), { source: "github", type: "push", title: "two", id: "2", score: 80 }, { now: new Date(t0.getTime() + 1000) });
    assert.strictEqual(b.delivery.action, "throttle", JSON.stringify(b));
    assert.strictEqual(ENGINE.THROTTLE.scoreEvent({ source: "pagerduty", type: "incident" }) >= 90, true);
    assert.ok(ENGINE.THROTTLE.scoreEvent({ source: "email", type: "mail", score: 99, critical: true }) <= 40);
  });

  await checkAsync("per-routine token budget stops execution when exceeded", async () => {
    ENGINE.resetEngine();
    const created = ENGINE.createRoutine(ctx(), { cron: "0 8 * * *", timezone: "Europe/Sofia", prompt: "x".repeat(4000), token_budget: 1 });
    assert.ok(created.ok);
    const at = new Date("2026-12-21T06:00:00.000Z");
    const out = await ENGINE.tick(ctx(), at);
    const failedBudget = (out.ran || []).some((r) => r.error === "budget_exceeded" || (r.run && r.run.skip_reason === "budget_exceeded"));
    assert.ok(failedBudget, JSON.stringify(out));
  });

  check("all five watchers evaluate deterministically", () => {
    const bill = ENGINE.evaluateWatcher("bills", { amount: 200, baseline: 100, spikePct: 25 });
    assert.strictEqual(bill.hit, true);
    const price = ENGINE.evaluateWatcher("prices", { price: 90, previous: 120, dropPct: 10, target: 95 });
    assert.strictEqual(price.hit, true);
    const follow = ENGINE.evaluateWatcher("followups", { lastContact: "2026-12-01T00:00:00.000Z", slaHours: 48 }, new Date("2026-12-21T00:00:00.000Z"));
    assert.strictEqual(follow.hit, true);
    const listings = ENGINE.evaluateWatcher("listings", {
      listings: [{ id: "L1", city: "Шумен", price: 80000, title: "Двустаен" }, { id: "L1", city: "Шумен", price: 80000, title: "Двустаен" }],
      criteria: { city: "Шумен", maxPrice: 90000 },
      seen: []
    });
    assert.strictEqual(listings.hit, true);
    assert.strictEqual(listings.count, 1);
    const briefing = ENGINE.evaluateWatcher("briefing", { deferred: [{ title: "нощно" }], calendar: [{ title: "оглед" }], tasks: [{ title: "обади се" }], hits: [bill] });
    assert.match(briefing.text, /Сутрешен преглед/);
  });

  await checkAsync("cross-tenant store isolation", async () => {
    ENGINE.resetEngine();
    ENGINE.createRoutine(ctx(), { cron: "0 9 * * *", prompt: "a" });
    ENGINE.createWatcher(ctx(), { kind: "bills", source: "bills" });
    const leakR = ENGINE.listRoutines(ctxB());
    const leakW = ENGINE.listWatchers(ctxB());
    assert.strictEqual((leakR.routines || []).length, 0);
    assert.strictEqual((leakW.watchers || []).length, 0);
    assert.strictEqual((ENGINE.listRoutines(ctx()).routines || []).length, 1);
  });

  await checkAsync("HTTP webhook ingest and worker POST /api/webhooks/:source keep query params", async () => {
    ENGINE.resetEngine();
    const raw = JSON.stringify({ type: "push", title: "repo" });
    const sig = "sha256=" + hmac(process.env.GITHUB_WEBHOOK_SECRET, raw);
    const worker = createServer();
    const port = await listen(worker);
    const res = await fetch("http://127.0.0.1:" + port + "/api/webhooks/github?foo=1", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": sig,
        "x-github-event": "push",
        "x-tenant-id": TENANT,
        "x-user-id": USER
      },
      body: raw
    }).then(async (r) => ({ status: r.status, json: await r.json() }));
    worker.close();
    assert.strictEqual(res.status, 200, JSON.stringify(res));
    assert.ok(res.json.ok, JSON.stringify(res.json));
    assert.strictEqual(res.json.source, "github");
  });

  await checkAsync("worker routine list is tenant scoped in test mode", async () => {
    ENGINE.resetEngine();
    ENGINE.createRoutine(ctx(), { cron: "0 10 * * *", prompt: "a" });
    const worker = createServer();
    const port = await listen(worker);
    const mine = await fetch("http://127.0.0.1:" + port + "/api/routines?action=routine_list", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-id": TENANT, "x-user-id": USER },
      body: JSON.stringify({ tenantId: TENANT, userId: USER })
    }).then(async (r) => r.json());
    const other = await fetch("http://127.0.0.1:" + port + "/api/routines?action=routine_list", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-id": TENANT_B, "x-user-id": USER_B },
      body: JSON.stringify({ tenantId: TENANT_B, userId: USER_B })
    }).then(async (r) => r.json());
    worker.close();
    assert.ok((mine.routines || []).length >= 1, JSON.stringify(mine));
    assert.strictEqual((other.routines || []).length, 0, JSON.stringify(other));
  });

  const psql = spawnSync("psql", ["--version"], { encoding: "utf8" });
  if (psql.status === 0) {
    await checkAsync("migration 0010 applies twice, hides payloads, isolates tenant+user", async () => {
      const db = "ted_stage10_rt";
      spawnSync("sudo", ["-u", "postgres", "psql", "-c", "DROP DATABASE IF EXISTS " + db], { encoding: "utf8" });
      const created = spawnSync("sudo", ["-u", "postgres", "psql", "-c", "CREATE DATABASE " + db], { encoding: "utf8" });
      assert.strictEqual(created.status, 0, created.stderr);
      const file = (p) => spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1"], { encoding: "utf8", input: fs.readFileSync(p, "utf8") });
      const run = (sql) => spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
      let r = run(`
        create schema if not exists auth;
        create table if not exists auth.users (id uuid primary key, email text);
        create or replace function auth.uid() returns uuid language sql stable as $$
          select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
        $$;
        create or replace function auth.jwt() returns jsonb language sql stable as $$
          select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
        $$;
        create table if not exists public.nd_staff (user_id uuid primary key, role text);
      `);
      assert.strictEqual(r.status, 0, r.stderr);
      ["0001_ted_dot_multitenant.sql", "0010_ted_dot_stage10_routines.sql", "0010_ted_dot_stage10_routines.sql"].forEach((f) => {
        const out = file(path.join(root, "supabase/migrations", f));
        assert.strictEqual(out.status, 0, f + " " + out.stderr);
      });
      r = run(`
        insert into auth.users(id, email) values
          ('${USER}', 'a@example.test'),
          ('${USER_B}', 'b@example.test')
          on conflict do nothing;
        insert into tenants (id, name) values
          ('${TENANT}', 'Stage10 A'),
          ('${TENANT_B}', 'Stage10 B')
          on conflict do nothing;
        insert into tenant_members (tenant_id, user_id, role) values
          ('${TENANT}', '${USER}', 'owner'),
          ('${TENANT_B}', '${USER_B}', 'owner')
          on conflict do nothing;
        insert into routines (tenant_id, user_id, cron, timezone, prompt, title, timing) values
          ('${TENANT}', '${USER}', '0 8 * * *', 'Europe/Sofia', 'secret-prompt', 'A', 'exact'),
          ('${TENANT_B}', '${USER_B}', '0 8 * * *', 'Europe/Sofia', 'other-prompt', 'B', 'exact');
        insert into watchers (tenant_id, user_id, source, filter, kind) values
          ('${TENANT}', '${USER}', 'bills', '{"k":1}', 'bills');
        insert into watcher_events (tenant_id, user_id, payload, score, notified, dedup_hash) values
          ('${TENANT}', '${USER}', '{"hidden":true}', 70, false, 'abc');
        grant authenticated to postgres;
        set role authenticated;
        select set_config('request.jwt.claim.sub', '${USER}', true);
        select set_config('request.jwt.claims', '{"sub":"${USER}","app_metadata":{"tenant_id":"${TENANT}"}}', true);
        do $$
        declare n int; leaked boolean := false;
        begin
          select count(*) into n from routines;
          if n <> 1 then raise exception 'routine isolation failed: %', n; end if;
          begin
            perform prompt from routines;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected routines.prompt'; end if;
          begin
            perform payload from watcher_events;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected watcher_events.payload'; end if;
          begin
            insert into routines (tenant_id, user_id, cron) values ('${TENANT}', '${USER}', '0 1 * * *');
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated inserted routines'; end if;
        end $$;
        reset role;
      `);
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    });
  } else {
    console.log("skip  local Postgres is not available for Stage 10 SQL");
  }

  check("H1 stripSecrets keeps tokens and tokens_used", () => {
    const src = fs.readFileSync(path.join(root, "api/_routines-http.js"), "utf8");
    assert.match(src, /k !== "tokens"/);
    assert.match(src, /k !== "tokens_used"/);
    const send = HTTP.send;
    assert.ok(typeof send === "function");
  });

  check("H2 finiteNum rejects null empty boolean; spoofed score ignored", () => {
    assert.strictEqual(ENGINE.THROTTLE.finiteNum(null), null);
    assert.strictEqual(ENGINE.THROTTLE.finiteNum(""), null);
    assert.strictEqual(ENGINE.THROTTLE.finiteNum(false), null);
    assert.strictEqual(ENGINE.THROTTLE.finiteNum(true), null);
    assert.strictEqual(ENGINE.THROTTLE.scoreEvent({ source: "email", score: null, critical: true, priority: 100 }), 20);
  });

  check("H3 filters cap regex, reject nested quantifiers and proto paths", () => {
    assert.strictEqual(ENGINE.FILTERS.matchRegex("abc", "(a+)+"), false);
    assert.strictEqual(ENGINE.FILTERS.matchRegex("x".repeat(10), "x".repeat(201)), false);
    assert.strictEqual(ENGINE.FILTERS.fieldOf({ a: 1 }, "__proto__"), undefined);
    assert.strictEqual(ENGINE.FILTERS.fieldOf({ constructor: { x: 1 } }, "constructor.x"), undefined);
    const polluted = Object.create({ hidden: 1 });
    polluted.ok = 2;
    assert.strictEqual(ENGINE.FILTERS.fieldOf(polluted, "hidden"), undefined);
    assert.strictEqual(ENGINE.FILTERS.fieldOf(polluted, "ok"), 2);
  });

  check("H4 cron rejects non-integers and invalid timezone", () => {
    assert.strictEqual(ENGINE.SCHED.parseCron("*/1.5 * * * *"), null);
    assert.strictEqual(ENGINE.SCHED.parseCron("-5 * * * *"), null);
    assert.strictEqual(ENGINE.SCHED.parseCron("1-5-9 * * * *"), null);
    const badTz = ENGINE.createRoutine(ctx(), { cron: "0 8 * * *", timezone: "Not/AZone" });
    assert.strictEqual(badTz.ok, false);
    assert.strictEqual(badTz.error, "invalid_timezone");
  });

  check("H5 ctxOk and patch validation", () => {
    ENGINE.resetEngine();
    assert.strictEqual(ENGINE.listWatchers({}).ok, false);
    assert.strictEqual(ENGINE.getQuietHours(null).error, "forbidden");
    const created = ENGINE.createRoutine(ctx(), { cron: "0 8 * * *", timezone: "Europe/Sofia" });
    const badStatus = ENGINE.patchRoutine(ctx(), created.routine.id, { status: "running" });
    assert.strictEqual(badStatus.error, "invalid_status");
    const moved = ENGINE.patchRoutine(ctx(), created.routine.id, { cron: "30 9 * * *" });
    assert.ok(moved.ok && moved.routine.next_run);
    const badRate = ENGINE.patchWatcher(ctx(), "missing", { max_per_hour: -1 });
    assert.ok(badRate.error === "not_found" || badRate.error === "invalid_rate");
    const w = ENGINE.createWatcher(ctx(), { kind: "bills" });
    assert.strictEqual(ENGINE.patchWatcher(ctx(), w.watcher.id, { max_per_hour: "" }).error, "invalid_rate");
  });

  await checkAsync("H6 filter drop does not take slot lock; cost budget enforced; no double LLM", async () => {
    ENGINE.resetEngine();
    const routine = ENGINE.createRoutine(ctx(), { cron: "0 8 * * *", timezone: "Europe/Sofia", prompt: "p", filter: { sources: ["github"] }, cost_budget: 0 });
    const drop = await ENGINE.executeRoutine(ctx(), ENGINE.STORE.routines.get(ENGINE.STORE.keyOf(ctx(), routine.routine.id)), new Date("2026-12-21T06:00:00.000Z"), { source: "slack", type: "message", title: "n" });
    assert.strictEqual(drop.reason, "filter_drop");
    assert.strictEqual(ENGINE.STORE.locks.size, 0);
    ENGINE.resetEngine();
    const costly = ENGINE.createRoutine(ctx(), { cron: "0 8 * * *", timezone: "Europe/Sofia", prompt: "p", cost_budget: 0 });
    const row = ENGINE.STORE.routines.get(ENGINE.STORE.keyOf(ctx(), costly.routine.id));
    row.cost_used = 1;
    const over = await ENGINE.tick(ctx(), new Date("2026-12-21T06:00:00.000Z"));
    assert.ok((over.ran || []).some((r) => r.error === "budget_exceeded"), JSON.stringify(over));
    ENGINE.resetEngine();
    const r2 = ENGINE.createRoutine(ctx(), { cron: "* * * * *", timezone: "Europe/Sofia", prompt: "once" });
    const before = ENGINE.llmCount();
    await ENGINE.ingestEvent(ctx(), { source: "github", type: "push", title: "x", id: "z" }, { routineId: r2.routine.id, now: new Date() });
    assert.strictEqual(ENGINE.llmCount(), before + 1);
  });

  check("M1 assistant webhook_ingest is not taken from parsed JSON action", () => {
    const assistant = fs.readFileSync(path.join(root, "api/assistant.js"), "utf8");
    assert.match(assistant, /b\.action !== "webhook_ingest"/);
  });

  check("M2/M3 HTTP maps unknown_action and invalid now; proxy keeps extra webhook headers", () => {
    const src = fs.readFileSync(path.join(root, "api/_routines-http.js"), "utf8");
    assert.match(src, /unknown_action/);
    assert.match(src, /budget_exceeded" \? 429/);
    assert.match(src, /x-linear-signature/);
    assert.match(src, /x-email-timestamp/);
    assert.match(src, /now_forbidden/);
    assert.match(src, /_httpStatus/);
  });

  check("M4 bills/prices reject empty numbers; listings require price when maxPrice set", () => {
    assert.strictEqual(ENGINE.evaluateWatcher("bills", { amount: "", baseline: 10 }).hit, false);
    assert.strictEqual(ENGINE.evaluateWatcher("prices", { price: null, target: 1 }).hit, false);
    const miss = ENGINE.evaluateWatcher("listings", { listings: [{ id: "1", city: "Шумен", title: "x" }], criteria: { city: "Шумен", maxPrice: 9 } });
    assert.strictEqual(miss.hit, false);
  });

  await checkAsync("C1 production webhook resolves tenant from map and ignores unsigned tenant headers", async () => {
    ENGINE.resetEngine();
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    const raw = Buffer.from(JSON.stringify({ type: "push", title: "mapped" }));
    const sig = "sha256=" + hmac(process.env.GITHUB_WEBHOOK_SECRET, raw);
    const unmapped = await ENGINE.receiveWebhook("github", raw, { "x-hub-signature-256": sig, "x-tenant-id": TENANT, "x-user-id": USER }, {});
    assert.strictEqual(unmapped.ok, false);
    assert.ok(unmapped.status === 401 || unmapped.status === 503, JSON.stringify(unmapped));
    process.env.TED_WEBHOOK_MAP = JSON.stringify({ github: { tenantId: TENANT, userId: USER } });
    const mapped = await ENGINE.receiveWebhook("github", raw, { "x-hub-signature-256": sig, "x-github-event": "push" }, {});
    assert.ok(mapped.ok, JSON.stringify(mapped));
    delete process.env.TED_WEBHOOK_MAP;
    if (prev == null) delete process.env.NODE_ENV; else process.env.NODE_ENV = prev;
  });

  await checkAsync("C2 persistRun stores slot_key and delete hits DB helpers", async () => {
    const src = fs.readFileSync(path.join(root, "packages/routines/store.js"), "utf8");
    assert.match(src, /slot_key/);
    assert.match(src, /on conflict \(tenant_id, routine_id, slot_key\) do nothing/);
    assert.match(src, /resolution=merge-duplicates/);
    assert.match(src, /deleteRoutineDb/);
    assert.match(src, /findDedup/);
    ENGINE.resetEngine();
    const created = ENGINE.createRoutine(ctx(), { cron: "0 8 * * *", timezone: "Europe/Sofia", prompt: "x" });
    await ENGINE.tick(ctx(), new Date("2026-12-21T06:00:00.000Z"));
    const runs = ENGINE.listRuns(ctx(), created.routine.id).runs;
    assert.ok(runs.length >= 1);
    ENGINE.deleteRoutine(ctx(), created.routine.id);
    assert.strictEqual(ENGINE.listRoutines(ctx()).routines.length, 0);
  });

  await checkAsync("M4 briefing marks deferred notifications sent", async () => {
    ENGINE.resetEngine();
    ENGINE.setQuietHours(ctx(), { timezone: "Europe/Sofia", quiet_hours: { start: "22:00", end: "08:00" }, cooldown_ms: 0 });
    await ENGINE.ingestEvent(ctx(), { source: "email", type: "mail", title: "night", id: "n1" }, { now: new Date("2026-12-21T21:00:00.000Z") });
    ENGINE.buildBriefing(ctx(), new Date("2026-12-22T06:00:00.000Z"));
    const notes = ENGINE.listNotifications(ctx()).notifications;
    assert.ok(notes.every((n) => n.sent_at), JSON.stringify(notes));
  });

  ENGINE.resetEngine();
  if (failed) {
    console.error("\n" + failed + " failed");
    process.exit(1);
  }
  console.log("\nStage 10 routine checks passed");
})();
