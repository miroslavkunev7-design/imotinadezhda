// Cloud Coding runner: sandbox clone → branch → edits → tests → approval-gated push/PR → CI poll.
// Never forwards host process.env into git/test children. Reuses Stage 07 GitHub App + Stage 08 sandbox.
"use strict";

const crypto = require("crypto");
const SAFETY = require("../safety/index.js");
const SANDBOX = require("../runtime/sandbox.js");
const TOKENS = require("../connectors/tokens.js");
const GITHUB = require("../connectors/github.js");
const STORE = require("../subagents/store.js");
const V = require("../subagents/validate.js");
const P = require("../runtime/persist.js");

const runs = new Map();

const deps = {
  fetch: (u, i) => globalThis.fetch(u, i),
  github: null,
  sandbox: null
};

function setDeps(next) {
  if (!next) return;
  if (next.fetch) deps.fetch = next.fetch;
  if (next.github) deps.github = next.github;
  if (next.sandbox) deps.sandbox = next.sandbox;
}

function resetRunner() {
  runs.clear();
  deps.github = null;
  deps.sandbox = null;
}

function uuid() {
  return crypto.randomUUID ? crypto.randomUUID() : ("c" + Date.now().toString(16));
}

function githubConfigured() {
  if (deps.github && deps.github.configured) return !!deps.github.configured();
  return !!(process.env.GITHUB_APP_ID && process.env.GITHUB_PRIVATE_KEY);
}

function e2bConfigured() {
  return !!process.env.E2B_API_KEY;
}

function testMode() {
  return process.env.TED_CODING_TEST === "1" || process.env.TED_SUBAGENT_TEST === "1";
}

function missingSecrets() {
  const missing = [];
  if (!githubConfigured()) {
    if (!process.env.GITHUB_APP_ID) missing.push("GITHUB_APP_ID");
    if (!process.env.GITHUB_PRIVATE_KEY) missing.push("GITHUB_PRIVATE_KEY");
  }
  if (!e2bConfigured() && !testMode() && P.isProd()) missing.push("E2B_API_KEY");
  return missing;
}

async function audit(ctx, action, target, payload) {
  await SAFETY.audit(ctx, { action, target, decision: "log", payload: SAFETY.redact(payload || {}) });
}

async function tenantGithubToken(ctx) {
  if (deps.github && deps.github.token) return deps.github.token(ctx);
  if (!githubConfigured()) return { ok: false, error: "github_app_unconfigured" };
  const tok = await TOKENS.ensureAccess(ctx, "github");
  if (!tok.ok) return tok;
  return tok;
}

async function sandboxWrite(ctx, rel, content, approvalId) {
  if (deps.sandbox && deps.sandbox.writeFile) return deps.sandbox.writeFile(ctx, rel, content, { approvalId });
  return SANDBOX.writeFile(ctx, rel, content, { approvalId });
}

async function sandboxRead(ctx, rel) {
  if (deps.sandbox && deps.sandbox.readFile) return deps.sandbox.readFile(ctx, rel);
  return SANDBOX.readFile(ctx, rel);
}

async function sandboxShell(ctx, command, approvalId) {
  if (deps.sandbox && deps.sandbox.runShell) return deps.sandbox.runShell(ctx, command, { approvalId });
  return SANDBOX.runShell(ctx, command, { approvalId });
}

async function approveWrite(ctx, tool, args, approvalId) {
  return SAFETY.guard(ctx, { tool, args, approvalId });
}

async function githubApi(ctx, path, init) {
  if (deps.github && deps.github.api) return deps.github.api(ctx, path, init);
  const tok = await tenantGithubToken(ctx);
  if (!tok.ok) return tok;
  const r = await deps.fetch("https://api.github.com" + path, Object.assign({
    signal: AbortSignal.timeout(12000)
  }, init || {}, {
    headers: Object.assign({
      Authorization: "Bearer " + tok.access_token,
      Accept: "application/vnd.github+json",
      "User-Agent": "Ted-Dot",
      "X-GitHub-Api-Version": "2022-11-28"
    }, (init && init.headers) || {})
  }));
  const json = await r.json().catch(() => null);
  if (!r.ok) return { ok: false, error: "upstream_" + r.status, status: r.status };
  return { ok: true, json };
}

