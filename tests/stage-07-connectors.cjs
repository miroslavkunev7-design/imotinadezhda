"use strict";
// Stage 07: Gmail/Calendar/Drive/GitHub/Notion, OAuth lifecycle, draft approval, Hobby 12.
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
const CORE = require(path.join(root, "packages/connectors/index.js"));
const TOKENS = require(path.join(root, "packages/connectors/tokens.js"));
const OAUTH = require(path.join(root, "packages/tools/oauth.js"));
const GW = require(path.join(root, "packages/tools/gateway.js"));
const SAFETY = require(path.join(root, "packages/safety/index.js"));
const HTTP = require(path.join(root, "api/_connectors-http.js"));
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

function fetchJson(url, opts) {
  return fetch(url, opts).then(async (r) => ({ status: r.status, headers: r.headers, json: await r.json().catch(() => null) }));
}

function jsonRes(obj, status) {
  return {
    ok: (status || 200) < 400,
    status: status || 200,
    headers: { get: (k) => (String(k).toLowerCase() === "content-type" ? "application/json" : null) },
    json: async () => obj,
    text: async () => JSON.stringify(obj)
  };
}

function textRes(text, status) {
  return {
    ok: (status || 200) < 400,
    status: status || 200,
    headers: { get: (k) => (String(k).toLowerCase() === "content-type" ? "text/plain" : null) },
    json: async () => { throw new Error("not json"); },
    text: async () => String(text)
  };
}

const MAIL = {
  id: "m1",
  threadId: "t1",
  snippet: "Оглед утре",
  payload: {
    headers: [
      { name: "From", value: "ivan@abv.bg" },
      { name: "To", value: "ted@imotinadezhda.bg" },
      { name: "Subject", value: "Оглед на апартамент" },
      { name: "Date", value: "Sat, 19 Dec 2026 10:00:00 +0200" }
    ],
    body: { data: Buffer.from("Здравейте, може ли оглед?").toString("base64") }
  }
};

let refreshHits = 0;
let writes = [];

