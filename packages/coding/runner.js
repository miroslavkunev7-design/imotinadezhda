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
  sandbox: null,
  token: null
};

function setDeps(next) {
  if (!next) return;
  if (next.fetch) deps.fetch = next.fetch;
  if (next.github) deps.github = next.github;
  if (next.sandbox) deps.sandbox = next.sandbox;
  if (next.token) deps.token = next.token;
}

function resetRunner() {
  runs.clear();
  deps.github = null;
  deps.sandbox = null;
  deps.token = null;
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
  if (P.isProd()) return false;
  return process.env.TED_CODING_TEST === "1" || process.env.TED_SUBAGENT_TEST === "1";
}

function runKey(ctx, id) {
  return String(ctx.tenantId) + ":" + String(ctx.userId) + ":" + String(id);
}

function allowedTestCommand(cmd) {
  const s = String(cmd || "");
  return s === "npm test" || s === "node --test" || /^node tests\/[A-Za-z0-9._-]+\.cjs$/.test(s);
}

function parseIssue(raw) {
  if (raw == null || raw === "") return { ok: true, value: null };
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(n) || n <= 0) return { ok: false };
  return { ok: true, value: n };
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
  if (deps.token) return deps.token(ctx);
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

function gitEnv(token) {
  const env = {
    GIT_TERMINAL_PROMPT: "0"
  };
  if (token) {
    env.TED_GIT_TOKEN = String(token);
    env.GIT_CONFIG_COUNT = "2";
    env.GIT_CONFIG_KEY_0 = "http.extraHeader";
    env.GIT_CONFIG_VALUE_0 = "AUTHORIZATION: bearer " + String(token);
    env.GIT_CONFIG_KEY_1 = "credential.helper";
    env.GIT_CONFIG_VALUE_1 = "";
  }
  return env;
}

async function sandboxGit(ctx, command, token) {
  const extraEnv = gitEnv(token);
  if (deps.sandbox && deps.sandbox.runIsolated) return deps.sandbox.runIsolated(ctx, command, { extraEnv });
  if (deps.sandbox && deps.sandbox.runShell) return deps.sandbox.runShell(ctx, command, { extraEnv });
  return SANDBOX.runIsolated(ctx, command, { extraEnv });
}

async function approveWrite(ctx, tool, args, approvalId) {
  return SAFETY.guard(ctx, { tool, args, approvalId });
}

