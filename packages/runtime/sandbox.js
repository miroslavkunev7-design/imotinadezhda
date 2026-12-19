// Persistent Linux box per tenant+user. /workspace survives process restarts via disk + Postgres.
// Providers: local (worker/CI), docker, firecracker, E2B when E2B_API_KEY is set.
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const SAFETY = require("../safety/index.js");
const P = require("./persist.js");

const boxes = new Map();
const DEFAULT_QUOTA = { cpu: 1, ram_mb: 512, disk_gb: 1, files: 200, shell_ms: 15000, bytes: 8 * 1024 * 1024 };

function keyOf(ctx) {
  return String(ctx.tenantId) + ":" + String(ctx.userId);
}

function rootDir() {
  return process.env.TED_SANDBOX_ROOT || path.join(process.env.TMPDIR || "/tmp", "ted-sandbox");
}

function boxDir(ctx) {
  return path.join(rootDir(), String(ctx.tenantId), String(ctx.userId));
}

function workspaceOf(ctx) {
  return path.join(boxDir(ctx), "workspace");
}

function pickProvider() {
  const forced = String(process.env.TED_SANDBOX_PROVIDER || "").toLowerCase();
  if (forced === "docker" || forced === "firecracker" || forced === "e2b" || forced === "local") return forced;
  if (process.env.E2B_API_KEY) return "e2b";
  return "local";
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

function insideRoot(root, abs) {
  const r = path.resolve(root);
  const a = path.resolve(abs);
  return a === r || a.startsWith(r + path.sep);
}

function resolveWorkspacePath(ctx, rel) {
  const root = workspaceOf(ctx);
  ensureDir(root);
  let raw = String(rel == null || rel === "" ? "." : rel).replace(/\\/g, "/");
  if (raw.indexOf("\0") !== -1) {
    const err = new Error("path_traversal");
    err.code = "path_traversal";
    throw err;
  }
  raw = raw.replace(/^\/workspace\/?/, "").replace(/^workspace\/?/, "");
  if (raw.split("/").some((p) => p === "..")) {
    const err = new Error("path_traversal");
    err.code = "path_traversal";
    throw err;
  }
  const abs = path.resolve(root, raw || ".");
  if (!insideRoot(root, abs)) {
    const err = new Error("path_traversal");
    err.code = "path_traversal";
    throw err;
  }
  if (fs.existsSync(abs)) {
    const real = fs.realpathSync(abs);
    const realRoot = fs.realpathSync(root);
    if (!insideRoot(realRoot, real)) {
      const err = new Error("path_traversal");
      err.code = "path_traversal";
      throw err;
    }
  } else {
    let parent = path.dirname(abs);
    while (parent && parent !== path.dirname(parent)) {
      if (fs.existsSync(parent)) {
        const realParent = fs.realpathSync(parent);
        const realRoot = fs.existsSync(root) ? fs.realpathSync(root) : path.resolve(root);
        if (!insideRoot(realRoot, realParent) && realParent !== realRoot) {
          const err = new Error("path_traversal");
          err.code = "path_traversal";
          throw err;
        }
        break;
      }
      parent = path.dirname(parent);
    }
  }
  return abs;
}

function walkFiles(dir, acc, root) {
  if (!fs.existsSync(dir)) return acc;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.lstatSync(p);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) walkFiles(p, acc, root);
    else if (st.isFile()) {
      const rel = path.relative(root, p).replace(/\\/g, "/");
      acc.push({ path: rel, size: st.size, content: st.size <= 256000 ? fs.readFileSync(p).toString("base64") : null });
    }
  }
  return acc;
}

function snapshotWorkspace(ctx) {
  const root = workspaceOf(ctx);
  ensureDir(root);
  return walkFiles(root, [], root).slice(0, DEFAULT_QUOTA.files);
}

function restoreWorkspace(ctx, files) {
  const root = workspaceOf(ctx);
  ensureDir(root);
  (Array.isArray(files) ? files : []).forEach((f) => {
    if (!f || !f.path || f.content == null) return;
    const abs = resolveWorkspacePath(ctx, f.path);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, Buffer.from(String(f.content), "base64"));
  });
}

function publicBox(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    provider: row.provider,
    status: row.status,
    cpu: row.cpu,
    ram_mb: row.ram_mb,
    disk_gb: row.disk_gb,
    display: row.display || null,
    workspace: "/workspace",
    agent_id: row.agent_id || "dot",
    updated_at: row.updated_at || null
  };
}