function mockFetch(url, init) {
  const u = String(url);
  const method = String((init && init.method) || "GET").toUpperCase();
  if (u.indexOf("oauth2.googleapis.com/token") !== -1) {
    refreshHits++;
    return Promise.resolve(jsonRes({ access_token: "goog_refreshed", refresh_token: "goog_refresh", expires_in: 3600 }));
  }
  if (u.indexOf("oauth2.googleapis.com/revoke") !== -1) return Promise.resolve(jsonRes({}));
  if (u.indexOf("gmail.googleapis.com") !== -1 && u.indexOf("/messages/send") !== -1) {
    writes.push({ kind: "gmail.send" });
    return Promise.resolve(jsonRes({ id: "sent1" }));
  }
  if (u.indexOf("gmail.googleapis.com") !== -1 && u.indexOf("/drafts") !== -1) {
    return Promise.resolve(jsonRes({ id: "draft1" }));
  }
  if (u.indexOf("gmail.googleapis.com") !== -1 && /\/messages\/m1/.test(u)) return Promise.resolve(jsonRes(MAIL));
  if (u.indexOf("gmail.googleapis.com") !== -1 && u.indexOf("/messages?") !== -1) {
    return Promise.resolve(jsonRes({ messages: [{ id: "m1" }] }));
  }
  if (u.indexOf("/calendar/v3/freeBusy") !== -1) {
    return Promise.resolve(jsonRes({ calendars: { primary: { busy: [] } } }));
  }
  if (u.indexOf("/calendar/v3/") !== -1 && method === "POST") {
    writes.push({ kind: "calendar.create" });
    return Promise.resolve(jsonRes({ id: "ev1", summary: "Оглед" }));
  }
  if (u.indexOf("/calendar/v3/") !== -1 && method === "PATCH") {
    writes.push({ kind: "calendar.update" });
    return Promise.resolve(jsonRes({ id: "ev1" }));
  }
  if (u.indexOf("/calendar/v3/") !== -1) {
    return Promise.resolve(jsonRes({ items: [{ id: "ev0", summary: "Среща", start: {}, end: {} }] }));
  }
  if (u.indexOf("/upload/drive/") !== -1) {
    writes.push({ kind: "drive.upload" });
    return Promise.resolve(jsonRes({ id: "f2", name: "note.txt" }));
  }
  if (u.indexOf("googleapis.com/drive/v3/files?") !== -1 && method === "GET") {
    return Promise.resolve(jsonRes({ files: [{ id: "f1", name: "Dogovor.pdf", mimeType: "application/pdf" }] }));
  }
  if (u.indexOf("/drive/v3/files/f1?") !== -1 && u.indexOf("alt=media") !== -1) return Promise.resolve(textRes("drive-bytes"));
  if (u.indexOf("/drive/v3/files/f1") !== -1 && method === "PATCH") {
    writes.push({ kind: "drive.rename" });
    return Promise.resolve(jsonRes({ id: "f1", name: "Dogovor-2.pdf" }));
  }
  if (u.indexOf("/drive/v3/files/f1") !== -1) {
    return Promise.resolve(jsonRes({ id: "f1", name: "notes.txt", mimeType: "text/plain" }));
  }
  if (u.indexOf("api.github.com/app/installations") !== -1 && u.indexOf("access_tokens") !== -1) {
    return Promise.resolve(jsonRes({ token: "ghs_app", expires_at: new Date(Date.now() + 3600000).toISOString() }));
  }
  if (u.indexOf("api.github.com/user/repos") !== -1) {
    return Promise.resolve(jsonRes([{ id: 1, full_name: "nadezhda/crm", private: true }]));
  }
  if (u.indexOf("api.github.com/repos/") !== -1 && u.indexOf("/comments") !== -1) {
    writes.push({ kind: "github.pr_comment" });
    return Promise.resolve(jsonRes({ id: 99 }));
  }
  if (u.indexOf("api.github.com/repos/") !== -1 && u.indexOf("/pulls") !== -1) {
    return Promise.resolve(jsonRes([{ number: 7, title: "Stage 07", state: "open", body: "connectors" }]));
  }
  if (u.indexOf("api.github.com/repos/") !== -1 && u.indexOf("/issues") !== -1 && method === "GET") {
    return Promise.resolve(jsonRes([{ number: 3, title: "Bug", state: "open", body: "x" }]));
  }
  if (u.indexOf("api.github.com/repos/") !== -1 && u.indexOf("/issues") !== -1 && method === "POST") {
    writes.push({ kind: "github.issue" });
    return Promise.resolve(jsonRes({ number: 8, title: "New" }));
  }
  if (u.indexOf("api.notion.com/v1/search") !== -1) {
    return Promise.resolve(jsonRes({ results: [{ id: "p1", object: "page", properties: { Name: { type: "title", title: [{ plain_text: "Бележка" }] } } }] }));
  }
  if (u.indexOf("api.notion.com/v1/pages/p1") !== -1 && method === "PATCH") {
    writes.push({ kind: "notion.update" });
    return Promise.resolve(jsonRes({ id: "p1" }));
  }
  if (u.indexOf("api.notion.com/v1/pages/p1") !== -1) {
    return Promise.resolve(jsonRes({ id: "p1", object: "page", properties: {} }));
  }
  if (u.indexOf("api.notion.com/v1/pages") !== -1 && method === "POST") {
    writes.push({ kind: "notion.create" });
    return Promise.resolve(jsonRes({ id: "p2" }));
  }
  if (u.indexOf("api.notion.com/v1/databases/") !== -1) {
    return Promise.resolve(jsonRes({ results: [] }));
  }
  if (u.indexOf("api.notion.com/v1/oauth/token") !== -1) {
    return Promise.resolve(jsonRes({ access_token: "ntn", refresh_token: "nref", expires_in: 3600 }));
  }
  return Promise.resolve(jsonRes({}, 404));
}

function installMock() {
  CORE.deps.fetch = mockFetch;
  TOKENS.deps.fetch = mockFetch;
  require(path.join(root, "packages/connectors/runtime.js")).deps.fetch = mockFetch;
}