async function githubApi(ctx, pathName, init) {
  if (deps.github && deps.github.api) return deps.github.api(ctx, pathName, init);
  const tok = await tenantGithubToken(ctx);
  if (!tok.ok) return tok;
  const r = await deps.fetch("https://api.github.com" + pathName, Object.assign({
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
      title: SAFETY.fence("github:issue", String(issue.title || "")),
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

function q(value) {
  return JSON.stringify(String(value));
}

async function liveClone(ctx, repo, dest, token) {
  return sandboxGit(ctx, "git clone --depth 1 -- " + q("https://github.com/" + repo + ".git") + " " + q(dest), token);
}

async function liveBranch(ctx, dest, branch, token) {
  return sandboxGit(ctx, "git -C " + q(dest) + " checkout -B " + q(branch), token);
}

async function liveCommit(ctx, dest, message, token) {
  const add = await sandboxGit(ctx, "git -C " + q(dest) + " add -A -- .", token);
  if (!add.ok) return add;
  return sandboxGit(ctx, "git -C " + q(dest) + " -c user.name=" + q("Ted Dot") + " -c user.email=" + q("ted@localhost") + " commit -m " + q(message), token);
}

async function livePush(ctx, dest, branch, token) {
  return sandboxGit(ctx, "git -C " + q(dest) + " push origin " + q("HEAD:refs/heads/" + branch), token);
}

async function run(ctx, input) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input || {};
  const repoEarly = V.parseRepo(src.repo || GITHUB.parseRepo(src.repo));
  if (!repoEarly) return { ok: false, error: "invalid_repo" };
  const branchEarly = V.parseBranch(src.branch || ("ted/coding-" + String(src.issue || "job").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40)));
  if (!branchEarly) return { ok: false, error: "invalid_branch" };
  const base = V.parseBranch(src.base || "live-site");
  if (!base) return { ok: false, error: "invalid_branch" };
  const issueParsed = parseIssue(src.issue);
  if (!issueParsed.ok) return { ok: false, error: "invalid_issue" };
  if (src.testCommand != null && src.testCommand !== "" && !allowedTestCommand(src.testCommand)) {
    return { ok: false, error: "invalid_test_command" };
  }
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

  const repo = repoEarly;
  const branch = branchEarly;

  const idem = String(src.idempotencyKey || src.idempotency_key || (repo + ":" + branch + ":" + String(src.issue || "")));
  const existingDone = [...runs.values()].find((r) => r.tenant_id === ctx.tenantId && r.user_id === ctx.userId && r.idem === idem && r.status === "completed");
  if (existingDone) return { ok: true, replayed: true, run: publicRun(existingDone) };
  const resume = [...runs.values()].find((r) => r.tenant_id === ctx.tenantId && r.user_id === ctx.userId && r.idem === idem && (r.status === "queued" || r.status === "running" || r.status === "failed"));

  const id = (resume && resume.id) || uuid();
  const row = resume || {
    id,
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    repo,
    branch,
    issue: issueParsed.value,
    idem,
    status: "running",
    checkpoint: {},
    started_at: new Date().toISOString()
  };
  row.status = "running";
  row.error = null;
  runs.set(runKey(ctx, id), row);
  await persistCoding(ctx, row);
  await audit(ctx, "coding_start", id, { repo, branch, issue: row.issue });

  const ready = deps.sandbox && deps.sandbox.ensureBox ? await deps.sandbox.ensureBox(ctx) : await SANDBOX.ensureBox(ctx);
  if (!ready.ok) {
    row.status = "failed";
    row.error = ready.error || "sandbox_unavailable";
    await persistCoding(ctx, row);
    return { ok: false, error: row.error, run: publicRun(row) };
  }

  const tok = await tenantGithubToken(ctx);
  if (!tok.ok && !(deps.github && testMode())) {
    row.status = "failed";
    row.error = tok.error || "not_connected";
    await persistCoding(ctx, row);
    return { ok: false, error: row.error, run: publicRun(row) };
  }
  const access = tok && tok.access_token ? tok.access_token : "";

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
    let cloned;
    if (deps.github && deps.github.clone) cloned = await deps.github.clone(ctx, repo, dest);
    else cloned = await liveClone(ctx, repo, dest, access);
    if (!cloned.ok) {
      row.status = cloned.error === "approval_required" ? "queued" : "failed";
      row.error = cloned.error || "clone_failed";
      await persistCoding(ctx, row);
      return Object.assign({ run: publicRun(row) }, cloned);
    }
    row.checkpoint.clone = true;
    await persistCoding(ctx, row);
  }

  if (!row.checkpoint.branch) {
    if (!(deps.github && deps.github.clone)) {
      const checked = await liveBranch(ctx, dest, branch, access);
      if (!checked.ok) {
        row.status = checked.error === "approval_required" ? "queued" : "failed";
        row.error = checked.error || "branch_failed";
        await persistCoding(ctx, row);
        return Object.assign({ run: publicRun(row) }, checked);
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
    const cmd = String(src.testCommand);
    if (!allowedTestCommand(cmd)) {
      row.status = "failed";
      row.error = "invalid_test_command";
      await persistCoding(ctx, row);
      return { ok: false, error: "invalid_test_command", run: publicRun(row) };
    }
    if (deps.github && deps.github.test) tests = await deps.github.test(ctx, dest, cmd);
    else tests = await sandboxGit(ctx, "cd " + q(dest) + " && " + cmd, "");
  } else if (deps.github && deps.github.test) {
    tests = await deps.github.test(ctx, dest, "npm test");
  } else if (!deps.github) {
    tests = await sandboxGit(ctx, "cd " + q(dest) + " && npm test", "");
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

  const pushArgs = { repo, branch, base };
  const pushGate = await approveWrite(ctx, "github.branch_update", pushArgs, src.pushApprovalId || src.approvalId);
  if (!pushGate.ok) {
    row.status = "queued";
    row.error = pushGate.error || "approval_required";
    await persistCoding(ctx, row);
    return Object.assign({ run: publicRun(row) }, pushGate);
  }

  if (!row.checkpoint.push) {
    if (deps.github && deps.github.push) {
      const pushed = await deps.github.push(ctx, pushArgs);
      if (!pushed.ok) {
        row.status = "failed";
        row.error = pushed.error || "push_failed";
        await persistCoding(ctx, row);
        return { ok: false, error: row.error, run: publicRun(row) };
      }
    } else {
      if (!access) {
        row.status = "failed";
        row.error = "not_connected";
        await persistCoding(ctx, row);
        return { ok: false, error: row.error, run: publicRun(row) };
      }
      const committed = await liveCommit(ctx, dest, String(src.title || ("Ted coding: " + branch)).slice(0, 72), access);
      if (!committed.ok) {
        row.status = "failed";
        row.error = committed.error || "commit_failed";
        await persistCoding(ctx, row);
        return { ok: false, error: row.error, run: publicRun(row) };
      }
      row.checkpoint.commit = true;
      const pushed = await livePush(ctx, dest, branch, access);
      if (!pushed.ok) {
        row.status = "failed";
        row.error = pushed.error || "push_failed";
        row.checkpoint.push = false;
        await persistCoding(ctx, row);
        return { ok: false, error: row.error, run: publicRun(row) };
      }
    }
    row.checkpoint.push = true;
    row.checkpoint.token_scope = "tenant";
    await persistCoding(ctx, row);
  }

  const prArgs = { repo, branch, title: String(src.title || ("Ted coding: " + branch)).slice(0, 120), body: String(src.body || "Automated change from Ted Cloud Coding.").slice(0, 4000), base };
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
  let row = runs.get(runKey(ctx, runId));
  if (!row) {
    const stored = await STORE.load(ctx, runId);
    if (stored && stored.kind === "coding") {
      row = {
        id: stored.id,
        tenant_id: stored.tenant_id,
        user_id: stored.user_id,
        repo: stored.input && stored.input.repo,
        branch: stored.input && stored.input.branch,
        issue: stored.input && stored.input.issue,
        status: stored.status,
        pr: stored.result && stored.result.pr,
        ci: stored.result && stored.result.ci,
        tests: stored.result && stored.result.tests,
        checkpoint: stored.result && stored.result.checkpoint || {},
        summary: stored.result && stored.result.summary,
        error: stored.error
      };
    }
  }
  if (!row || row.tenant_id !== ctx.tenantId || row.user_id !== ctx.userId) return { ok: false, error: "not_found" };
  return { ok: true, run: publicRun(row) };
}

module.exports = { run, status, setDeps, resetRunner, missingSecrets, githubConfigured, e2bConfigured, publicRun };
