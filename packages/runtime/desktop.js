// Per-agent Xvfb + optional window manager. DISPLAY numbers never collide across concurrent agents.
"use strict";

const { spawn, spawnSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const P = require("./persist.js");
const SANDBOX = require("./sandbox.js");

const displays = new Map();
const used = new Set();

function keyOf(ctx, agentId) {
  return String(ctx.tenantId) + ":" + String(ctx.userId) + ":" + String(agentId || "dot");
}

function hashDisplay(ctx, agentId) {
  const h = crypto.createHash("sha256").update(keyOf(ctx, agentId)).digest();
  return 110 + (h.readUInt16BE(0) % 80);
}

function allocateNumber(ctx, agentId) {
  let n = hashDisplay(ctx, agentId);
  for (let i = 0; i < 80; i++) {
    const cand = 110 + ((n - 110 + i) % 80);
    if (!used.has(cand) && !fs.existsSync("/tmp/.X11-unix/X" + cand) && !fs.existsSync("/tmp/.X" + cand + "-lock")) return cand;
  }
  for (let cand = 110; cand < 190; cand++) if (!used.has(cand)) return cand;
  throw new Error("no_display");
}

function xvfbBin() {
  const which = spawnSync("which", ["Xvfb"], { encoding: "utf8" });
  return which.status === 0 ? String(which.stdout).trim() : "";
}

function wmBin() {
  for (const name of ["fluxbox", "openbox", "icewm"]) {
    const which = spawnSync("which", [name], { encoding: "utf8" });
    if (which.status === 0) return String(which.stdout).trim();
  }
  return "";
}

function displayEnv(display) {
  return {
    PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
    HOME: process.env.HOME || "/tmp",
    DISPLAY: display,
    LANG: process.env.LANG || "C.UTF-8"
  };
}

// Xvfb has no host network listener (-nolisten tcp). Cookie auth is used when xauth exists;
// production shells run in Docker/E2B so the display stays off the public network.
function prepareXauth(ctx, display) {
  try {
    SANDBOX.assertCtx(ctx);
    const dir = SANDBOX.boxDir(ctx);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const authFile = path.join(dir, "Xauthority");
    const cookie = crypto.randomBytes(16).toString("hex");
    const added = spawnSync("xauth", ["-f", authFile, "add", display, ".", cookie], { encoding: "utf8" });
    if (added.status === 0 && fs.existsSync(authFile)) return authFile;
  } catch (e) {}
  return "";
}

async function persistDisplay(ctx, agentId, display, status) {
  if (!P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return;
  const sql = "update public.sandboxes set display = " + P.sqlText(display) + ", agent_id = " + P.sqlText(agentId || "dot") +
    ", updated_at = now() where tenant_id = " + P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId);
  P.psql(sql);
  await P.sbRest("sandboxes?tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId), {
    method: "PATCH",
    body: JSON.stringify({ display, agent_id: agentId || "dot", status: status || "running" })
  }).catch(() => null);
  SANDBOX.setDisplay(ctx, display);
}

async function ensureDisplay(ctx, agentId) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  try {
    SANDBOX.assertCtx(ctx);
    agentId = SANDBOX.assertAgentId(agentId || "dot");
  } catch (e) {
    return { ok: false, error: e.code || "invalid_agent_id" };
  }
  await SANDBOX.ensureBox(ctx, { agentId });
  const k = keyOf(ctx, agentId);
  const existing = displays.get(k);
  if (existing && existing.proc && existing.proc.exitCode == null) {
    return { ok: true, display: existing.display, agent_id: agentId || "dot", xvfb: true, reused: true };
  }
  const n = allocateNumber(ctx, agentId);
  const display = ":" + n;
  used.add(n);
  const bin = xvfbBin();
  let proc = null;
  let wm = null;
  if (bin) {
    const authFile = prepareXauth(ctx, display);
    const args = [display, "-screen", "0", "1280x800x24", "-nolisten", "tcp"];
    if (authFile) args.push("-auth", authFile);
    else args.push("-ac");
    proc = spawn(bin, args, {
      stdio: "ignore",
      detached: false,
      env: displayEnv(display)
    });
    await new Promise((r) => setTimeout(r, 250));
    const wmPath = wmBin();
    if (wmPath) {
      wm = spawn(wmPath, [], { stdio: "ignore", env: displayEnv(display) });
    }
  }
  const rec = { display, n, proc, wm, agentId: agentId || "dot", tenantId: ctx.tenantId, userId: ctx.userId };
  displays.set(k, rec);
  await persistDisplay(ctx, agentId || "dot", display, "running");
  return { ok: true, display, agent_id: agentId || "dot", xvfb: !!bin, pid: proc && proc.pid };
}