async function loadIssue(ctx, repo, number) {
  if (deps.github && deps.github.issue) return deps.github.issue(ctx, repo, number);
  const got = await githubApi(ctx, "/repos/" + repo.split("/").map(encodeURIComponent).join("/") + "/issues/" + number);
  if (!got.ok) return got;
  const issue = got.json || {};
  return {
    ok: true,
    issue: {
      number: issue.number,
      title: issue.title,
      body: SAFETY.fence("github:issue", String(issue.body || "")),
      state: issue.state
    }
  };
}

function publicRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    repo: row.repo,
    branch: row.branch,
    issue: row.issue || null,
    pr: row.pr || null,
    ci: row.ci || null,
    tests: row.tests || null,
    error: row.error || null,
    steps: row.checkpoint || {},
    summary: row.summary || null
  };
}

async function persistCoding(ctx, row) {
  const stored = {
    id: row.id,
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    task_id: row.task_id || null,
    kind: "coding",
    status: row.status,
    input: { repo: row.repo, branch: row.branch, issue: row.issue || null },
    result: { pr: row.pr || null, ci: row.ci || null, tests: row.tests || null, summary: row.summary || null, checkpoint: row.checkpoint || {} },
    tokens: row.tokens || 0,
    error: row.error || null,
    started_at: row.started_at,
    finished_at: row.finished_at
  };
  await STORE.save(ctx, stored);
}

