// GitHub App/OAuth: repos, issues, PRs. Writes require Stage 06 approval.
// Webhook HMAC-SHA256 uses timingSafeEqual.
"use strict";

const crypto = require("crypto");
const RT = require("./runtime.js");

function ghHeaders(extra) {
  return Object.assign({
    Accept: "application/vnd.github+json",
    "User-Agent": "Ted-Dot",
    "X-GitHub-Api-Version": "2022-11-28"
  }, extra || {});
}

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function parseRepo(repo) {
  const s = String(repo || "");
  if (!REPO_RE.test(s)) return "";
  const parts = s.split("/");
  if (parts[0] === "." || parts[0] === ".." || parts[1] === "." || parts[1] === "..") return "";
  return s;
}

function parseNumber(raw) {
  if (typeof raw === "number") return Number.isInteger(raw) && raw > 0 ? raw : 0;
  if (typeof raw === "string" && /^[1-9][0-9]*$/.test(raw)) return Number(raw);
  return 0;
}

function repoPath(repo) {
  return parseRepo(repo).split("/").map(encodeURIComponent).join("/");
}

async function gh(ctx, path, init) {
  return RT.authed(ctx, "github", "https://api.github.com" + path, Object.assign({}, init || {}, {
    headers: ghHeaders(init && init.headers)
  }));
}

async function repos(ctx) {
  const got = await gh(ctx, "/user/repos?per_page=30");
  if (!got.ok) {
    const inst = await gh(ctx, "/installation/repositories?per_page=30");
    if (!inst.ok) return got;
    const repos = ((inst.json && inst.json.repositories) || []).map((r) => ({ id: r.id, full_name: r.full_name, private: r.private }));
    return { ok: true, repos, fenced: RT.SAFETY.fence("github:repos", JSON.stringify(repos)) };
  }
  const repos = (Array.isArray(got.json) ? got.json : []).map((r) => ({ id: r.id, full_name: r.full_name, private: r.private }));
  return { ok: true, repos, fenced: RT.SAFETY.fence("github:repos", JSON.stringify(repos)) };
}

async function issues(ctx, args) {
  const repo = parseRepo(args.repo || args.full_name || "");
  if (!repo) return { ok: false, error: "repo_required" };
  const got = await gh(ctx, "/repos/" + repoPath(repo) + "/issues?per_page=20");
  if (!got.ok) return got;
  const issues = (Array.isArray(got.json) ? got.json : []).map((i) => ({ number: i.number, title: i.title, state: i.state, body: i.body || "" }));
  return { ok: true, issues, fenced: RT.SAFETY.fence("github:issues", JSON.stringify(issues)) };
}

async function pulls(ctx, args) {
  const repo = parseRepo(args.repo || args.full_name || "");
  if (!repo) return { ok: false, error: "repo_required" };
  const got = await gh(ctx, "/repos/" + repoPath(repo) + "/pulls?per_page=20");
  if (!got.ok) return got;
  const pulls = (Array.isArray(got.json) ? got.json : []).map((p) => ({ number: p.number, title: p.title, state: p.state, body: p.body || "" }));
  return { ok: true, pulls, fenced: RT.SAFETY.fence("github:pulls", JSON.stringify(pulls)) };
}

async function prComment(ctx, args) {
  const repo = parseRepo(args.repo || "");
  const number = parseNumber(args.number != null ? args.number : (args.pull != null ? args.pull : args.issue));
  const body = String(args.body || args.comment || "");
  if (!repo || !number || !body) return { ok: false, error: "repo_number_body_required" };
  const payload = { repo, number, body };
  const gate = await RT.requireWrite(ctx, "github", "pr_comment", payload, args.approvalId || args.approval_id);
  if (!gate.ok) {
    gate.card = RT.draftCard("github", gate.approval || {}, payload);
    return gate;
  }
  const got = await gh(ctx, "/repos/" + repoPath(repo) + "/issues/" + number + "/comments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body })
  });
  if (!got.ok) return got;
  return { ok: true, comment: { id: got.json && got.json.id, body } };
}

async function issueWrite(ctx, args) {
  const repo = parseRepo(args.repo || "");
  const title = String(args.title || "");
  if (!repo || !title) return { ok: false, error: "repo_title_required" };
  const payload = { repo, title, body: args.body || "" };
  const gate = await RT.requireWrite(ctx, "github", "issue_write", payload, args.approvalId || args.approval_id);
  if (!gate.ok) {
    gate.card = RT.draftCard("github", gate.approval || {}, payload);
    return gate;
  }
  const got = await gh(ctx, "/repos/" + repoPath(repo) + "/issues", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, body: payload.body })
  });
  if (!got.ok) return got;
  return { ok: true, issue: { number: got.json && got.json.number, title } };
}

function verifyWebhook(rawBody, signatureHeader, secret) {
  const key = String(secret || process.env.GITHUB_WEBHOOK_SECRET || "");
  if (!key) return { ok: false, error: "webhook_secret_missing" };
  const header = String(signatureHeader || "");
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header);
  if (!m) return { ok: false, error: "invalid_signature" };
  const expected = crypto.createHmac("sha256", key).update(rawBody).digest();
  let given;
  try { given = Buffer.from(m[1], "hex"); } catch (e) { return { ok: false, error: "invalid_signature" }; }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return { ok: false, error: "invalid_signature" };
  }
  return { ok: true };
}

async function exec(ctx, op, args) {
  if (op === "repos" || op === "list") return repos(ctx, args || {});
  if (op === "issues") return issues(ctx, args || {});
  if (op === "pulls" || op === "prs") return pulls(ctx, args || {});
  if (op === "pr_comment" || op === "comment") return prComment(ctx, args || {});
  if (op === "issue_write" || op === "create_issue") return issueWrite(ctx, args || {});
  return { ok: false, error: "unknown_op" };
}

module.exports = { exec, repos, issues, pulls, prComment, issueWrite, verifyWebhook, parseRepo, parseNumber };