async function stopDisplay(ctx, agentId) {
  const k = keyOf(ctx, agentId);
  const rec = displays.get(k);
  if (!rec) return { ok: true, stopped: false };
  try { rec.wm && rec.wm.kill("SIGTERM"); } catch (e) {}
  try { rec.proc && rec.proc.kill("SIGTERM"); } catch (e) {}
  used.delete(rec.n);
  displays.delete(k);
  return { ok: true, stopped: true, display: rec.display };
}

function listDisplays(ctx) {
  const out = [];
  displays.forEach((rec) => {
    if (!ctx || (rec.tenantId === ctx.tenantId && rec.userId === ctx.userId)) {
      out.push({ display: rec.display, agent_id: rec.agentId, tenant_id: rec.tenantId, user_id: rec.userId, alive: !!(rec.proc && rec.proc.exitCode == null) });
    }
  });
  return out;
}

function displayOf(ctx, agentId) {
  const rec = displays.get(keyOf(ctx, agentId));
  return rec ? rec.display : null;
}

async function screenshotDisplay(ctx, agentId) {
  const ready = await ensureDisplay(ctx, agentId);
  if (!ready.ok) return ready;
  const display = ready.display;
  const tmp = "/tmp/ted-shot-" + crypto.randomBytes(6).toString("hex") + ".png";
  try {
    const im = spawnSync("import", ["-display", display, "-window", "root", tmp], { encoding: "utf8", timeout: 4000 });
    if (im.status === 0 && fs.existsSync(tmp)) {
      const buf = fs.readFileSync(tmp);
      return { ok: true, display, shot: "data:image/png;base64," + buf.toString("base64") };
    }
    const xwd = spawnSync("xwd", ["-display", display, "-root", "-silent"], { encoding: "buffer", timeout: 4000, maxBuffer: 8 * 1024 * 1024 });
    if (xwd.status === 0 && xwd.stdout && xwd.stdout.length) {
      return { ok: true, display, shot: "data:image/x-xwd;base64," + Buffer.from(xwd.stdout).toString("base64") };
    }
    return { ok: true, display, shot: null, fallback: "screenshot_unavailable" };
  } finally {
    try { fs.unlinkSync(tmp); } catch (e) {}
  }
}

function stopUserDisplays(ctx) {
  const keys = [];
  displays.forEach((rec, k) => {
    if (rec.tenantId === ctx.tenantId && rec.userId === ctx.userId) keys.push([k, rec]);
  });
  keys.forEach(([k, rec]) => {
    try { rec.wm && rec.wm.kill("SIGTERM"); } catch (e) {}
    try { rec.proc && rec.proc.kill("SIGTERM"); } catch (e) {}
    used.delete(rec.n);
    displays.delete(k);
  });
  return { ok: true, stopped: keys.length };
}

function resetDesktop() {
  displays.forEach((rec) => {
    try { rec.wm && rec.wm.kill("SIGKILL"); } catch (e) {}
    try { rec.proc && rec.proc.kill("SIGKILL"); } catch (e) {}
  });
  displays.clear();
  used.clear();
}

module.exports = {
  ensureDisplay,
  stopDisplay,
  listDisplays,
  displayOf,
  screenshotDisplay,
  stopUserDisplays,
  resetDesktop,
  hashDisplay
};
