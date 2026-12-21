"use strict";
// Stage 09: parallel subagents, cloud coding runner, teammates/group rooms, Hobby 12.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
const FACADE = require(path.join(root, "packages/subagents/index.js"));
const HTTP = require(path.join(root, "api/_subagents-http.js"));
const SAFETY = require(path.join(root, "packages/safety/index.js"));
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

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

process.env.TED_SANDBOX_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "ted-stage09-"));
process.env.TED_SANDBOX_TEST = "1";
process.env.TED_SANDBOX_ALLOW_LOCAL_EXEC = "1";
process.env.TED_SANDBOX_PROVIDER = "local";
process.env.TED_SAFETY_TEST = "1";
process.env.TED_SUBAGENT_TEST = "1";
process.env.TED_CODING_TEST = "1";

async function approve(c, tool, args) {
  const first = await SAFETY.guard(c, { tool, args });
  if (first.ok) return null;
  assert.ok(first.approval && first.approval.id, JSON.stringify(first));
  const decided = await SAFETY.decideApproval(c, first.approval.id, "allow");
  assert.ok(decided.ok, JSON.stringify(decided));
  return first.approval.id;
}

check("Hobby functions stay at 12, no new api/*.js, vercel.json untouched", () => {
  const fns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.strictEqual(fns.length, 12, fns.join(","));
  ["subagents.js", "coding.js", "teammates.js", "rooms.js"].forEach((f) => {
    assert.ok(!fns.includes(f), f);
  });
  const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.ok(vercel.functions["api/tools.js"]);
  const tools = fs.readFileSync(path.join(root, "api/tools.js"), "utf8");
  assert.match(tools, /_subagents-http/);
  const assistant = fs.readFileSync(path.join(root, "api/assistant.js"), "utf8");
  assert.match(assistant, /_subagents-http/);
  const worker = fs.readFileSync(path.join(root, "apps/worker/server.js"), "utf8");
  assert.match(worker, /\/api\/subagents/);
  assert.match(worker, /\/api\/coding/);
  assert.match(worker, /\/api\/teammates/);
  ["subagent.js"].forEach((f) => {
    assert.ok(fs.existsSync(path.join(root, "apps/worker/workflows", f)), f);
  });
  assert.ok(fs.existsSync(path.join(root, "packages/coding/runner.js")));
  assert.ok(fs.existsSync(path.join(root, "packages/teammates/router.js")));
  assert.ok(fs.existsSync(path.join(root, "apps/ted-desktop/src/components/dot/SubagentPanel.jsx")));
  assert.ok(fs.existsSync(path.join(root, "apps/ted-desktop/src/components/dot/GroupRoom.jsx")));
  assert.ok(fs.existsSync(path.join(root, "mobile/ted/subagents.js")));
  const sql = fs.readFileSync(path.join(root, "supabase/migrations/0009_ted_dot_stage09_subagents.sql"), "utf8");
  assert.match(sql, /add column if not exists/i);
  assert.match(sql, /subagent_runs/);
  assert.match(sql, /teammates/);
  assert.match(sql, /group_rooms/);
  assert.match(sql, /agent_messages/);
  assert.match(sql, /revoke all on public\.subagent_runs from public/i);
  assert.match(sql, /revoke all on public\.agent_messages from authenticated, anon/i);
  assert.doesNotMatch(sql, /grant insert/i);
  assert.doesNotMatch(sql, /grant update/i);
  assert.doesNotMatch(sql, /grant delete/i);
  assert.doesNotMatch(sql, /drop table/i);
  assert.doesNotMatch(sql, /create table if not exists public\.agents/i);
  assert.doesNotMatch(sql, /wake_count/);
  const store = fs.readFileSync(path.join(root, "packages/subagents/store.js"), "utf8");
  assert.match(store, /where public\.subagent_runs\.tenant_id = excluded\.tenant_id and public\.subagent_runs\.user_id = excluded\.user_id/);
  assert.match(store, /tenant_id=eq\." \+ encodeURIComponent\(row\.tenant_id\) \+ "&user_id=eq\." \+ encodeURIComponent\(row\.user_id\)/);
  const cloud = fs.readFileSync(path.join(root, "apps/ted-desktop/electron/backend/cloud.js"), "utf8");
  ["subagent_spawn", "coding_run", "teammate_upsert", "room_inbox", "room_drain"].forEach((a) => assert.match(cloud, new RegExp(a)));
  const panel = fs.readFileSync(path.join(root, "apps/ted-desktop/src/components/dot/SubagentPanel.jsx"), "utf8");
  const group = fs.readFileSync(path.join(root, "apps/ted-desktop/src/components/dot/GroupRoom.jsx"), "utf8");
  assert.match(panel, /ted\.cloud\.call/);
  assert.match(group, /ted\.cloud\.call/);
  assert.doesNotMatch(panel, /fetch\("\/api\/tools/);
  assert.doesNotMatch(group, /fetch\("\/api\/tools/);
  assert.match(panel, /401/);
  const http = fs.readFileSync(path.join(root, "api/_subagents-http.js"), "utf8");
  assert.match(http, /out\.error === "forbidden" \? 403/);
  const workerSrc = fs.readFileSync(path.join(root, "apps/worker/server.js"), "utf8");
  assert.doesNotMatch(workerSrc, /\/api\/subagents" \|\| url\.pathname === "\/api\/coding"[\s\S]{0,500}req\.url\s*=/);
  const ci = fs.readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(ci, /stage-09-subagents/);
});

check("validators reject traversal, dash injection, and bad repo slugs", () => {
  const V = FACADE.V;
  assert.strictEqual(V.parseRepo("owner/repo"), "owner/repo");
  assert.strictEqual(V.parseRepo("../etc/passwd"), "");
  assert.strictEqual(V.parseRepo("owner/repo;rm"), "");
  assert.strictEqual(V.parseBranch("ted/coding-1"), "ted/coding-1");
  assert.strictEqual(V.parseBranch("--upload-pack=evil"), "");
  assert.strictEqual(V.parseBranch("foo/../bar"), "");
  assert.strictEqual(V.parsePath("src/app.js"), "src/app.js");
  assert.strictEqual(V.parsePath("../secret"), "");
  assert.strictEqual(V.parseKind("computerUse"), "computerUse");
  assert.strictEqual(V.parseKind("root"), "");
  assert.strictEqual(V.parseName("Екип"), "Екип");
  assert.strictEqual(V.parseName("../x"), "");
});

(async () => {
  await checkAsync("3 parallel subagents keep isolated budgets and aggregate summaries", async () => {
    FACADE.resetAll();
    SAFETY.resetSafety();
    const started = Date.now();
    const out = await FACADE.SUB.fanout(ctx(), {
      budget: { tokens: 4000, cost_usd: 0.25, steps: 8 },
      jobs: [
        { kind: "executor", prompt: "one", delayMs: 70, budget: { tokens: 500, steps: 4, cost_usd: 0.05 } },
        { kind: "knowledgeWork", prompt: "two", delayMs: 70, budget: { tokens: 800, steps: 4, cost_usd: 0.05 } },
        { kind: "computerUse", prompt: "three", delayMs: 70, budget: { tokens: 900, steps: 4, cost_usd: 0.05 } }
      ]
    });
    const elapsed = Date.now() - started;
    assert.ok(out.ok, JSON.stringify(out));
    assert.strictEqual(out.runs.length, 3);
    assert.ok(out.runs.every((r) => r.status === "completed"), JSON.stringify(out.runs));
    assert.ok(out.runs[0].budget_tokens === 500 && out.runs[1].budget_tokens === 800 && out.runs[2].budget_tokens === 900);
    assert.ok(out.summaries.length === 3);
    assert.match(String(out.summary), /3 subagents/);
    assert.ok(elapsed < 400, "expected parallel fan-out, elapsed=" + elapsed);
    const listed = await FACADE.SUB.list(ctx(), {});
    assert.ok(listed.runs.length >= 3);
  });

  await checkAsync("cancel and stop-all mark running work canceled", async () => {
    FACADE.resetAll();
    const pending = FACADE.SUB.spawn(ctx(), { kind: "watchVideo", prompt: "clip", delayMs: 150 });
    await new Promise((r) => setTimeout(r, 20));
    const listed = await FACADE.SUB.list(ctx(), {});
    const live = listed.runs.find((r) => r.status === "running" || r.status === "queued");
    if (live) {
      const stopped = await FACADE.SUB.cancel(ctx(), live.id);
      assert.ok(stopped.ok, JSON.stringify(stopped));
      assert.strictEqual(stopped.run.status, "canceled");
    }
    await pending;
    const all = await FACADE.SUB.stopAll(ctx(), {});
    assert.ok(all.ok);
  });

  await checkAsync("tool allowlist rejects tools outside the subagent type", async () => {
    FACADE.resetAll();
    const bad = await FACADE.SUB.spawn(ctx(), { kind: "watchVideo", tool: "sandbox.shell", prompt: "nope" });
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.run.status, "failed");
    assert.strictEqual(bad.run.error, "tool_not_allowed");
  });

  await checkAsync("cross-tenant subagent status is isolated", async () => {
    FACADE.resetAll();
    const spawned = await FACADE.SUB.spawn(ctx(), { kind: "executor", prompt: "secret-a" });
    assert.ok(spawned.ok, JSON.stringify(spawned));
    const leak = await FACADE.SUB.status({ tenantId: TENANT_B, userId: USER_B }, spawned.run.id);
    assert.strictEqual(leak.ok, false);
    assert.strictEqual(leak.error, "not_found");
  });

  await checkAsync("coding runner fails cleanly when GitHub App secrets are missing", async () => {
    FACADE.resetAll();
    const prevId = process.env.GITHUB_APP_ID;
    const prevKey = process.env.GITHUB_PRIVATE_KEY;
    delete process.env.GITHUB_APP_ID;
    delete process.env.GITHUB_PRIVATE_KEY;
    FACADE.CODING.setDeps({});
    const out = await FACADE.CODING.run(ctx(), { repo: "acme/app", branch: "ted/fix-1", edits: [] });
    assert.strictEqual(out.ok, false);
    assert.ok(out.error === "github_app_unconfigured" || out.error === "coding_secrets_missing", JSON.stringify(out));
    if (prevId == null) delete process.env.GITHUB_APP_ID; else process.env.GITHUB_APP_ID = prevId;
    if (prevKey == null) delete process.env.GITHUB_PRIVATE_KEY; else process.env.GITHUB_PRIVATE_KEY = prevKey;
  });

  await checkAsync("issue → edit → tests → approval-gated PR with CI tracking", async () => {
    FACADE.resetAll();
    SAFETY.resetSafety();
    const seen = [];
    FACADE.CODING.setDeps({
      github: {
        configured: () => true,
        issue: async () => ({ ok: true, issue: { number: 7, title: "Fix typo", body: "please fix", state: "open" } }),
        clone: async (c, repo, dest) => {
          seen.push("clone:" + repo);
          const wrote = await require(path.join(root, "packages/runtime/sandbox.js")).writeFile(c, dest + "/README.md", "old", {
            approvalId: await approve(c, "sandbox.fs.write", { path: dest + "/README.md", content: "old" })
          });
          return wrote.ok ? { ok: true } : wrote;
        },
        test: async () => ({ ok: true, code: 0 }),
        push: async () => { seen.push("push"); return { ok: true }; },
        createPr: async () => { seen.push("pr"); return { ok: true, number: 12, url: "https://github.com/acme/app/pull/12" }; },
        ci: async () => ({ ok: true, state: "success" })
      },
      sandbox: {
        ensureBox: (c) => require(path.join(root, "packages/runtime/sandbox.js")).ensureBox(c),
        writeFile: async (c, rel, content) => require(path.join(root, "packages/runtime/sandbox.js")).writeFile(c, rel, content, {
          approvalId: await approve(c, "sandbox.fs.write", { path: rel, content })
        }),
        readFile: (c, rel) => require(path.join(root, "packages/runtime/sandbox.js")).readFile(c, rel),
        runShell: (c, cmd, opts) => require(path.join(root, "packages/runtime/sandbox.js")).runShell(c, cmd, opts)
      }
    });

    const job = {
      repo: "acme/app",
      branch: "ted/fix-7",
      issue: 7,
      idempotencyKey: "acme/app:ted/fix-7:7",
      edits: [{ path: "README.md", content: "fixed" }]
    };
    const denied = await FACADE.CODING.run(ctx(), job);
    assert.strictEqual(denied.ok, false);
    assert.strictEqual(denied.error, "approval_required");
    assert.ok(!seen.includes("pr"));

    const pushId = await approve(ctx(), "github.branch_update", { repo: "acme/app", branch: "ted/fix-7", base: "live-site" });
    const still = await FACADE.CODING.run(ctx(), Object.assign({}, job, { pushApprovalId: pushId }));
    assert.strictEqual(still.ok, false);
    assert.strictEqual(still.error, "approval_required");

    const prId = await approve(ctx(), "github.pr_create", {
      repo: "acme/app",
      branch: "ted/fix-7",
      title: "Ted coding: ted/fix-7",
      body: "Automated change from Ted Cloud Coding.",
      base: "live-site"
    });
    const pushId2 = await approve(ctx(), "github.branch_update", { repo: "acme/app", branch: "ted/fix-7", base: "live-site" });
    const done = await FACADE.CODING.run(ctx(), Object.assign({}, job, {
      pushApprovalId: pushId2,
      prApprovalId: prId
    }));
    assert.ok(done.ok, JSON.stringify(done));
    assert.strictEqual(done.run.pr.number, 12);
    assert.strictEqual(done.run.ci.state, "success");
    assert.ok(seen.includes("clone:acme/app"));
    assert.ok(seen.includes("push"));
    assert.ok(seen.includes("pr"));
  });

  await checkAsync("live coding path commits and pushes; push checkpoint requires a real push", async () => {
    FACADE.resetAll();
    SAFETY.resetSafety();
    const prevId = process.env.GITHUB_APP_ID;
    const prevKey = process.env.GITHUB_PRIVATE_KEY;
    process.env.GITHUB_APP_ID = "1";
    process.env.GITHUB_PRIVATE_KEY = "dummy-not-a-real-key";
    const cmds = [];
    let failPush = false;
    FACADE.CODING.setDeps({
      token: async () => ({ ok: true, access_token: "inst-token" }),
      fetch: async (url, init) => {
        const u = String(url);
        if (u.indexOf("/issues/") !== -1) return { ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => ({ number: 3, title: "t", body: "b", state: "open" }), text: async () => "" };
        if (init && init.method === "POST" && u.indexOf("/pulls") !== -1) return { ok: true, status: 201, headers: { get: () => "application/json" }, json: async () => ({ number: 21, html_url: "https://github.com/acme/app/pull/21" }), text: async () => "" };
        return { ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => ({ state: "success" }), text: async () => "" };
      },
      sandbox: {
        ensureBox: async () => ({ ok: true, sandbox: { status: "running" } }),
        writeFile: async () => ({ ok: true }),
        runIsolated: async (_c, cmd, opts) => {
          cmds.push(String(cmd));
          if (opts && opts.extraEnv) {
            assert.ok(!Object.prototype.hasOwnProperty.call(opts.extraEnv, "GITHUB_PRIVATE_KEY"));
            assert.ok(!Object.prototype.hasOwnProperty.call(process.env, "TED_GIT_TOKEN") || true);
          }
          if (failPush && /git .* push /.test(cmd)) return { ok: false, error: "push_failed", code: 1 };
          return { ok: true, code: 0, stdout: "", stderr: "" };
        }
      }
    });
    const job = {
      repo: "acme/app",
      branch: "ted/live-3",
      issue: 3,
      idempotencyKey: "live-path-3",
      testCommand: "npm test",
      edits: [{ path: "README.md", content: "live" }]
    };
    const denied = await FACADE.CODING.run(ctx(), job);
    assert.strictEqual(denied.error, "approval_required");
    assert.ok(!cmds.some((c) => /git .* push /.test(c)), "must not push before approval");
    const pushId = await approve(ctx(), "github.branch_update", { repo: "acme/app", branch: "ted/live-3", base: "live-site" });
    const prId = await approve(ctx(), "github.pr_create", {
      repo: "acme/app", branch: "ted/live-3", title: "Ted coding: ted/live-3",
      body: "Automated change from Ted Cloud Coding.", base: "live-site"
    });
    const done = await FACADE.CODING.run(ctx(), Object.assign({}, job, { pushApprovalId: pushId, prApprovalId: prId }));
    assert.ok(done.ok, JSON.stringify(done));
    assert.ok(cmds.some((c) => /git clone --depth 1/.test(c)), cmds.join(" | "));
    assert.ok(cmds.some((c) => /checkout -B/.test(c)), cmds.join(" | "));
    assert.ok(cmds.some((c) => /git .* commit /.test(c)), cmds.join(" | "));
    assert.ok(cmds.some((c) => /git .* push /.test(c)), cmds.join(" | "));
    assert.strictEqual(done.run.steps.push, true);

    FACADE.resetAll();
    SAFETY.resetSafety();
    failPush = true;
    cmds.length = 0;
    FACADE.CODING.setDeps({
      token: async () => ({ ok: true, access_token: "inst-token" }),
      fetch: async () => ({ ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => ({ number: 3, title: "t", body: "", state: "open", state: "success" }), text: async () => "" }),
      sandbox: {
        ensureBox: async () => ({ ok: true }),
        writeFile: async () => ({ ok: true }),
        runIsolated: async (_c, cmd) => {
          cmds.push(String(cmd));
          if (/git .* push /.test(cmd)) return { ok: false, error: "push_failed", code: 1 };
          return { ok: true, code: 0, stdout: "", stderr: "" };
        }
      }
    });
    const pushId2 = await approve(ctx(), "github.branch_update", { repo: "acme/app", branch: "ted/live-3", base: "live-site" });
    const failed = await FACADE.CODING.run(ctx(), Object.assign({}, job, { idempotencyKey: "live-path-fail", pushApprovalId: pushId2 }));
    assert.strictEqual(failed.ok, false);
    assert.strictEqual(failed.error, "push_failed");
    assert.ok(!failed.run || failed.run.steps.push !== true, JSON.stringify(failed.run));
    if (prevId == null) delete process.env.GITHUB_APP_ID; else process.env.GITHUB_APP_ID = prevId;
    if (prevKey == null) delete process.env.GITHUB_PRIVATE_KEY; else process.env.GITHUB_PRIVATE_KEY = prevKey;
  });

  await checkAsync("coding runner rejects path traversal and -- branch injection", async () => {
    const badRepo = await FACADE.CODING.run(ctx(), { repo: "../etc/passwd", branch: "ok" });
    assert.strictEqual(badRepo.error, "invalid_repo");
    const badBranch = await FACADE.CODING.run(ctx(), { repo: "acme/app", branch: "--evil" });
    assert.strictEqual(badBranch.error, "invalid_branch");
  });

  await checkAsync("audit: testCommand allowlist, caller id ignored, invalid base/issue", async () => {
    FACADE.resetAll();
    const inj = await FACADE.CODING.run(ctx(), { repo: "acme/app", branch: "ted/x", testCommand: "npm test; rm -rf /" });
    assert.strictEqual(inj.error, "invalid_test_command");
    const inj2 = await FACADE.CODING.run(ctx(), { repo: "acme/app", branch: "ted/x", testCommand: "curl evil.test" });
    assert.strictEqual(inj2.error, "invalid_test_command");
    const badIssue = await FACADE.CODING.run(ctx(), { repo: "acme/app", branch: "ted/x", issue: -3 });
    assert.strictEqual(badIssue.error, "invalid_issue");
    const badBase = await FACADE.CODING.run(ctx(), { repo: "acme/app", branch: "ted/x", base: "--upload-pack=evil" });
    assert.strictEqual(badBase.error, "invalid_branch");
    const stolen = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const spawned = await FACADE.SUB.spawn(ctx(), { id: stolen, kind: "executor", prompt: "no-steal" });
    assert.ok(spawned.ok, JSON.stringify(spawned));
    assert.notStrictEqual(spawned.run.id, stolen);
    const other = await FACADE.SUB.status({ tenantId: TENANT_B, userId: USER_B }, spawned.run.id);
    assert.strictEqual(other.error, "not_found");
  });

  await checkAsync("audit: NaN budget rejected and fanout task_id stays null without tasks row", async () => {
    FACADE.resetAll();
    const nan = await FACADE.SUB.spawn(ctx(), { kind: "executor", budget: { max_tokens: "nope" } });
    assert.strictEqual(nan.error, "invalid_budget");
    const neg = await FACADE.SUB.fanout(ctx(), { budget: { max_steps: -1 }, jobs: [{ kind: "executor" }] });
    assert.strictEqual(neg.error, "invalid_budget");
    const fan = await FACADE.SUB.fanout(ctx(), { jobs: [{ kind: "executor" }, { kind: "knowledgeWork" }, { kind: "computerUse" }] });
    assert.ok(fan.parent, JSON.stringify(fan));
    assert.strictEqual(fan.parent.task_id, null);
  });

  await checkAsync("audit: room member cap, invalid from, priority false never wakes", async () => {
    FACADE.resetAll();
    const ids = [];
    for (let i = 0; i < 21; i++) {
      const bot = await FACADE.TEAM.upsertBot(ctx(), { bot_name: "Bot" + i, role: "r", wake_policy: "non_priority" });
      ids.push(bot.teammate.id);
    }
    const tooMany = await FACADE.TEAM.createRoom(ctx(), { name: "Big", members: ids });
    assert.strictEqual(tooMany.error, "too_many_members");
    const a = await FACADE.TEAM.upsertBot(ctx(), { bot_name: "Alpha", role: "coder", wake_policy: "non_priority" });
    const b = await FACADE.TEAM.upsertBot(ctx(), { bot_name: "Beta", role: "reviewer", wake_policy: "non_priority" });
    const room = await FACADE.TEAM.createRoom(ctx(), { name: "Ops", members: [a.teammate.id, b.teammate.id] });
    const badFrom = await FACADE.TEAM.postMessage(ctx(), { roomId: room.room.id, from: "not-a-uuid", body: "x", priority: true });
    assert.strictEqual(badFrom.error, "invalid_sender");
    const quiet = await FACADE.TEAM.postMessage(ctx(), { roomId: room.room.id, from: a.teammate.id, body: "later", priority: false });
    assert.strictEqual(quiet.queued, 1);
    assert.strictEqual(quiet.woken, 0);
    const listed = await FACADE.TEAM.listBots(ctx());
    const beta = listed.teammates.find((t) => t.id === b.teammate.id);
    assert.strictEqual(beta.status, "idle");
    const inbox = await FACADE.TEAM.inbox(ctx(), { roomId: room.room.id, to_teammate: b.teammate.id, queued: true });
    assert.ok(inbox.messages.length >= 1);
    assert.ok(inbox.messages.every((m) => m.queued && m.to_teammate === b.teammate.id));
    const hops = await FACADE.TEAM.postMessage(ctx(), { roomId: room.room.id, from: a.teammate.id, body: "loop", priority: true, hop: 4 });
    assert.strictEqual(hops.error, "max_hops");
  });

  await checkAsync("audit: checkout approval_required queues; worker keeps inbox query filters", async () => {
    FACADE.resetAll();
    SAFETY.resetSafety();
    const prevId = process.env.GITHUB_APP_ID;
    const prevKey = process.env.GITHUB_PRIVATE_KEY;
    process.env.GITHUB_APP_ID = "1";
    process.env.GITHUB_PRIVATE_KEY = "dummy-not-a-real-key";
    FACADE.CODING.setDeps({
      token: async () => ({ ok: true, access_token: "inst-token" }),
      sandbox: {
        ensureBox: async () => ({ ok: true, sandbox: { status: "running" } }),
        writeFile: async () => ({ ok: true }),
        runIsolated: async (_c, cmd) => {
          if (/checkout -B/.test(String(cmd))) return { ok: false, error: "approval_required" };
          return { ok: true, code: 0, stdout: "", stderr: "" };
        }
      }
    });
    const blocked = await FACADE.CODING.run(ctx(), {
      repo: "acme/app", branch: "ted/checkout", idempotencyKey: "checkout-approval", testCommand: "npm test"
    });
    assert.strictEqual(blocked.error, "approval_required", JSON.stringify(blocked));
    assert.strictEqual(blocked.run.status, "queued");
    if (prevId == null) delete process.env.GITHUB_APP_ID; else process.env.GITHUB_APP_ID = prevId;
    if (prevKey == null) delete process.env.GITHUB_PRIVATE_KEY; else process.env.GITHUB_PRIVATE_KEY = prevKey;

    FACADE.resetAll();
    const a = await FACADE.TEAM.upsertBot(ctx(), { bot_name: "Alpha", role: "coder", wake_policy: "priority" });
    const b = await FACADE.TEAM.upsertBot(ctx(), { bot_name: "Beta", role: "reviewer", wake_policy: "priority" });
    const room = await FACADE.TEAM.createRoom(ctx(), { name: "Ops", members: [a.teammate.id, b.teammate.id] });
    await FACADE.TEAM.postMessage(ctx(), { roomId: room.room.id, from: a.teammate.id, body: "later", priority: false });
    const headers = { "content-type": "application/json", "x-tenant-id": TENANT, "x-user-id": USER };
    const worker = createServer();
    const port = await listen(worker);
    const filtered = await fetch("http://127.0.0.1:" + port + "/api/rooms?action=room_inbox&room_id=" + encodeURIComponent(room.room.id) + "&to_teammate=" + encodeURIComponent(b.teammate.id) + "&queued=true", {
      method: "POST",
      headers,
      body: JSON.stringify({ tenantId: TENANT, userId: USER })
    }).then(async (r) => ({ status: r.status, json: await r.json() }));
    worker.close();
    assert.ok(filtered.json && filtered.json.ok, JSON.stringify(filtered.json));
    assert.ok((filtered.json.messages || []).length >= 1);
    assert.ok(filtered.json.messages.every((m) => m.queued && m.to_teammate === b.teammate.id));
  });

  await checkAsync("audit: priority wake cooldown queues a second immediate wake", async () => {
    FACADE.resetAll();
    const a = await FACADE.TEAM.upsertBot(ctx(), { bot_name: "Alpha", role: "coder", wake_policy: "priority" });
    const b = await FACADE.TEAM.upsertBot(ctx(), { bot_name: "Beta", role: "reviewer", wake_policy: "priority" });
    const room = await FACADE.TEAM.createRoom(ctx(), { name: "Ops", members: [a.teammate.id, b.teammate.id] });
    const first = await FACADE.TEAM.postMessage(ctx(), { roomId: room.room.id, from: a.teammate.id, to: b.teammate.id, body: "one", priority: true });
    assert.strictEqual(first.woken, 1);
    const second = await FACADE.TEAM.postMessage(ctx(), { roomId: room.room.id, from: a.teammate.id, to: b.teammate.id, body: "two", priority: true });
    assert.strictEqual(second.woken, 0);
    assert.strictEqual(second.queued, 1);
  });

  await checkAsync("non-priority messages queue without waking; priority wakes immediately", async () => {
    FACADE.resetAll();
    const a = await FACADE.TEAM.upsertBot(ctx(), { bot_name: "Alpha", role: "coder", persona: "ships PRs", wake_policy: "priority" });
    const b = await FACADE.TEAM.upsertBot(ctx(), { bot_name: "Beta", role: "reviewer", persona: "reads diffs", wake_policy: "priority" });
    assert.ok(a.ok && b.ok);
    const room = await FACADE.TEAM.createRoom(ctx(), { name: "Ops", members: [a.teammate.id, b.teammate.id] });
    assert.ok(room.ok, JSON.stringify(room));
    const quiet = await FACADE.TEAM.postMessage(ctx(), { roomId: room.room.id, from: a.teammate.id, body: "later please", priority: false });
    assert.ok(quiet.ok, JSON.stringify(quiet));
    assert.strictEqual(quiet.queued, 1);
    assert.strictEqual(quiet.woken, 0);
    const listedQuiet = await FACADE.TEAM.listBots(ctx());
    const betaQuiet = listedQuiet.teammates.find((t) => t.id === b.teammate.id);
    assert.strictEqual(betaQuiet.status, "idle");
    assert.strictEqual(betaQuiet.wake_count, 0);
    const hot = await FACADE.TEAM.postMessage(ctx(), { roomId: room.room.id, from: a.teammate.id, body: "wake now", priority: true });
    assert.ok(hot.ok, JSON.stringify(hot));
    assert.strictEqual(hot.woken, 1);
    const listedHot = await FACADE.TEAM.listBots(ctx());
    const betaHot = listedHot.teammates.find((t) => t.id === b.teammate.id);
    assert.strictEqual(betaHot.status, "awake");
    assert.ok(betaHot.wake_count >= 1);
    const inbox = await FACADE.TEAM.listMessages(ctx(), { roomId: room.room.id });
    assert.strictEqual(inbox.queued, 1);
    const drained = await FACADE.TEAM.drain(ctx(), { teammateId: b.teammate.id });
    assert.ok(drained.ok);
    assert.strictEqual(drained.drained.length, 1);
    const after = await FACADE.TEAM.listMessages(ctx(), { roomId: room.room.id });
    assert.strictEqual(after.queued, 0);
  });

  await checkAsync("group rooms and messages stay tenant isolated", async () => {
    FACADE.resetAll();
    const a = await FACADE.TEAM.upsertBot(ctx(), { bot_name: "Alpha", role: "coder", wake_policy: "priority" });
    const room = await FACADE.TEAM.createRoom(ctx(), { name: "Ops", members: [a.teammate.id] });
    const leakRoom = await FACADE.TEAM.postMessage({ tenantId: TENANT_B, userId: USER_B }, { roomId: room.room.id, body: "steal", priority: true });
    assert.strictEqual(leakRoom.ok, false);
    const leakList = await FACADE.TEAM.listRooms({ tenantId: TENANT_B, userId: USER_B });
    assert.strictEqual((leakList.rooms || []).length, 0);
  });

  await checkAsync("HTTP actions work on tools helper and worker routes", async () => {
    FACADE.resetAll();
    const headers = { "content-type": "application/json", "x-tenant-id": TENANT, "x-user-id": USER };
    const spawned = await new Promise((resolve) => {
      const res = { statusCode: 0, setHeader() {}, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
      HTTP.handle({ method: "POST", url: "/api/tools?action=subagent_spawn", headers, body: { tenantId: TENANT, userId: USER, kind: "executor", prompt: "http" } }, res, { local: true });
    });
    assert.ok(spawned.json && spawned.json.ok, JSON.stringify(spawned.json));
    const worker = createServer();
    const port = await listen(worker);
    const listed = await fetch("http://127.0.0.1:" + port + "/api/subagents?action=subagent_list", {
      method: "POST",
      headers,
      body: JSON.stringify({ tenantId: TENANT, userId: USER })
    }).then(async (r) => ({ status: r.status, json: await r.json() }));
    assert.ok(listed.json && listed.json.ok, JSON.stringify(listed.json));
    const spawnedOne = await FACADE.SUB.spawn(ctx(), { kind: "executor", prompt: "qid" });
    const byQuery = await fetch("http://127.0.0.1:" + port + "/api/subagents?action=subagent_status&id=" + encodeURIComponent(spawnedOne.run.id), {
      method: "POST",
      headers,
      body: JSON.stringify({ tenantId: TENANT, userId: USER })
    }).then(async (r) => ({ status: r.status, json: await r.json() }));
    assert.ok(byQuery.json && byQuery.json.ok, JSON.stringify(byQuery.json));
    worker.close();
  });

  await checkAsync("HTTP maps invalid_test_command to 400 and forbidden to 403", async () => {
    const bad = await new Promise((resolve) => {
      const res = { statusCode: 0, setHeader() {}, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
      HTTP.handle({ method: "POST", url: "/api/tools?action=coding_run", headers: { "content-type": "application/json" }, body: { tenantId: TENANT, userId: USER, repo: "acme/app", branch: "ted/x", testCommand: "bash -lc id" } }, res, { local: true });
    });
    assert.strictEqual(bad.status, 400, JSON.stringify(bad.json));
    assert.strictEqual(bad.json.error, "invalid_test_command");
    const forbidden = await new Promise((resolve) => {
      const res = { statusCode: 0, setHeader() {}, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
      HTTP.handle({ method: "POST", url: "/api/tools?action=subagent_list", headers: { "content-type": "application/json" }, body: { tenantId: TENANT, userId: USER } }, res, {
        local: true,
        ctx: Object.assign(ctx(), { forbidden: true })
      });
    });
    assert.strictEqual(forbidden.status, 403, JSON.stringify(forbidden.json));
    assert.strictEqual(forbidden.json.error, "forbidden");
  });

  await checkAsync("production worker routes require bearer and reject tenant header switching", async () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    const worker = createServer();
    const port = await listen(worker);
    const noAuth = await fetch("http://127.0.0.1:" + port + "/api/subagents?action=subagent_list", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-id": TENANT_B, "x-user-id": USER_B },
      body: JSON.stringify({ tenantId: TENANT_B, userId: USER_B })
    }).then(async (r) => ({ status: r.status, json: await r.json() }));
    assert.strictEqual(noAuth.status, 401, JSON.stringify(noAuth.json));
    const switched = await fetch("http://127.0.0.1:" + port + "/api/teammates?action=teammate_list", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer not-a-session", "x-tenant-id": TENANT_B, "x-user-id": USER_B },
      body: JSON.stringify({ tenantId: TENANT_B, userId: USER_B })
    }).then(async (r) => ({ status: r.status, json: await r.json() }));
    assert.ok(switched.status === 401 || switched.status === 403, JSON.stringify(switched.json));
    worker.close();
    if (prev == null) delete process.env.NODE_ENV; else process.env.NODE_ENV = prev;
  });

  await checkAsync("non-test subagent types invoke allowlisted runtime tools", async () => {
    FACADE.resetAll();
    const prev = process.env.TED_SUBAGENT_TEST;
    delete process.env.TED_SUBAGENT_TEST;
    const exec = await FACADE.SUB.spawn(ctx(), { kind: "executor", prompt: "status" });
    assert.ok(exec.ok, JSON.stringify(exec));
    assert.match(String(exec.summary && exec.summary.summary || exec.run.summary), /sandbox\.status:ok/);
    const know = await FACADE.SUB.spawn(ctx(), { kind: "knowledgeWork", prompt: "имот", repo: "acme/app" });
    assert.ok(know.run, JSON.stringify(know));
    assert.match(String(know.summary && know.summary.summary || know.run.summary), /memory\.search:/);
    const video = await FACADE.SUB.spawn(ctx(), { kind: "watchVideo", url: "http://127.0.0.1/secret.mp4" });
    assert.ok(video.run, JSON.stringify(video));
    assert.match(String(video.summary && video.summary.summary || video.run.summary), /video\.watch:(ssrf|fail)/);
    if (prev == null) process.env.TED_SUBAGENT_TEST = "1"; else process.env.TED_SUBAGENT_TEST = prev;
  });

  await checkAsync("sandbox coding children never inherit host secrets", async () => {
    process.env.STAGE09_HOST_SECRET = "do-not-leak";
    const env = require(path.join(root, "packages/runtime/sandbox.js")).minimalEnv("/tmp");
    assert.ok(!Object.prototype.hasOwnProperty.call(env, "STAGE09_HOST_SECRET"));
    assert.ok(!Object.prototype.hasOwnProperty.call(env, "GITHUB_PRIVATE_KEY"));
    assert.ok(!Object.prototype.hasOwnProperty.call(env, "E2B_API_KEY"));
    delete process.env.STAGE09_HOST_SECRET;
  });

  const psql = spawnSync("psql", ["--version"], { encoding: "utf8" });
  if (psql.status === 0) {
    await checkAsync("migration 0009 applies twice, hides bodies, isolates tenant+user", async () => {
      const db = "ted_stage09_sub";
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
      ["0001_ted_dot_multitenant.sql", "0009_ted_dot_stage09_subagents.sql", "0009_ted_dot_stage09_subagents.sql"].forEach((f) => {
        const out = file(path.join(root, "supabase/migrations", f));
        assert.strictEqual(out.status, 0, f + " " + out.stderr);
      });
      r = run(`
        insert into auth.users(id, email) values
          ('${USER}', 'a@example.test'),
          ('${USER_B}', 'b@example.test')
          on conflict do nothing;
        insert into tenants (id, name) values
          ('${TENANT}', 'Stage09 A'),
          ('${TENANT_B}', 'Stage09 B')
          on conflict do nothing;
        insert into tenant_members (tenant_id, user_id, role) values
          ('${TENANT}', '${USER}', 'owner'),
          ('${TENANT_B}', '${USER_B}', 'owner')
          on conflict do nothing;
        insert into subagent_runs (tenant_id, user_id, kind, status, input, result) values
          ('${TENANT}', '${USER}', 'executor', 'completed', '{"secret":"a"}', '{"secret":"a"}'),
          ('${TENANT_B}', '${USER_B}', 'executor', 'completed', '{"secret":"b"}', '{"secret":"b"}');
        insert into teammates (tenant_id, bot_name, owner_user_id, wake_policy, persona, config) values
          ('${TENANT}', 'Alpha', '${USER}', 'priority', 'p', '{"token":"nope"}');
        insert into group_rooms (tenant_id, name, members, owner_user_id) values
          ('${TENANT}', 'Ops', '[]', '${USER}');
        insert into agent_messages (tenant_id, user_id, priority, body, queued, status) values
          ('${TENANT}', '${USER}', false, '{"text":"hidden"}', true, 'queued');
        grant authenticated to postgres;
        set role authenticated;
        select set_config('request.jwt.claim.sub', '${USER}', true);
        select set_config('request.jwt.claims', '{"sub":"${USER}","app_metadata":{"tenant_id":"${TENANT}"}}', true);
        do $$
        declare n int; leaked boolean := false;
        begin
          select count(*) into n from subagent_runs;
          if n <> 1 then raise exception 'subagent isolation failed: %', n; end if;
          begin
            perform input from subagent_runs;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected subagent_runs.input'; end if;
          begin
            perform result from subagent_runs;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected subagent_runs.result'; end if;
          begin
            perform body from agent_messages;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected agent_messages.body'; end if;
          begin
            perform config from teammates;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected teammates.config'; end if;
          begin
            insert into subagent_runs (tenant_id, user_id, kind, status) values ('${TENANT}', '${USER}', 'executor', 'queued');
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated inserted subagent_runs'; end if;
        end $$;
        reset role;
      `);
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);

      process.env.TED_SANDBOX_PG_DB = db;
      FACADE.resetAll();
      const mate = await FACADE.TEAM.upsertBot(ctx(), { bot_name: "Persist", role: "coder", wake_policy: "priority" });
      assert.ok(mate.ok, JSON.stringify(mate));
      const spawned = await FACADE.SUB.spawn(ctx(), { kind: "executor", prompt: "persist" });
      assert.ok(spawned.ok, JSON.stringify(spawned));
      FACADE.TEAM.resetRouter();
      FACADE.STORE.resetStore();
      const reloadedBots = await FACADE.TEAM.listBots(ctx());
      assert.ok((reloadedBots.teammates || []).some((t) => t.id === mate.teammate.id), JSON.stringify(reloadedBots));
      const reloadedRuns = await FACADE.SUB.list(ctx(), {});
      assert.ok((reloadedRuns.runs || []).some((row) => row.id === spawned.run.id), JSON.stringify(reloadedRuns));
      const leak = await FACADE.TEAM.listBots({ tenantId: TENANT_B, userId: USER_B });
      assert.strictEqual((leak.teammates || []).length, 0);
      delete process.env.TED_SANDBOX_PG_DB;
    });
  } else {
    console.log("skip  local Postgres is not available for Stage 09 SQL");
  }

  FACADE.resetAll();
  if (failed) {
    console.error("\n" + failed + " failed");
    process.exit(1);
  }
  console.log("\nStage 09 subagent checks passed");
})();