function rowFromPg(line) {
  const p = String(line || "").split("\t");
  if (!p[0]) return null;
  let files = [];
  let quota = DEFAULT_QUOTA;
  try { files = JSON.parse(p[12] || "[]"); } catch (e) { files = []; }
  try { quota = Object.assign({}, DEFAULT_QUOTA, JSON.parse(p[11] || "{}")); } catch (e) { quota = DEFAULT_QUOTA; }
  return {
    id: p[0],
    tenant_id: p[1],
    user_id: p[2],
    provider: p[3],
    cpu: Number(p[4]) || 1,
    ram_mb: Number(p[5]) || 512,
    disk_gb: Number(p[6]) || 1,
    status: p[7] || "running",
    agent_id: p[8] || "dot",
    display: p[9] || null,
    workspace_path: p[10] || "/workspace",
    quota,
    workspace_files: files,
    updated_at: p[13] || null
  };
}

async function loadBoxFromDb(ctx) {
  if (!P.ctxOk(ctx) || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return null;
  const sql = "select id, tenant_id, user_id, provider, cpu, ram_mb, disk_gb, status, coalesce(agent_id,'dot'), display, coalesce(workspace_path,'/workspace'), coalesce(quota,'{}'::jsonb), coalesce(workspace_files,'[]'::jsonb), updated_at from public.sandboxes where tenant_id = " +
    P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId) + " order by updated_at desc nulls last limit 1";
  const pg = P.psql(sql);
  if (pg.ok && String(pg.stdout || "").trim()) return rowFromPg(String(pg.stdout).trim().split("\n")[0]);
  const rest = await P.sbRest("sandboxes?tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId) + "&select=*&order=updated_at.desc&limit=1");
  if (rest.ok && Array.isArray(rest.json) && rest.json[0]) return rest.json[0];
  return null;
}

async function persistBox(row) {
  if (!row || !P.isUuid(row.tenant_id) || !P.isUuid(row.user_id)) return row;
  const sql = "insert into public.sandboxes (id, tenant_id, user_id, provider, cpu, ram_mb, disk_gb, status, agent_id, display, workspace_path, quota, workspace_files, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
    P.sqlText(row.provider) + "," + Number(row.cpu || 1) + "," + Number(row.ram_mb || 512) + "," + Number(row.disk_gb || 1) + "," +
    P.sqlText(row.status) + "," + P.sqlText(row.agent_id || "dot") + "," + P.sqlText(row.display) + "," +
    P.sqlText(row.workspace_path || "/workspace") + "," + P.sqlJson(row.quota || DEFAULT_QUOTA) + "," +
    P.sqlJson(row.workspace_files || []) + ", now()) on conflict (tenant_id, user_id) do update set provider = excluded.provider, status = excluded.status, display = excluded.display, agent_id = excluded.agent_id, quota = excluded.quota, workspace_files = excluded.workspace_files, updated_at = now()";
  const local = P.psql(sql);
  if (local.ok) return row;
  await P.sbRest("sandboxes?on_conflict=tenant_id,user_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id,
      tenant_id: row.tenant_id,
      user_id: row.user_id,
      provider: row.provider,
      cpu: row.cpu,
      ram_mb: row.ram_mb,
      disk_gb: row.disk_gb,
      status: row.status,
      agent_id: row.agent_id || "dot",
      display: row.display || null,
      workspace_path: row.workspace_path || "/workspace",
      quota: row.quota || DEFAULT_QUOTA,
      workspace_files: row.workspace_files || [],
      updated_at: new Date().toISOString()
    })
  }).catch(() => null);
  return row;
}

async function e2bEnsure(ctx) {
  const key = process.env.E2B_API_KEY || "";
  if (!key) return { ok: false, error: "e2b_unconfigured" };
  try {
    const r = await fetch("https://api.e2b.dev/sandboxes", {
      method: "POST",
      headers: { "X-API-Key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ templateID: process.env.E2B_TEMPLATE || "base", metadata: { tenant: ctx.tenantId, user: ctx.userId } }),
      signal: AbortSignal.timeout(12000)
    });
    const json = await r.json().catch(() => null);
    if (!r.ok) return { ok: false, error: "e2b_create_failed", status: r.status };
    return { ok: true, sandboxId: json && (json.sandboxID || json.sandboxId || json.id) };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e).slice(0, 200) };
  }
}

