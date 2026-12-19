// Stage 07 core connectors: Gmail, Calendar, Drive, GitHub, Notion.
"use strict";

const OAUTH = require("../tools/oauth.js");
const GW = require("../tools/gateway.js");
const TOKENS = require("./tokens.js");
const RT = require("./runtime.js");
const GMAIL = require("./gmail.js");
const CALENDAR = require("./calendar.js");
const DRIVE = require("./drive.js");
const GITHUB = require("./github.js");
const NOTION = require("./notion.js");

const PROVIDERS = {
  gmail: GMAIL,
  calendar: CALENDAR,
  drive: DRIVE,
  github: GITHUB,
  notion: NOTION,
  google: GMAIL
};

const TOOLS = [
  { provider: "gmail", name: "gmail.search", op: "search", readOnly: true },
  { provider: "gmail", name: "gmail.read", op: "read", readOnly: true },
  { provider: "gmail", name: "gmail.create_draft", op: "create_draft", readOnly: false },
  { provider: "gmail", name: "gmail.send", op: "send", readOnly: false },
  { provider: "calendar", name: "calendar.list", op: "list", readOnly: true },
  { provider: "calendar", name: "calendar.freebusy", op: "freebusy", readOnly: true },
  { provider: "calendar", name: "calendar.create", op: "create", readOnly: false },
  { provider: "calendar", name: "calendar.update", op: "update", readOnly: false },
  { provider: "drive", name: "drive.search", op: "search", readOnly: true },
  { provider: "drive", name: "drive.read", op: "read", readOnly: true },
  { provider: "drive", name: "drive.upload", op: "upload", readOnly: false },
  { provider: "drive", name: "drive.rename", op: "rename", readOnly: false },
  { provider: "github", name: "github.repos", op: "repos", readOnly: true },
  { provider: "github", name: "github.issues", op: "issues", readOnly: true },
  { provider: "github", name: "github.pulls", op: "pulls", readOnly: true },
  { provider: "github", name: "github.pr_comment", op: "pr_comment", readOnly: false },
  { provider: "github", name: "github.issue_write", op: "issue_write", readOnly: false },
  { provider: "notion", name: "notion.search", op: "search", readOnly: true },
  { provider: "notion", name: "notion.read", op: "read", readOnly: true },
  { provider: "notion", name: "notion.create", op: "create", readOnly: false },
  { provider: "notion", name: "notion.update", op: "update", readOnly: false }
];

const deps = {
  fetch: (u, i) => globalThis.fetch(u, i)
};

function syncDeps() {
  TOKENS.deps.fetch = deps.fetch;
  RT.deps.fetch = deps.fetch;
}

function resetConnectors() {
  TOKENS.resetTokens();
  RT.SAFETY.resetSafety();
}

async function rememberGatewayTokens(ctx, provider, tokens) {
  const p = String(provider || "");
  if (p === "google" || p === "gmail" || p === "calendar" || p === "drive") {
    await TOKENS.putTokens(ctx, "google", tokens);
    await TOKENS.putTokens(ctx, p === "google" ? "gmail" : p, tokens);
    if (p === "google") {
      await TOKENS.putTokens(ctx, "calendar", tokens);
      await TOKENS.putTokens(ctx, "drive", tokens);
    }
    return;
  }
  await TOKENS.putTokens(ctx, p, tokens);
}

async function exec(ctx, input) {
  if (!RT.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  syncDeps();
  const src = input && typeof input === "object" ? input : {};
  const provider = String(src.provider || src.connector || "").toLowerCase();
  const op = String(src.op || src.operation || src.tool || "").replace(/^[a-z]+\./, "");
  const rawArgs = src.args || src.arguments || {};
  const args = Object.assign({}, rawArgs);
  const approvalId = src.approvalId || src.approval_id || rawArgs.approvalId || rawArgs.approval_id;
  ["action", "provider", "connector", "op", "operation", "tool", "approvalId", "approval_id", "tenantId", "userId"].forEach((k) => { delete args[k]; });
  if (approvalId) args.approvalId = approvalId;
  const mod = PROVIDERS[provider];
  if (!mod) return { ok: false, error: "unknown_provider" };
  return mod.exec(ctx, op, args);
}

function envStatus() {
  return {
    google: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    github_app: !!(process.env.GITHUB_APP_ID && process.env.GITHUB_PRIVATE_KEY),
    github_oauth: !!(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
    github_webhook: !!process.env.GITHUB_WEBHOOK_SECRET,
    notion: !!(process.env.NOTION_CLIENT_ID && process.env.NOTION_CLIENT_SECRET),
    oauth_secret: !!OAUTH.oauthSecret()
  };
}

async function listConnectors(ctx) {
  return {
    ok: true,
    env: envStatus(),
    connected: await TOKENS.listPublic(ctx),
    tools: TOOLS.map((t) => ({ name: t.name, provider: t.provider, op: t.op, readOnly: t.readOnly }))
  };
}

async function registerGateway(ctx) {
  if (!RT.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const installed = [];
  const groups = {};
  TOOLS.forEach((t) => {
    if (!groups[t.provider]) groups[t.provider] = [];
    groups[t.provider].push({
      name: t.name,
      description: t.provider + " " + t.op,
      readOnly: t.readOnly,
      scope: t.readOnly ? "read" : "write",
      inputSchema: { type: "object" },
      annotations: { readOnlyHint: t.readOnly }
    });
  });
  for (const provider of Object.keys(groups)) {
    const rec = await GW.registerMcpServer(ctx, {
      id: undefined,
      name: "core-" + provider,
      provider,
      transport: "memory",
      tools: groups[provider],
      memoryCall: async (params) => {
        const name = params && params.name;
        const tool = TOOLS.find((t) => t.name === name);
        if (!tool) return { content: [{ type: "text", text: "unknown_tool" }], isError: true };
        const out = await exec(ctx, { provider: tool.provider, op: tool.op, args: (params && params.arguments) || {}, approvalId: params && params.arguments && params.arguments.approvalId });
        return { content: [{ type: "text", text: JSON.stringify(RT.SAFETY.redact(out)) }], isError: !out.ok };
      }
    });
    installed.push(rec.server || rec);
  }
  return { ok: true, installed };
}

async function startOAuth(ctx, input) {
  return GW.startConnectorOAuth(ctx, input);
}

async function finishOAuth(ctx, input) {
  const done = await GW.finishOAuth(ctx, input);
  return done;
}

async function revoke(ctx, provider) {
  return TOKENS.revoke(ctx, provider);
}

module.exports = {
  deps,
  PROVIDERS,
  TOOLS,
  resetConnectors,
  rememberGatewayTokens,
  exec,
  listConnectors,
  registerGateway,
  startOAuth,
  finishOAuth,
  revoke,
  envStatus,
  verifyWebhook: GITHUB.verifyWebhook,
  tokens: TOKENS,
  gmail: GMAIL,
  calendar: CALENDAR,
  drive: DRIVE,
  github: GITHUB,
  notion: NOTION
};