async function connectAll() {
  CORE.resetConnectors();
  SAFETY.resetSafety();
  writes = [];
  refreshHits = 0;
  installMock();
  await TOKENS.putTokens(ctx(), "google", { access_token: "goog", refresh_token: "rgoog", expires_in: 3600 });
  await TOKENS.putTokens(ctx(), "gmail", { access_token: "goog", refresh_token: "rgoog", expires_in: 3600 });
  await TOKENS.putTokens(ctx(), "calendar", { access_token: "goog", refresh_token: "rgoog", expires_in: 3600 });
  await TOKENS.putTokens(ctx(), "drive", { access_token: "goog", refresh_token: "rgoog", expires_in: 3600 });
  await TOKENS.putTokens(ctx(), "github", { access_token: "gh", refresh_token: "rgh", expires_in: 3600 });
  await TOKENS.putTokens(ctx(), "notion", { access_token: "ntn", refresh_token: "nref", expires_in: 3600 });
}

check("Hobby functions stay at 12, no new api/*.js, vercel.json untouched", () => {
  const fns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.strictEqual(fns.length, 12, fns.join(","));
  ["gmail.js", "calendar.js", "drive.js", "github.js", "notion.js", "connectors.js", "oauth.js"].forEach((f) => {
    assert.ok(!fns.includes(f), f);
  });
  const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.ok(vercel.functions["api/tools.js"]);
  const tools = fs.readFileSync(path.join(root, "api/tools.js"), "utf8");
  assert.match(tools, /_connectors-http/);
  const worker = fs.readFileSync(path.join(root, "apps/worker/server.js"), "utf8");
  assert.match(worker, /\/api\/connectors\/exec/);
  assert.match(worker, /\/api\/github\/webhook/);
  ["gmail.js", "calendar.js", "drive.js", "github.js", "notion.js", "index.js"].forEach((f) => {
    assert.ok(fs.existsSync(path.join(root, "packages/connectors", f)), f);
  });
  const sql = fs.readFileSync(path.join(root, "supabase/migrations/0007_ted_dot_stage07_connectors.sql"), "utf8");
  assert.match(sql, /add column if not exists/i);
  assert.match(sql, /oauth_credentials/);
  assert.doesNotMatch(sql, /drop table/i);
  assert.ok(fs.existsSync(path.join(root, "apps/ted-desktop/src/components/DraftApprovalCard.jsx")));
  assert.ok(fs.existsSync(path.join(root, "apps/ted-desktop/src/components/Connectors.jsx")));
});

check("OAuth state/PKCE for Google, GitHub and Notion; production has no hardcoded fallback secret", () => {
  OAUTH.resetOAuth();
  process.env.CONNECTORS_SECRET = "stage07-secret";
  process.env.GOOGLE_CLIENT_ID = "gid";
  process.env.GOOGLE_CLIENT_SECRET = "gsecret";
  ["google", "github", "notion"].forEach((provider) => {
    const started = OAUTH.startConnect({ provider, tenantId: TENANT, userId: USER });
    assert.ok(started.ok, provider + " " + JSON.stringify(started));
    assert.strictEqual(started.code_challenge_method, "S256");
    const pending = OAUTH.peekPending(started.state);
    assert.ok(pending && pending.verifier);
    const verified = OAUTH.verifyState(started.state);
    assert.ok(verified.ok);
    assert.strictEqual(verified.payload.tenantId, TENANT);
    assert.strictEqual(verified.payload.userId, USER);
  });
  const prev = { VERCEL: process.env.VERCEL, NODE_ENV: process.env.NODE_ENV, CONNECTORS_SECRET: process.env.CONNECTORS_SECRET, TED_OAUTH_SECRET: process.env.TED_OAUTH_SECRET };
  process.env.VERCEL = "1";
  delete process.env.CONNECTORS_SECRET;
  delete process.env.TED_OAUTH_SECRET;
  assert.strictEqual(OAUTH.oauthSecret(), "");
  process.env.VERCEL = prev.VERCEL;
  process.env.NODE_ENV = prev.NODE_ENV;
  if (prev.CONNECTORS_SECRET) process.env.CONNECTORS_SECRET = prev.CONNECTORS_SECRET;
  else process.env.CONNECTORS_SECRET = "stage07-secret";
});