function dockerEnsure(ctx) {
  const name = "ted-" + String(ctx.userId).slice(0, 8);
  const ws = workspaceOf(ctx);
  ensureDir(ws);
  const inspect = spawnSync("docker", ["inspect", "-f", "{{.State.Running}}", name], { encoding: "utf8" });
  if (inspect.status === 0 && String(inspect.stdout).trim() === "true") return { ok: true, name };
  spawnSync("docker", ["rm", "-f", name], { encoding: "utf8" });
  const run = spawnSync("docker", ["run", "-d", "--name", name, "-v", ws + ":/workspace", "-w", "/workspace", "debian:bookworm-slim", "sleep", "infinity"], { encoding: "utf8" });
  return { ok: run.status === 0, name, error: run.status === 0 ? null : String(run.stderr || "").slice(0, 200) };
}

async function ensureBox(ctx, opts) {
  if (!P.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const k = keyOf(ctx);
  let mem = boxes.get(k);
  const diskWs = workspaceOf(ctx);
  ensureDir(diskWs);
  if (!mem) {
    const loaded = await loadBoxFromDb(ctx);
    if (loaded) {
      mem = loaded;
      if ((!fs.existsSync(diskWs) || fs.readdirSync(diskWs).length === 0) && loaded.workspace_files) {
        restoreWorkspace(ctx, loaded.workspace_files);
      }
    }
  }
  if (!mem) {
    mem = {
      id: crypto.randomUUID(),
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      provider: pickProvider(),
      cpu: DEFAULT_QUOTA.cpu,
      ram_mb: DEFAULT_QUOTA.ram_mb,
      disk_gb: DEFAULT_QUOTA.disk_gb,
      status: "running",
      agent_id: (opts && opts.agentId) || "dot",
      display: null,
      workspace_path: "/workspace",
      quota: DEFAULT_QUOTA,
      workspace_files: []
    };
  }
  if (mem.tenant_id !== ctx.tenantId || mem.user_id !== ctx.userId) return { ok: false, error: "forbidden" };
  if (mem.status === "sleeping" && !(opts && opts.stayAsleep)) mem.status = "running";
  const provider = mem.provider || pickProvider();
  if (provider === "e2b") {
    const e2b = await e2bEnsure(ctx);
    mem.e2b = e2b;
    if (!e2b.ok) mem.provider = "local";
  } else if (provider === "docker") {
    const d = dockerEnsure(ctx);
    mem.docker = d;
    if (!d.ok) mem.provider = "local";
  }
  mem.workspace_files = snapshotWorkspace(ctx);
  mem.updated_at = new Date().toISOString();
  boxes.set(k, mem);
  await persistBox(mem);
  return { ok: true, sandbox: publicBox(mem), quota: mem.quota || DEFAULT_QUOTA };
}

async function sleepBox(ctx) {
  const ready = await ensureBox(ctx, { stayAsleep: true });
  if (!ready.ok) return ready;
  const mem = boxes.get(keyOf(ctx));
  mem.status = "sleeping";
  mem.workspace_files = snapshotWorkspace(ctx);
  boxes.set(keyOf(ctx), mem);
  await persistBox(mem);
  return { ok: true, sandbox: publicBox(mem) };
}

async function wakeBox(ctx) {
  const ready = await ensureBox(ctx);
  if (!ready.ok) return ready;
  const mem = boxes.get(keyOf(ctx));
  mem.status = "running";
  boxes.set(keyOf(ctx), mem);
  await persistBox(mem);
  return { ok: true, sandbox: publicBox(mem) };
}

async function statusBox(ctx) {
  return ensureBox(ctx);
}

function listQuotaUsage(ctx) {
  const files = snapshotWorkspace(ctx);
  const bytes = files.reduce((n, f) => n + (f.size || 0), 0);
  return { files: files.length, bytes, quota: DEFAULT_QUOTA };
}

async function writeFile(ctx, rel, content) {
  const ready = await ensureBox(ctx);
  if (!ready.ok) return ready;
  const mem = boxes.get(keyOf(ctx));
  if (mem.status === "sleeping") return { ok: false, error: "sleeping" };
  const usage = listQuotaUsage(ctx);
  if (usage.files >= DEFAULT_QUOTA.files) return { ok: false, error: "quota_files" };
  const abs = resolveWorkspacePath(ctx, rel);
  const buf = Buffer.from(String(content == null ? "" : content), "utf8");
  if (usage.bytes + buf.length > DEFAULT_QUOTA.bytes) return { ok: false, error: "quota_bytes" };
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, buf);
  mem.workspace_files = snapshotWorkspace(ctx);
  await persistBox(mem);
  return { ok: true, path: "/workspace/" + path.relative(workspaceOf(ctx), abs).replace(/\\/g, "/"), size: buf.length };
}