async function run(ctx, input) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input || {};
  const missing = missingSecrets();
  if (missing.length && !(deps.github && testMode())) {
    return { ok: false, error: missing.indexOf("E2B_API_KEY") !== -1 && missing.length === 1 ? "e2b_unconfigured" : "coding_secrets_missing", missing };
  }
  if (!githubConfigured() && !(deps.github && testMode())) {
    return { ok: false, error: "github_app_unconfigured", missing: ["GITHUB_APP_ID", "GITHUB_PRIVATE_KEY"].filter((k) => !process.env[k]) };
  }
  if (!e2bConfigured() && P.isProd() && !testMode()) {
    return { ok: false, error: "e2b_unconfigured", missing: ["E2B_API_KEY"] };
  }

  const repo = V.parseRepo(src.repo || GITHUB.parseRepo(src.repo));
  if (!repo) return { ok: false, error: "invalid_repo" };
  const branch = V.parseBranch(src.branch || ("ted/coding-" + String(src.issue || "job").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40)));
  if (!branch) return { ok: false, error: "invalid_branch" };

  const idem = String(src.idempotencyKey || src.idempotency_key || (repo + ":" + branch + ":" + String(src.issue || "")));
  const existingDone = [...runs.values()].find((r) => r.tenant_id === ctx.tenantId && r.user_id === ctx.userId && r.idem === idem && r.status === "completed");
  if (existingDone) return { ok: true, replayed: true, run: publicRun(existingDone) };
  const resume = [...runs.values()].find((r) => r.tenant_id === ctx.tenantId && r.user_id === ctx.userId && r.idem === idem && (r.status === "queued" || r.status === "running" || r.status === "failed"));

  const id = (resume && resume.id) || V.parseUuid(src.id) || uuid();
  const row = resume || {
    id,
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    repo,
    branch,
    issue: src.issue ? Number(src.issue) : null,
    idem,
    status: "running",
    checkpoint: {},
    started_at: new Date().toISOString()
  };
  row.status = "running";
  row.error = null;
  runs.set(id, row);
  await persistCoding(ctx, row);
  await audit(ctx, "coding_start", id, { repo, branch, issue: row.issue });

  const ready = deps.sandbox && deps.sandbox.ensureBox ? await deps.sandbox.ensureBox(ctx) : await SANDBOX.ensureBox(ctx);
  if (!ready.ok) {
    row.status = "failed";
    row.error = ready.error || "sandbox_unavailable";
    await persistCoding(ctx, row);
    return { ok: false, error: row.error, run: publicRun(row) };
  }

  if (row.issue) {
    const issue = await loadIssue(ctx, repo, row.issue);
    if (!issue.ok) {
      row.status = "failed";
      row.error = issue.error || "issue_unreadable";
      await persistCoding(ctx, row);
      return { ok: false, error: row.error, run: publicRun(row) };
    }
    row.checkpoint.issue = { number: issue.issue.number, title: issue.issue.title };
  }

  const dest = "repos/" + repo.replace("/", "__");
  if (!row.checkpoint.clone) {
    if (deps.github && deps.github.clone) {
      const cloned = await deps.github.clone(ctx, repo, dest);
      if (!cloned.ok) {
        row.status = "failed";
        row.error = cloned.error || "clone_failed";
        await persistCoding(ctx, row);
        return { ok: false, error: row.error, run: publicRun(row) };
      }
    } else {
      const approvalId = src.cloneApprovalId || src.approvalId;
      const cloned = await sandboxShell(ctx, "git clone --depth 1 -- " + JSON.stringify("https://github.com/" + repo + ".git") + " " + JSON.stringify(dest), approvalId);
      if (!cloned.ok) {
        row.status = cloned.error === "approval_required" ? "queued" : "failed";
        row.error = cloned.error || "clone_failed";
        await persistCoding(ctx, row);
        return Object.assign({ run: publicRun(row) }, cloned);
      }
    }
    row.checkpoint.clone = true;
    await persistCoding(ctx, row);
  }

  if (!row.checkpoint.branch) {
    if (!(deps.github && deps.github.clone)) {
      const checked = await sandboxShell(ctx, "git -C " + JSON.stringify(dest) + " checkout -B " + JSON.stringify(branch), src.approvalId);
      if (!checked.ok && checked.error !== "approval_required") {
        row.status = "failed";
        row.error = checked.error || "branch_failed";
        await persistCoding(ctx, row);
        return { ok: false, error: row.error, run: publicRun(row) };
      }
    }
    row.checkpoint.branch = branch;
    await persistCoding(ctx, row);
  }

  const edits = Array.isArray(src.edits) ? src.edits : [];
  for (let i = 0; i < edits.length; i++) {
    const edit = edits[i] || {};
    const rel = V.parsePath(edit.path);
    if (!rel) {
      row.status = "failed";
      row.error = "invalid_path";
      await persistCoding(ctx, row);
      return { ok: false, error: "invalid_path", run: publicRun(row) };
    }
    const wrote = await sandboxWrite(ctx, dest + "/" + rel, String(edit.content == null ? "" : edit.content), src.writeApprovalId || src.approvalId);
    if (!wrote.ok) {
      row.status = wrote.error === "approval_required" ? "queued" : "failed";
      row.error = wrote.error || "edit_failed";
      await persistCoding(ctx, row);
      return Object.assign({ run: publicRun(row) }, wrote);
    }
  }
  row.checkpoint.edits = edits.length;

  let tests = { ok: true, skipped: true };
  if (src.testCommand) {
    const cmd = String(src.testCommand).slice(0, 200);
    if (/[;&|`$]/.test(cmd) && !/^node tests\/[A-Za-z0-9._-]+\.cjs$/.test(cmd) && cmd !== "npm test" && cmd !== "node --test") {
      row.status = "failed";
      row.error = "invalid_test_command";
      await persistCoding(ctx, row);
      return { ok: false, error: row.error, run: publicRun(row) };
    }
    if (deps.github && deps.github.test) tests = await deps.github.test(ctx, dest, cmd);
    else tests = await sandboxShell(ctx, "cd " + JSON.stringify(dest) + " && " + cmd, src.testApprovalId || src.approvalId);
  } else if (deps.github && deps.github.test) {
    tests = await deps.github.test(ctx, dest, "npm test");
  }
  row.tests = { ok: !!tests.ok, code: tests.code == null ? (tests.ok ? 0 : 1) : tests.code };
  row.checkpoint.tests = row.tests;
  await persistCoding(ctx, row);
  if (!tests.ok) {
    row.status = "failed";
    row.error = "tests_failed";
    row.summary = "tests failed; PR not opened";
    row.finished_at = new Date().toISOString();
    await persistCoding(ctx, row);
    return { ok: false, error: "tests_failed", run: publicRun(row) };
  }

  const pushArgs = { repo, branch, base: src.base || "live-site" };
  const pushGate = await approveWrite(ctx, "github.branch_update", pushArgs, src.pushApprovalId || src.approvalId);
  if (!pushGate.ok) {
    row.status = "queued";
    row.error = pushGate.error || "approval_required";
    await persistCoding(ctx, row);
    return Object.assign({ run: publicRun(row) }, pushGate);
  }

  if (deps.github && deps.github.push) {
    const pushed = await deps.github.push(ctx, pushArgs);
    if (!pushed.ok) {
      row.status = "failed";
      row.error = pushed.error || "push_failed";
      await persistCoding(ctx, row);
      return { ok: false, error: row.error, run: publicRun(row) };
    }
  } else {
    const tok = await tenantGithubToken(ctx);
    if (!tok.ok) {
      row.status = "failed";
      row.error = tok.error;
      await persistCoding(ctx, row);
      return { ok: false, error: row.error, run: publicRun(row) };
    }
    row.checkpoint.token_scope = "tenant";
  }
  row.checkpoint.push = true;

  const prArgs = { repo, branch, title: String(src.title || ("Ted coding: " + branch)).slice(0, 120), body: String(src.body || "Automated change from Ted Cloud Coding.").slice(0, 4000), base: src.base || "live-site" };
  const prGate = await approveWrite(ctx, "github.pr_create", prArgs, src.prApprovalId || src.approvalId);
  if (!prGate.ok) {
    row.status = "queued";
    row.error = prGate.error || "approval_required";
    await persistCoding(ctx, row);
    return Object.assign({ run: publicRun(row) }, prGate);
  }

  let pr;
  if (deps.github && deps.github.createPr) pr = await deps.github.createPr(ctx, prArgs);
  else {
    const created = await githubApi(ctx, "/repos/" + repo.split("/").map(encodeURIComponent).join("/") + "/pulls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: prArgs.title, head: branch, base: prArgs.base, body: prArgs.body })
    });
    pr = created.ok ? { ok: true, number: created.json && created.json.number, url: created.json && created.json.html_url } : created;
  }
  if (!pr.ok) {
    row.status = "failed";
    row.error = pr.error || "pr_failed";
    await persistCoding(ctx, row);
    return { ok: false, error: row.error, run: publicRun(row) };
  }
  row.pr = { number: pr.number, url: pr.url };
  row.checkpoint.pr = row.pr;

  let ci = { ok: true, state: "pending" };
  const polls = Math.max(1, Math.min(5, Number(src.ciPolls || 2)));
  for (let i = 0; i < polls; i++) {
    if (deps.github && deps.github.ci) ci = await deps.github.ci(ctx, repo, branch);
    else {
      const got = await githubApi(ctx, "/repos/" + repo.split("/").map(encodeURIComponent).join("/") + "/commits/" + encodeURIComponent(branch) + "/status");
      ci = got.ok ? { ok: got.json && got.json.state === "success", state: (got.json && got.json.state) || "pending" } : { ok: false, state: "error", error: got.error };
    }
    if (ci.state === "success" || ci.state === "failure" || ci.state === "error") break;
  }
  row.ci = { ok: !!ci.ok, state: ci.state || "pending" };
  row.status = row.ci.ok ? "completed" : "failed";
  row.error = row.ci.ok ? null : "ci_failed";
  row.summary = row.ci.ok ? ("PR #" + row.pr.number + " opened; CI " + row.ci.state) : "CI " + row.ci.state;
  row.finished_at = new Date().toISOString();
  await persistCoding(ctx, row);
  await audit(ctx, "coding_finish", id, { repo, branch, pr: row.pr, ci: row.ci });
  return { ok: row.status === "completed", run: publicRun(row) };
}

async function status(ctx, id) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const runId = V.parseUuid(id);
  if (!runId) return { ok: false, error: "invalid_id" };
  const row = runs.get(runId);
  if (!row || row.tenant_id !== ctx.tenantId || row.user_id !== ctx.userId) return { ok: false, error: "not_found" };
  return { ok: true, run: publicRun(row) };
}

module.exports = { run, status, setDeps, resetRunner, missingSecrets, githubConfigured, e2bConfigured, publicRun };
