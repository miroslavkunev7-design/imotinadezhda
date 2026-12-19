// Stage 08 Cloud Computer runtime facade + Tool Gateway builtins.
"use strict";

const SANDBOX = require("./sandbox.js");
const DESKTOP = require("./desktop.js");
const BROWSER = require("./browser.js");
const TAKEOVER = require("./takeover.js");

const BUILTIN_SERVER = "ted-cloud-computer";

const TOOLS = [
  { name: "sandbox.status", description: "Cloud computer status", scope: "read", readOnly: true },
  { name: "sandbox.shell", description: "Run a command in /workspace", scope: "write", readOnly: false },
  { name: "sandbox.fs.read", description: "Read a /workspace file", scope: "read", readOnly: true },
  { name: "sandbox.fs.write", description: "Write a /workspace file", scope: "write", readOnly: false },
  { name: "sandbox.fs.list", description: "List /workspace", scope: "read", readOnly: true },
  { name: "sandbox.sleep", description: "Sleep the Linux box", scope: "write", readOnly: false },
  { name: "sandbox.wake", description: "Wake the Linux box", scope: "write", readOnly: false },
  { name: "desktop.ensure", description: "Start isolated Xvfb display", scope: "write", readOnly: false },
  { name: "browser.open", description: "Open long-lived browser", scope: "write", readOnly: false },
  { name: "browser.goto", description: "Navigate the cloud browser", scope: "write", readOnly: false },
  { name: "browser.look", description: "Screenshot and fenced page text", scope: "read", readOnly: true },
  { name: "takeover.start", description: "User takes over the browser", scope: "write", readOnly: false },
  { name: "takeover.handback", description: "Hand the browser back to Dot", scope: "write", readOnly: false }
];

function isBuiltin(name) {
  return TOOLS.some((t) => t.name === name);
}

function builtinTools() {
  return TOOLS.map((t) => ({
    id: BUILTIN_SERVER + ":" + t.name,
    name: t.name,
    description: t.description,
    serverId: BUILTIN_SERVER,
    serverName: "Cloud Computer",
    scope: t.scope,
    readOnly: t.readOnly,
    schema: { type: "object" }
  }));
}

async function callBuiltin(ctx, input) {
  const src = input || {};
  const name = src.tool || src.name;
  const args = src.args || src.arguments || {};
  const agentId = args.agentId || args.agent_id || "dot";
  if (name === "sandbox.status") return SANDBOX.statusBox(ctx);
  if (name === "sandbox.shell") return SANDBOX.runShell(ctx, args.command, { approvalId: src.approvalId });
  if (name === "sandbox.fs.read") return SANDBOX.readFile(ctx, args.path);
  if (name === "sandbox.fs.write") return SANDBOX.writeFile(ctx, args.path, args.content, { approvalId: src.approvalId });
  if (name === "sandbox.fs.list") return SANDBOX.listDir(ctx, args.path);
  if (name === "sandbox.sleep") return SANDBOX.sleepBox(ctx);
  if (name === "sandbox.wake") return SANDBOX.wakeBox(ctx);
  if (name === "desktop.ensure") return DESKTOP.ensureDisplay(ctx, agentId);
  if (name === "browser.open") return BROWSER.openBrowser(ctx, { agentId });
  if (name === "browser.goto") return BROWSER.gotoUrl(ctx, args.url, { agentId, approvalId: src.approvalId });
  if (name === "browser.look") return BROWSER.look(ctx, { agentId });
  if (name === "takeover.start") return TAKEOVER.startTakeover(ctx, { agentId });
  if (name === "takeover.handback") return TAKEOVER.handback(ctx, { agentId });
  return { ok: false, error: "unknown_tool" };
}

function resetAll() {
  TAKEOVER.resetTakeover();
  BROWSER.resetBrowser();
  DESKTOP.resetDesktop();
  SANDBOX.resetRuntime();
}

module.exports = {
  SANDBOX,
  DESKTOP,
  BROWSER,
  TAKEOVER,
  TOOLS,
  BUILTIN_SERVER,
  isBuiltin,
  builtinTools,
  callBuiltin,
  resetAll
};