async function readFile(ctx, rel) {
  const ready = await ensureBox(ctx);
  if (!ready.ok) return ready;
  const abs = resolveWorkspacePath(ctx, rel);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return { ok: false, error: "not_found" };
  const text = fs.readFileSync(abs, "utf8");
  return { ok: true, path: rel, content: SAFETY.fence("sandbox:file", text) };
}

async function listDir(ctx, rel) {
  const ready = await ensureBox(ctx);
  if (!ready.ok) return ready;
  const abs = resolveWorkspacePath(ctx, rel || ".");
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) return { ok: false, error: "not_found" };
  const entries = fs.readdirSync(abs).map((name) => {
    const st = fs.lstatSync(path.join(abs, name));
    return { name, dir: st.isDirectory(), size: st.size, link: st.isSymbolicLink() };
  });
  return { ok: true, entries };
}

async function deletePath(ctx, rel) {
  const ready = await ensureBox(ctx);
  if (!ready.ok) return ready;
  const abs = resolveWorkspacePath(ctx, rel);
  if (abs === workspaceOf(ctx)) return { ok: false, error: "forbidden" };
  fs.rmSync(abs, { recursive: true, force: true });
  const mem = boxes.get(keyOf(ctx));
  mem.workspace_files = snapshotWorkspace(ctx);
  await persistBox(mem);
  return { ok: true };
}

async function runShell(ctx, command, opts) {
  const ready = await ensureBox(ctx);
  if (!ready.ok) return ready;
  const mem = boxes.get(keyOf(ctx));
  if (mem.status === "sleeping") return { ok: false, error: "sleeping" };
  const cmd = String(command || "").slice(0, 4000);
  if (!cmd.trim()) return { ok: false, error: "empty_command" };
  const guarded = await SAFETY.guard(ctx, {
    tool: "sandbox.shell",
    command: cmd,
    args: { command: cmd },
    approvalId: opts && opts.approvalId
  });
  if (!guarded.ok) return guarded;
  const cwd = workspaceOf(ctx);
  const r = spawnSync("bash", ["-lc", cmd], {
    cwd,
    encoding: "utf8",
    timeout: DEFAULT_QUOTA.shell_ms,
    env: Object.assign({}, process.env, { HOME: cwd, TED_WORKSPACE: cwd }),
    maxBuffer: 1024 * 1024
  });
  mem.workspace_files = snapshotWorkspace(ctx);
  await persistBox(mem);
  const stdout = SAFETY.fence("sandbox:shell", String(r.stdout || "").slice(0, 20000));
  const stderr = SAFETY.fence("sandbox:shell", String(r.stderr || "").slice(0, 8000));
  return { ok: r.status === 0, code: r.status, stdout, stderr, timedOut: r.error && r.error.code === "ETIMEDOUT" };
}

function resetRuntime() {
  boxes.clear();
}

function cachedBox(ctx) {
  return boxes.get(keyOf(ctx)) || null;
}

function setDisplay(ctx, display) {
  const mem = boxes.get(keyOf(ctx));
  if (mem) {
    mem.display = display;
    boxes.set(keyOf(ctx), mem);
  }
}

module.exports = {
  DEFAULT_QUOTA,
  pickProvider,
  workspaceOf,
  boxDir,
  resolveWorkspacePath,
  snapshotWorkspace,
  restoreWorkspace,
  ensureBox,
  sleepBox,
  wakeBox,
  statusBox,
  writeFile,
  readFile,
  listDir,
  deletePath,
  runShell,
  loadBoxFromDb,
  persistBox,
  resetRuntime,
  cachedBox,
  setDisplay,
  publicBox,
  listQuotaUsage
};