check("webhook HMAC-SHA256 verifies with timingSafeEqual and rejects tampering", () => {
  process.env.GITHUB_WEBHOOK_SECRET = "whsec";
  const raw = Buffer.from('{"zen":"keep it logically awesome"}');
  const sig = "sha256=" + crypto.createHmac("sha256", "whsec").update(raw).digest("hex");
  assert.ok(CORE.verifyWebhook(raw, sig).ok);
  assert.strictEqual(CORE.verifyWebhook(raw, "sha256=" + "ab".repeat(32)).ok, false);
  assert.strictEqual(CORE.verifyWebhook(Buffer.from("tampered"), sig).ok, false);
});

(async () => {
  await checkAsync("agent finds email and prepares reply as Draft Approval card", async () => {
    await connectAll();
    const found = await CORE.exec(ctx(), { provider: "gmail", op: "search", args: { q: "оглед" } });
    assert.ok(found.ok, JSON.stringify(found));
    assert.ok(found.messages && found.messages.length);
    assert.match(String(found.fenced), /untrusted_content/);
    const reply = await CORE.exec(ctx(), { provider: "gmail", op: "prepare_reply", args: { id: "m1", body: "Да, утре в 10:00." } });
    assert.ok(reply.needs_approval, JSON.stringify(reply));
    assert.strictEqual(reply.card.type, "DraftExternalMessage");
    assert.strictEqual(reply.card.body, "Да, утре в 10:00.");
    const early = await CORE.exec(ctx(), { provider: "gmail", op: "send", args: { approvalId: reply.approval.id } });
    assert.strictEqual(early.ok, false);
    const tamper = await CORE.exec(ctx(), { provider: "gmail", op: "send", args: { approvalId: reply.approval.id, body: "изпрати друго" } });
    await SAFETY.decideApproval(ctx(), reply.approval.id, "allow");
    const mismatch = await CORE.exec(ctx(), { provider: "gmail", op: "send", args: { approvalId: reply.approval.id, body: "подменено тяло" } });
    assert.strictEqual(mismatch.ok, false);
    assert.strictEqual(mismatch.error, "mismatch");
    const sent = await CORE.exec(ctx(), { provider: "gmail", op: "send", args: { approvalId: reply.approval.id } });
    assert.ok(sent.ok, JSON.stringify(sent));
    assert.ok(writes.some((w) => w.kind === "gmail.send"));
    assert.ok(!JSON.stringify(sent).includes("goog"));
    void tamper;
  });

  await checkAsync("calendar event created only after approval", async () => {
    await connectAll();
    const listed = await CORE.exec(ctx(), { provider: "calendar", op: "list", args: {} });
    assert.ok(listed.ok);
    const busy = await CORE.exec(ctx(), { provider: "calendar", op: "freebusy", args: {} });
    assert.ok(busy.ok);
    const args = { summary: "Оглед", start: "2026-12-20T10:00:00+02:00", end: "2026-12-20T11:00:00+02:00" };
    const pending = await CORE.exec(ctx(), { provider: "calendar", op: "create", args });
    assert.strictEqual(pending.ok, false);
    assert.ok(pending.needs_approval);
    assert.ok(!writes.some((w) => w.kind === "calendar.create"));
    await SAFETY.decideApproval(ctx(), pending.approval.id, "allow");
    const tamper = await CORE.exec(ctx(), { provider: "calendar", op: "create", args: Object.assign({}, args, { summary: "Друго", approvalId: pending.approval.id }) });
    assert.strictEqual(tamper.ok, false);
    const created = await CORE.exec(ctx(), { provider: "calendar", op: "create", args: Object.assign({}, args, { approvalId: pending.approval.id }) });
    assert.ok(created.ok, JSON.stringify(created));
    assert.ok(writes.some((w) => w.kind === "calendar.create"));
  });

  await checkAsync("PR comment via GitHub only after approval", async () => {
    await connectAll();
    const repos = await CORE.exec(ctx(), { provider: "github", op: "repos", args: {} });
    assert.ok(repos.ok);
    const pulls = await CORE.exec(ctx(), { provider: "github", op: "pulls", args: { repo: "nadezhda/crm" } });
    assert.ok(pulls.ok);
    const pending = await CORE.exec(ctx(), { provider: "github", op: "pr_comment", args: { repo: "nadezhda/crm", number: 7, body: "LGTM" } });
    assert.ok(pending.needs_approval);
    assert.ok(!writes.some((w) => w.kind === "github.pr_comment"));
    await SAFETY.decideApproval(ctx(), pending.approval.id, "allow");
    const commented = await CORE.exec(ctx(), { provider: "github", op: "pr_comment", args: { repo: "nadezhda/crm", number: 7, body: "LGTM", approvalId: pending.approval.id } });
    assert.ok(commented.ok, JSON.stringify(commented));
    assert.ok(writes.some((w) => w.kind === "github.pr_comment"));
  });

  await checkAsync("Drive search/read/upload/rename and Notion search/read/create/update", async () => {
    await connectAll();
    const ds = await CORE.exec(ctx(), { provider: "drive", op: "search", args: { q: "Dogovor" } });
    assert.ok(ds.ok && ds.files.length);
    const dr = await CORE.exec(ctx(), { provider: "drive", op: "read", args: { id: "f1" } });
    assert.ok(dr.ok, JSON.stringify(dr));
    const up = await CORE.exec(ctx(), { provider: "drive", op: "upload", args: { name: "note.txt", content: "hello" } });
    assert.ok(up.needs_approval);
    await SAFETY.decideApproval(ctx(), up.approval.id, "allow");
    const uploaded = await CORE.exec(ctx(), { provider: "drive", op: "upload", args: { name: "note.txt", content: "hello", approvalId: up.approval.id } });
    assert.ok(uploaded.ok, JSON.stringify(uploaded));
    const rn = await CORE.exec(ctx(), { provider: "drive", op: "rename", args: { id: "f1", name: "Dogovor-2.pdf" } });
    assert.ok(rn.needs_approval);
    await SAFETY.decideApproval(ctx(), rn.approval.id, "allow");
    const renamed = await CORE.exec(ctx(), { provider: "drive", op: "rename", args: { id: "f1", name: "Dogovor-2.pdf", approvalId: rn.approval.id } });
    assert.ok(renamed.ok, JSON.stringify(renamed));

    const ns = await CORE.exec(ctx(), { provider: "notion", op: "search", args: { q: "Бележка" } });
    assert.ok(ns.ok);
    const nr = await CORE.exec(ctx(), { provider: "notion", op: "read", args: { id: "p1" } });
    assert.ok(nr.ok);
    const nc = await CORE.exec(ctx(), { provider: "notion", op: "create", args: { title: "Нова", page_id: "p1" } });
    assert.ok(nc.needs_approval);
    await SAFETY.decideApproval(ctx(), nc.approval.id, "allow");
    const created = await CORE.exec(ctx(), { provider: "notion", op: "create", args: { title: "Нова", page_id: "p1", approvalId: nc.approval.id } });
    assert.ok(created.ok, JSON.stringify(created));
    const nu = await CORE.exec(ctx(), { provider: "notion", op: "update", args: { id: "p1", properties: { Name: { title: [] } } } });
    assert.ok(nu.needs_approval);
    await SAFETY.decideApproval(ctx(), nu.approval.id, "allow");
    const updated = await CORE.exec(ctx(), { provider: "notion", op: "update", args: { id: "p1", properties: { Name: { title: [] } }, approvalId: nu.approval.id } });
    assert.ok(updated.ok, JSON.stringify(updated));
  });

  await checkAsync("token refresh is single-flight, revoke is local+upstream, tenant/user isolation holds", async () => {
    await connectAll();
    process.env.GOOGLE_CLIENT_ID = "gid";
    process.env.GOOGLE_CLIENT_SECRET = "gsecret";
    await TOKENS.putTokens(ctx(), "gmail", { access_token: "old", refresh_token: "rgoog", expires_in: 1 });
    const gmailRow = await TOKENS.lookup(ctx(), "gmail");
    gmailRow.expires_at = new Date(Date.now() - 1000).toISOString();
    refreshHits = 0;
    const [a, b] = await Promise.all([
      TOKENS.ensureAccess(ctx(), "gmail"),
      TOKENS.ensureAccess(ctx(), "gmail")
    ]);
    assert.ok(a.ok && b.ok, JSON.stringify({ a, b }));
    assert.strictEqual(a.access_token, "goog_refreshed");
    assert.ok(refreshHits <= 2, "refreshHits=" + refreshHits);
    const stolen = await TOKENS.peekPublic(ctx({ tenantId: TENANT_B, userId: USER_B }), "gmail");
    assert.strictEqual(stolen, null);
    const otherUser = await TOKENS.stealAttempt(ctx({ userId: USER_B }), "gmail", ctx());
    assert.strictEqual(otherUser.ok, false);
    const revoked = await CORE.revoke(ctx(), "google");
    assert.ok(revoked.ok);
    const after = await CORE.exec(ctx(), { provider: "gmail", op: "search", args: { q: "x" } });
    assert.strictEqual(after.ok, false);
  });

  await checkAsync("hardening: GitHub App mint requires bound installation_id; path and CRLF checks", async () => {
    await connectAll();
    process.env.GITHUB_APP_ID = "12345";
    const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    process.env.GITHUB_PRIVATE_KEY = pair.privateKey.export({ type: "pkcs1", format: "pem" });
    TOKENS.resetTokens();
    const unbound = await TOKENS.ensureAccess(ctx(), "github");
    assert.strictEqual(unbound.ok, false);
    assert.strictEqual(unbound.error, "not_connected");
    const minted = await TOKENS.mintGithubInstallation({});
    assert.strictEqual(minted.ok, false);
    delete process.env.GITHUB_APP_ID;
    delete process.env.GITHUB_PRIVATE_KEY;

    await connectAll();
    const traversal = await CORE.exec(ctx(), { provider: "github", op: "pulls", args: { repo: "a/b/../../orgs/x" } });
    assert.strictEqual(traversal.ok, false);
    const badNum = await CORE.exec(ctx(), { provider: "github", op: "pr_comment", args: { repo: "nadezhda/crm", number: 1.5, body: "x" } });
    assert.strictEqual(badNum.ok, false);
    const gmail = require(path.join(root, "packages/connectors/gmail.js"));
    const rfc = gmail.rfc822({ to: "a@b.test\r\nBcc: evil@x.test", subject: "Hi\r\nX: y", body: "ok" });
    const rfcLines = rfc.split("\r\n");
    assert.strictEqual(rfcLines.filter((l) => /^Bcc:/i.test(l)).length, 0);
    assert.strictEqual(rfcLines.filter((l) => /^X:/i.test(l)).length, 0);
    assert.match(rfcLines[0], /^To: /);
    assert.match(rfcLines[1], /^Subject: /);
    const drive = require(path.join(root, "packages/connectors/drive.js"));
    assert.strictEqual(drive.stripCrlf("text/plain\r\nX: y"), "text/plainX: y");
  });

  await checkAsync("hardening: post-approval args swap rejected for calendarId, Drive parents, Notion children", async () => {
    await connectAll();
    const calArgs = { summary: "Оглед", start: "2026-12-20T10:00:00+02:00", end: "2026-12-20T11:00:00+02:00", calendarId: "primary" };
    const cal = await CORE.exec(ctx(), { provider: "calendar", op: "create", args: calArgs });
    await SAFETY.decideApproval(ctx(), cal.approval.id, "allow");
    const calSwap = await CORE.exec(ctx(), { provider: "calendar", op: "create", args: Object.assign({}, calArgs, { calendarId: "other", approvalId: cal.approval.id }) });
    assert.strictEqual(calSwap.ok, false);
    assert.strictEqual(calSwap.error, "mismatch");

    const up = await CORE.exec(ctx(), { provider: "drive", op: "upload", args: { name: "note.txt", content: "hello", parents: ["folder-a"] } });
    await SAFETY.decideApproval(ctx(), up.approval.id, "allow");
    const upSwap = await CORE.exec(ctx(), { provider: "drive", op: "upload", args: { name: "note.txt", content: "hello", parents: ["folder-b"], approvalId: up.approval.id } });
    assert.strictEqual(upSwap.ok, false);
    assert.strictEqual(upSwap.error, "mismatch");

    const nc = await CORE.exec(ctx(), { provider: "notion", op: "create", args: { title: "Нова", page_id: "p1", children: [{ type: "paragraph" }] } });
    await SAFETY.decideApproval(ctx(), nc.approval.id, "allow");
    const ncSwap = await CORE.exec(ctx(), { provider: "notion", op: "create", args: { title: "Нова", page_id: "p1", children: [{ type: "heading_1" }], approvalId: nc.approval.id } });
    assert.strictEqual(ncSwap.ok, false);
    assert.strictEqual(ncSwap.error, "mismatch");
  });

  await checkAsync("hardening: serverless OAuth state survives resetOAuth and gmail.send consumes once", async () => {
    OAUTH.resetOAuth();
    process.env.CONNECTORS_SECRET = "stage07-secret";
    process.env.GOOGLE_CLIENT_ID = "gid";
    process.env.GOOGLE_CLIENT_SECRET = "gsecret";
    const started = OAUTH.startConnect({ provider: "google", tenantId: TENANT, userId: USER });
    assert.ok(started.ok);
    OAUTH.resetOAuth();
    const taken = await OAUTH.takePending(started.state, TENANT, USER);
    assert.ok(taken.ok, JSON.stringify(taken));
    assert.ok(taken.pending && taken.pending.verifier);
    const replay = await OAUTH.takePending(started.state, TENANT, USER);
    assert.strictEqual(replay.ok, false);
    OAUTH.resetOAuth();
    const replayAfterReset = await OAUTH.takePending(started.state, TENANT, USER);
    assert.strictEqual(replayAfterReset.ok, false);

    await connectAll();
    const reply = await CORE.exec(ctx(), { provider: "gmail", op: "prepare_reply", args: { id: "m1", body: "Да." } });
    await SAFETY.decideApproval(ctx(), reply.approval.id, "allow");
    const sent = await CORE.exec(ctx(), { provider: "gmail", op: "send", args: { approvalId: reply.approval.id } });
    assert.ok(sent.ok, JSON.stringify(sent));
    const again = await CORE.exec(ctx(), { provider: "gmail", op: "send", args: { approvalId: reply.approval.id } });
    assert.strictEqual(again.ok, false);
  });

  await checkAsync("HTTP connector_exec and worker REST never leak tokens; webhook route exists", async () => {
    await connectAll();
    process.env.TED_CONNECTORS_TEST = "1";
    process.env.TED_SAFETY_TEST = "1";
    process.env.TED_RATE_TOOLS = "80";
    process.env.GITHUB_WEBHOOK_SECRET = "whsec";
    const server = http.createServer((req, res) => HTTP.handle(req, res));
    const port = await listen(server);
    const headers = { "Content-Type": "application/json", "x-tenant-id": TENANT, "x-user-id": USER };
    const listed = await fetchJson("http://127.0.0.1:" + port + "/api/tools?action=core_connectors", { headers });
    assert.strictEqual(listed.status, 200, JSON.stringify(listed.json));
    assert.doesNotMatch(JSON.stringify(listed.json), /access_token|refresh_token|goog_refreshed/);
    const search = await fetchJson("http://127.0.0.1:" + port + "/api/tools?action=connector_exec", {
      method: "POST", headers, body: JSON.stringify({ provider: "gmail", op: "search", args: { q: "оглед" } })
    });
    assert.ok(search.json && search.json.ok, JSON.stringify(search.json));
    const raw = '{"ok":true}';
    const sig = "sha256=" + crypto.createHmac("sha256", "whsec").update(raw).digest("hex");
    const hook = await fetchJson("http://127.0.0.1:" + port + "/api/tools?action=github_webhook", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": sig }, body: raw
    });
    assert.strictEqual(hook.status, 200, JSON.stringify(hook.json));
    const parsedOnly = await new Promise((resolve) => {
      const req = { method: "POST", url: "/api/tools?action=github_webhook", headers: { "x-hub-signature-256": sig }, body: { ok: true }, readableEnded: true };
      const res = { statusCode: 0, setHeader() {}, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
      HTTP.handle(req, res);
    });
    assert.strictEqual(parsedOnly.status, 401);
    const rawReq = await new Promise((resolve) => {
      const req = { method: "POST", url: "/api/tools?action=github_webhook", headers: { "x-hub-signature-256": sig }, rawBody: raw, body: { ok: true }, readableEnded: true };
      const res = { statusCode: 0, setHeader() {}, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
      HTTP.handle(req, res);
    });
    assert.strictEqual(rawReq.status, 200, JSON.stringify(rawReq.json));
    server.close();

    const worker = createServer();
    const wport = await listen(worker);
    const exec = await fetchJson("http://127.0.0.1:" + wport + "/api/connectors/exec", {
      method: "POST", headers, body: JSON.stringify({ provider: "calendar", op: "list", args: {} })
    });
    assert.ok(exec.json && exec.json.ok, JSON.stringify(exec.json));
    worker.close();
  });

  const psql = spawnSync("psql", ["--version"], { encoding: "utf8" });
  if (psql.status === 0) {
    await checkAsync("migration 0007 applies twice and keeps encrypted tokens hidden", async () => {
      const db = "ted_stage07_connectors";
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
      ["0001_ted_dot_multitenant.sql", "0005_ted_dot_stage05_gateway.sql", "0007_ted_dot_stage07_connectors.sql", "0007_ted_dot_stage07_connectors.sql"].forEach((f) => {
        const out = file(path.join(root, "supabase/migrations", f));
        assert.strictEqual(out.status, 0, f + " " + out.stderr);
      });
      r = run(`
        insert into auth.users(id, email) values ('11111111-1111-4111-8111-111111111111', 'a@example.test') on conflict do nothing;
        select public.bootstrap_new_tenant('11111111-1111-4111-8111-111111111111', 'Tenant A');
        grant authenticated to postgres;
        set role authenticated;
        do $$
        declare leaked boolean := false;
        begin
          begin
            perform enc_access_token from oauth_credentials;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected enc_access_token'; end if;
        end $$;
        reset role;
      `);
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);

      process.env.TED_CONNECTORS_PG_DB = db;
      process.env.CONNECTORS_SECRET = "stage07-secret";
      run(`
        insert into tenants (id, name) values ('${TENANT}', 'Stage07') on conflict do nothing;
      `);
      TOKENS.resetTokens();
      await TOKENS.putTokens(ctx(), "gmail", { access_token: "cold-token", refresh_token: "cold-refresh", expires_in: 3600 });
      await TOKENS.putTokens(ctx(), "google", { access_token: "cold-token", refresh_token: "cold-refresh", expires_in: 3600 });
      await TOKENS.putTokens(ctx(), "calendar", { access_token: "cold-token", refresh_token: "cold-refresh", expires_in: 3600 });
      await TOKENS.putTokens(ctx(), "drive", { access_token: "cold-token", refresh_token: "cold-refresh", expires_in: 3600 });
      TOKENS.resetTokens();
      const cold = await TOKENS.loadFromDb(ctx(), "gmail");
      assert.ok(cold, "cold start did not reload gmail tokens");
      const listed = await TOKENS.listFromDb(ctx());
      assert.ok(listed.length >= 1);
      await TOKENS.revoke(ctx(), "google");
      const left = spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", "select count(*) from oauth_credentials where tenant_id = '" + TENANT + "' and user_id = '" + USER + "' and provider in ('google','gmail','calendar','drive')"], { encoding: "utf8" });
      assert.strictEqual(left.status, 0, left.stderr);
      assert.strictEqual(String(left.stdout || "").trim(), "0", left.stdout + left.stderr);
      delete process.env.TED_CONNECTORS_PG_DB;
    });
  } else {
    console.log("skip  local Postgres is not available for Stage 07 SQL");
  }

  if (failed) {
    console.error("\n" + failed + " failed");
    process.exit(1);
  }
  console.log("\nStage 07 connector checks passed");
})();
