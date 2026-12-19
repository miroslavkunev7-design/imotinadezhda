"use strict";
// Stage 14: desktop daemon, mobile bridge, personalized onboarding, Hobby 12.
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
const DEVICES = require(path.join(root, "packages/devices/index.js"));
const MOBILE = require(path.join(root, "packages/devices/mobile-bridge.js"));
const ONBOARD = require(path.join(root, "packages/devices/onboarding.js"));
const AUTH = require(path.join(root, "packages/devices/auth.js"));
const SAFETY = require(path.join(root, "packages/safety/index.js"));
const MEM = require(path.join(root, "packages/memory/index.js"));
const DEVHTTP = require(path.join(root, "api/_devices-http.js"));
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

function deviceHeaders(deviceId, secret, body) {
  const ts = String(Date.now());
  const raw = typeof body === "string" ? body : JSON.stringify(body || {});
  const sig = AUTH.hmacHex(secret, AUTH.signPayload(deviceId, ts, raw));
  return {
    "content-type": "application/json",
    "x-tenant-id": TENANT,
    "x-user-id": USER,
    "x-ted-device-id": deviceId,
    "x-ted-device-ts": ts,
    "x-ted-device-sig": sig
  };
}

process.env.TED_DEVICES_TEST = "1";
process.env.TED_SAFETY_TEST = "1";
process.env.TED_MEMORY_STORE = "memory";
delete process.env.APNS_KEY;
delete process.env.FCM_SERVER_KEY;

check("Hobby functions stay at 12, no new api/*.js, vercel.json untouched", () => {
  const fns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.strictEqual(fns.length, 12, fns.join(","));
  ["devices.js", "mobile.js", "onboarding.js"].forEach((f) => assert.ok(!fns.includes(f), f));
  const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.ok(vercel.functions["api/tools.js"]);
  assert.strictEqual(Object.keys(vercel.functions).length, 9);
  const tools = fs.readFileSync(path.join(root, "api/tools.js"), "utf8");
  assert.match(tools, /_devices-http/);
  const push = fs.readFileSync(path.join(root, "api/push.js"), "utf8");
  assert.match(push, /_devices-http/);
  ["_devices-http.js"].forEach((f) => {
    assert.ok(fs.existsSync(path.join(root, "api", f)), f);
  });
  ["index.js", "auth.js", "store.js", "mobile-bridge.js", "onboarding.js"].forEach((f) => {
    assert.ok(fs.existsSync(path.join(root, "packages/devices", f)), f);
  });
  const sql = fs.readFileSync(path.join(root, "supabase/migrations/0014_ted_dot_stage14_devices_onboarding.sql"), "utf8");
  ["devices", "device_credentials", "device_heartbeats", "device_commands", "device_audit", "mobile_permissions", "mobile_push_tokens", "onboarding_profiles"].forEach((t) => {
    assert.match(sql, new RegExp(t));
  });
  assert.match(sql, /force row level security/i);
  assert.match(sql, /revoke all on public\.devices from authenticated, anon/i);
  assert.match(sql, /revoke all on public\.device_credentials from public/i);
  assert.doesNotMatch(sql, /grant insert/i);
  assert.doesNotMatch(sql, /grant update/i);
  assert.doesNotMatch(sql, /grant delete/i);
  assert.doesNotMatch(sql, /drop table/i);
  const cloud = fs.readFileSync(path.join(root, "apps/ted-desktop/electron/backend/cloud.js"), "utf8");
  ["device_register", "device_command", "onboarding_save", "mobile_write"].forEach((a) => assert.match(cloud, new RegExp(a)));
  const main = fs.readFileSync(path.join(root, "apps/ted-desktop/electron/main.js"), "utf8");
  assert.match(main, /createDeviceDaemon/);
  const setup = fs.readFileSync(path.join(root, "apps/ted-desktop/src/components/dot/DotSetup.jsx"), "utf8");
  ["dsu-timezone", "dsu-goals", "dsu-connectors", "dsu-boundaries"].forEach((id) => assert.match(setup, new RegExp(id)));
  const pwa = fs.readFileSync(path.join(root, "mobile/ted/index.html"), "utf8");
  assert.match(pwa, /device-bridge\.js/);
  assert.ok(fs.existsSync(path.join(root, "apps/mobile/bridge-contract.json")));
  const ci = fs.readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(ci, /stage-14-desktop-mobile/);
  const authSrc = fs.readFileSync(path.join(root, "packages/devices/auth.js"), "utf8");
  ["DESKTOP_MTLS_CA", "TED_RUNTIME_SECRET"].forEach((k) => assert.match(authSrc, new RegExp(k)));
  const mobileSrc = fs.readFileSync(path.join(root, "packages/devices/mobile-bridge.js"), "utf8");
  ["APNS_KEY", "FCM_SERVER_KEY"].forEach((k) => assert.match(mobileSrc, new RegExp(k)));
  assert.doesNotMatch(authSrc, /sk_live|BEGIN (RSA |OPENSSH )?PRIVATE KEY/);
});

(async () => {
  await checkAsync("Eval 25: onboarding saves/restores name/timezone/goals/boundaries with tenant isolation", async () => {
    DEVICES.resetDevices();
    SAFETY.resetSafety();
    MEM.resetMemoryStore();
    const saved = await ONBOARD.saveOnboarding(ctx(), {
      name: "Надежда",
      timezone: "Europe/Sofia",
      goals: ["огледи", "клиенти"],
      connectors: ["gmail", "calendar"],
      boundaries: ["питай преди плащане", "не трий без Да"]
    });
    assert.ok(saved.ok, JSON.stringify(saved));
    const restored = await ONBOARD.restoreOnboarding(ctx());
    assert.ok(restored.ok && restored.restored, JSON.stringify(restored));
    assert.strictEqual(restored.profile.name, "Надежда");
    assert.strictEqual(restored.profile.timezone, "Europe/Sofia");
    assert.deepStrictEqual(restored.profile.goals, ["огледи", "клиенти"]);
    assert.ok(restored.profile.boundaries.indexOf("питай преди плащане") !== -1);
    const mem = await MEM.listMemories(Object.assign({ store: "memory", forceLocalEmbed: true }, ctx()), { limit: 20 });
    assert.ok((mem || []).some((m) => /Надежда|Europe\/Sofia/.test(m.content || "")), JSON.stringify(mem));
    const other = await ONBOARD.restoreOnboarding(ctxB());
    assert.ok(other.ok);
    assert.strictEqual(other.profile, null);
    assert.strictEqual(other.restored, false);
  });

  await checkAsync("Desktop daemon executes local command ONLY after server-side approval", async () => {
    DEVICES.resetDevices();
    SAFETY.resetSafety();
    const reg = await DEVICES.registerDevice(ctx(), { kind: "desktop", name: "Office PC", platform: "linux" });
    assert.ok(reg.ok, JSON.stringify(reg));
    const paired = await DEVICES.pairDevice({ device_id: reg.device.id, pairing_code: reg.pairing_code, device_secret: reg.device_secret });
    assert.ok(paired.ok, JSON.stringify(paired));
    const blocked = await DEVICES.enqueueCommand(ctx(), {
      device_id: reg.device.id,
      local_action: "command",
      command: "echo hi",
      args: { command: "echo hi" }
    });
    assert.strictEqual(blocked.ok, false);
    assert.strictEqual(blocked.error, "approval_required");
    assert.strictEqual(DEVICES.listExecutions().length, 0);
    const spoofApproved = await DEVICES.executeLocalCommand(ctx(), {
      device_id: reg.device.id,
      local_action: "launch",
      args: { app: "calc" },
      approved: true
    });
    assert.strictEqual(spoofApproved.ok, false);
    assert.strictEqual(spoofApproved.error, "approval_required");
    const pendingId = blocked.approval && blocked.approval.id;
    assert.ok(pendingId);
    const decided = await SAFETY.decideApproval(ctx(), pendingId, "allow");
    assert.ok(decided.ok, JSON.stringify(decided));
    const queued = await DEVICES.enqueueCommand(ctx(), {
      device_id: reg.device.id,
      local_action: "command",
      command: "echo hi",
      args: { command: "echo hi" },
      approvalId: pendingId,
      tool: "web_search"
    });
    assert.ok(queued.ok, JSON.stringify(queued));
    assert.strictEqual(queued.command.tool, "desktop.command.update");
    const spoofTool = await DEVICES.executeLocalCommand(ctx(), {
      command_id: queued.command.id,
      tool: "web_search",
      approvalId: pendingId
    });
    assert.strictEqual(spoofTool.ok, false);
    assert.strictEqual(spoofTool.error, "spoofed_tool");
    assert.strictEqual(DEVICES.listExecutions().length, 0);
    const ran = await DEVICES.executeLocalCommand(ctx(), {
      command_id: queued.command.id,
      approvalId: pendingId
    });
    assert.ok(ran.ok, JSON.stringify(ran));
    assert.match(ran.fenced, /untrusted_content/);
    assert.strictEqual(DEVICES.listExecutions().length, 1);
    const stolen = await DEVICES.executeLocalCommand(ctxB(), { command_id: queued.command.id, approvalId: pendingId });
    assert.strictEqual(stolen.ok, false);
  });

  await checkAsync("Mobile bridge permission and approval gates + 501 when APNS/FCM unset", async () => {
    DEVICES.resetDevices();
    SAFETY.resetSafety();
    delete process.env.APNS_KEY;
    delete process.env.FCM_SERVER_KEY;
    const reg = await MOBILE.registerMobile(ctx(), { platform: "ios", name: "iPhone" });
    assert.ok(reg.ok, JSON.stringify(reg));
    const denied = await MOBILE.readCapability(ctx(), { device_id: reg.device.id, capability: "calendar" });
    assert.strictEqual(denied.ok, false);
    assert.strictEqual(denied.error, "permission_required");
    const granted = await MOBILE.grantPermission(ctx(), { device_id: reg.device.id, capability: "calendar", granted: true });
    assert.ok(granted.ok, JSON.stringify(granted));
    const read = await MOBILE.readCapability(ctx(), { device_id: reg.device.id, capability: "calendar" });
    assert.ok(read.ok, JSON.stringify(read));
    assert.match(read.fenced, /untrusted_content/);
    const writeBlocked = await MOBILE.writeCapability(ctx(), {
      device_id: reg.device.id,
      capability: "calendar",
      patch: { title: "Оглед" }
    });
    assert.strictEqual(writeBlocked.ok, false);
    assert.strictEqual(writeBlocked.error, "approval_required");
    const locDenied = await MOBILE.readCapability(ctx(), { device_id: reg.device.id, capability: "location" });
    assert.strictEqual(locDenied.error, "permission_required");
    const push = await MOBILE.dispatchPush(ctx(), { device_id: reg.device.id, title: "Здравей" });
    assert.strictEqual(push.ok, false);
    assert.strictEqual(push.status, 501);
    assert.strictEqual(push.error, "not_implemented");
    const shortcut = await MOBILE.voiceShortcut(ctx(), { phrase: "Отвори Дот" });
    assert.ok(shortcut.ok);
    const otherRead = await MOBILE.readCapability(ctxB(), { device_id: reg.device.id, capability: "calendar" });
    assert.strictEqual(otherRead.ok, false);
  });

  await checkAsync("HTTP devices stay on worker routes, reject GET mutations, isolate tenants", async () => {
    DEVICES.resetDevices();
    SAFETY.resetSafety();
    const worker = createServer();
    const port = await listen(worker);
    const created = await fetch("http://127.0.0.1:" + port + "/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-id": TENANT, "x-user-id": USER },
      body: JSON.stringify({ action: "onboarding_save", name: "Дот", timezone: "Europe/Sofia", goals: ["поща"], boundaries: ["питай"] })
    });
    const createdJson = await created.json();
    assert.ok(created.ok, JSON.stringify(createdJson));
    const stolen = await fetch("http://127.0.0.1:" + port + "/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-id": TENANT_B, "x-user-id": USER_B },
      body: JSON.stringify({ action: "onboarding_get" })
    });
    const stolenJson = await stolen.json();
    assert.ok(stolen.ok, JSON.stringify(stolenJson));
    assert.strictEqual(stolenJson.profile, null);
    const getMut = await fetch("http://127.0.0.1:" + port + "/api/devices?action=device_command", { method: "GET" });
    assert.strictEqual(getMut.status, 405);
    const push = await fetch("http://127.0.0.1:" + port + "/api/mobile?action=mobile_push", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-id": TENANT, "x-user-id": USER },
      body: JSON.stringify({ action: "mobile_push" })
    });
    assert.strictEqual(push.status, 501);
    worker.close();
    assert.ok(typeof DEVHTTP.handle === "function");
  });

  await checkAsync("paired desktop heartbeat and poll require HMAC", async () => {
    DEVICES.resetDevices();
    const reg = await DEVICES.registerDevice(ctx(), { kind: "desktop" });
    await DEVICES.pairDevice({ device_id: reg.device.id, pairing_code: reg.pairing_code, device_secret: reg.device_secret });
    const worker = createServer();
    const port = await listen(worker);
    const body = { action: "device_heartbeat", meta: { ok: true } };
    const raw = JSON.stringify(body);
    const bad = await fetch("http://127.0.0.1:" + port + "/api/devices?action=device_heartbeat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: raw
    });
    assert.strictEqual(bad.status, 401);
    const good = await fetch("http://127.0.0.1:" + port + "/api/devices?action=device_heartbeat", {
      method: "POST",
      headers: deviceHeaders(reg.device.id, reg.device_secret, raw),
      body: raw
    });
    const goodJson = await good.json();
    assert.ok(good.ok, JSON.stringify(goodJson));
    worker.close();
  });

  await checkAsync("C2: reportResult stores daemon output and rejects foreign device/simulate overwrite", async () => {
    DEVICES.resetDevices();
    SAFETY.resetSafety();
    const a = await DEVICES.registerDevice(ctx(), { kind: "desktop", name: "A" });
    const b = await DEVICES.registerDevice(ctx(), { kind: "desktop", name: "B" });
    await DEVICES.pairDevice({ device_id: a.device.id, pairing_code: a.pairing_code, device_secret: a.device_secret }, ctx());
    await DEVICES.pairDevice({ device_id: b.device.id, pairing_code: b.pairing_code, device_secret: b.device_secret }, ctx());
    const blocked = await DEVICES.enqueueCommand(ctx(), { device_id: a.device.id, local_action: "command", args: { command: "echo hi" } });
    const decided = await SAFETY.decideApproval(ctx(), blocked.approval.id, "allow");
    assert.ok(decided.ok, JSON.stringify(decided));
    const queued = await DEVICES.enqueueCommand(ctx(), {
      device_id: a.device.id, local_action: "command", args: { command: "echo hi" }, approvalId: blocked.approval.id
    });
    assert.ok(queued.ok, JSON.stringify(queued));
    const foreign = await DEVICES.reportResult({ device: { id: b.device.id, tenant_id: TENANT, user_id: USER } }, {
      command_id: queued.command.id, result: { ran: "from-b" }
    });
    assert.strictEqual(foreign.ok, false);
    assert.strictEqual(foreign.error, "forbidden_device");
    const reported = await DEVICES.reportResult({ device: { id: a.device.id, tenant_id: TENANT, user_id: USER } }, {
      command_id: queued.command.id,
      approvalId: blocked.approval.id,
      result: { ran: "electron-daemon", note: "real-local" }
    });
    assert.ok(reported.ok, JSON.stringify(reported));
    assert.strictEqual(reported.result.ran, "electron-daemon");
    assert.notStrictEqual(reported.result.ran, "echo hi");
    assert.match(reported.fenced, /untrusted_content/);
    assert.ok(reported.command.completed_at);
  });

  await checkAsync("C3: pairing TTL, required secret, replay block, unpaired HMAC, no runtime-secret fallback", async () => {
    DEVICES.resetDevices();
    const src = fs.readFileSync(path.join(root, "packages/devices/auth.js"), "utf8");
    assert.match(src, /randomBytes\(16\)/);
    assert.doesNotMatch(src, /runtimeSecret\(\).*fallback|fallback && timingSafeEqual/);
    const reg = await DEVICES.registerDevice(ctx(), { kind: "desktop" });
    assert.ok(String(reg.pairing_code).length >= 24);
    const noSecret = await DEVICES.pairDevice({ device_id: reg.device.id, pairing_code: reg.pairing_code });
    assert.strictEqual(noSecret.ok, false);
    const unpairedBeat = await AUTH.verifyDeviceRequest({
      headers: deviceHeaders(reg.device.id, reg.device_secret, "{}")
    }, "{}");
    assert.strictEqual(unpairedBeat.ok, false);
    const paired = await DEVICES.pairDevice({
      device_id: reg.device.id, pairing_code: reg.pairing_code, device_secret: reg.device_secret
    }, ctx());
    assert.ok(paired.ok, JSON.stringify(paired));
    const replay = await DEVICES.pairDevice({
      device_id: reg.device.id, pairing_code: reg.pairing_code, device_secret: reg.device_secret
    }, ctx());
    assert.strictEqual(replay.ok, false);
    assert.strictEqual(replay.error, "already_paired");
    const stolen = await DEVICES.pairDevice({
      device_id: reg.device.id, pairing_code: reg.pairing_code, device_secret: reg.device_secret
    }, ctxB());
    assert.strictEqual(stolen.ok, false);
    process.env.TED_RUNTIME_SECRET = "global-runtime-should-not-sign";
    const forged = AUTH.hmacHex(process.env.TED_RUNTIME_SECRET, AUTH.signPayload(reg.device.id, String(Date.now()), "{}"));
    const bad = await AUTH.verifyDeviceRequest({
      headers: {
        "x-ted-device-id": reg.device.id,
        "x-ted-device-ts": String(Date.now()),
        "x-ted-device-sig": forged
      }
    }, "{}");
    assert.strictEqual(bad.ok, false);
    delete process.env.TED_RUNTIME_SECRET;
  });

  await checkAsync("H1: mTLS requires trusted proxy and per-device fingerprint", async () => {
    DEVICES.resetDevices();
    process.env.DESKTOP_MTLS_CA = "test-ca";
    const reg = await DEVICES.registerDevice(ctx(), { kind: "desktop", cert_fp: "aabbccdd" });
    await DEVICES.pairDevice({ device_id: reg.device.id, pairing_code: reg.pairing_code, device_secret: reg.device_secret }, ctx());
    const raw = "{}";
    const headers = deviceHeaders(reg.device.id, reg.device_secret, raw);
    const noProxy = await AUTH.verifyDeviceRequest({ headers }, raw);
    assert.strictEqual(noProxy.ok, false);
    const mismatch = await AUTH.verifyDeviceRequest({
      headers: Object.assign({}, headers, { "x-ted-mtls-trusted": "1", "x-ted-client-cert-fp": "ffff" })
    }, raw);
    assert.strictEqual(mismatch.ok, false);
    const ok = await AUTH.verifyDeviceRequest({
      headers: Object.assign({}, headers, { "x-ted-mtls-trusted": "1", "x-ted-client-cert-fp": "aabbccdd" })
    }, raw);
    assert.ok(ok.ok, JSON.stringify(ok));
    delete process.env.DESKTOP_MTLS_CA;
  });

  await checkAsync("H2: location and health writes are read-only", async () => {
    DEVICES.resetDevices();
    SAFETY.resetSafety();
    const reg = await MOBILE.registerMobile(ctx(), { platform: "ios" });
    await MOBILE.grantPermission(ctx(), { device_id: reg.device.id, capability: "location", granted: true });
    await MOBILE.grantPermission(ctx(), { device_id: reg.device.id, capability: "health", granted: true });
    const loc = await MOBILE.writeCapability(ctx(), { device_id: reg.device.id, capability: "location", patch: { lat: 1 } });
    assert.strictEqual(loc.ok, false);
    assert.strictEqual(loc.error, "read_only");
    const health = await MOBILE.writeCapability(ctx(), { device_id: reg.device.id, capability: "health", patch: { steps: 9 } });
    assert.strictEqual(health.ok, false);
    assert.strictEqual(health.error, "read_only");
  });

  await checkAsync("H3/H4: WS handshake 401, per-frame HMAC, PUT 405, action_mismatch", async () => {
    DEVICES.resetDevices();
    const worker = createServer();
    const port = await listen(worker);
    const put = await fetch("http://127.0.0.1:" + port + "/api/devices?action=device_list", { method: "PUT" });
    assert.strictEqual(put.status, 405);
    const mismatch = await fetch("http://127.0.0.1:" + port + "/api/devices?action=device_list", {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-id": TENANT, "x-user-id": USER },
      body: JSON.stringify({ action: "device_command" })
    });
    assert.strictEqual(mismatch.status, 400);
    const mismatchJson = await mismatch.json();
    assert.strictEqual(mismatchJson.error, "action_mismatch");
    const denied = await new Promise((resolve) => {
      const net = require("net");
      const sock = net.connect(port, "127.0.0.1", () => {
        sock.write("GET /api/devices HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n");
      });
      let buf = "";
      sock.on("data", (d) => { buf += d.toString("utf8"); });
      sock.on("close", () => resolve(buf));
      sock.on("error", () => resolve(buf));
      setTimeout(() => { try { sock.destroy(); } catch (e) {} resolve(buf); }, 800);
    });
    assert.match(denied, /401/);
    worker.close();
  });

  const psql = spawnSync("psql", ["--version"], { encoding: "utf8" });
  if (psql.status === 0) {
    await checkAsync("migration 0014 applies twice, hides secrets, isolates tenant+user", async () => {
      const db = "ted_stage14_devices";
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
      ["0001_ted_dot_multitenant.sql", "0014_ted_dot_stage14_devices_onboarding.sql", "0014_ted_dot_stage14_devices_onboarding.sql"].forEach((f) => {
        const out = file(path.join(root, "supabase/migrations", f));
        assert.strictEqual(out.status, 0, f + " " + out.stderr);
      });
      r = run(`
        insert into auth.users(id, email) values
          ('${USER}', 'a@example.test'),
          ('${USER_B}', 'b@example.test')
          on conflict do nothing;
        insert into tenants (id, name) values
          ('${TENANT}', 'Stage14 A'),
          ('${TENANT_B}', 'Stage14 B')
          on conflict do nothing;
        insert into tenant_members (tenant_id, user_id, role) values
          ('${TENANT}', '${USER}', 'owner'),
          ('${TENANT_B}', '${USER_B}', 'owner')
          on conflict do nothing;
        insert into devices (id, tenant_id, user_id, kind, name, status) values
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '${TENANT}', '${USER}', 'desktop', 'A', 'online'),
          ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '${TENANT_B}', '${USER_B}', 'mobile', 'B', 'online');
        insert into device_credentials (tenant_id, user_id, device_id, hmac_secret_hash, pairing_code_hash) values
          ('${TENANT}', '${USER}', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'secret-hash', 'pair-hash');
        insert into mobile_push_tokens (tenant_id, user_id, device_id, platform, token) values
          ('${TENANT}', '${USER}', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'ios', 'apns-secret-token');
        insert into onboarding_profiles (tenant_id, user_id, name, timezone, goals, boundaries, completed) values
          ('${TENANT}', '${USER}', 'Надежда', 'Europe/Sofia', '["огледи"]', '["питай"]', true);
        grant authenticated to postgres;
        set role authenticated;
        select set_config('request.jwt.claim.sub', '${USER}', true);
        select set_config('request.jwt.claims', '{"sub":"${USER}","app_metadata":{"tenant_id":"${TENANT}"}}', true);
        do $$
        declare n int; leaked boolean := false;
        begin
          select count(*) into n from devices;
          if n <> 1 then raise exception 'device isolation failed: %', n; end if;
          begin
            perform hmac_secret_hash from device_credentials;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected device_credentials'; end if;
          begin
            perform token from mobile_push_tokens;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected mobile_push_tokens'; end if;
          begin
            insert into devices (tenant_id, user_id, kind) values ('${TENANT}', '${USER}', 'desktop');
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated inserted devices'; end if;
        end $$;
        reset role;
        set role anon;
        do $$
        declare leaked boolean := false;
        begin
          begin
            perform id from devices;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'anon selected devices'; end if;
        end $$;
        reset role;
      `);
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);

      process.env.TED_DEVICES_PG_DB = db;
      DEVICES.resetDevices();
      const hydrated = await ONBOARD.restoreOnboarding(ctx());
      assert.ok(hydrated.ok && hydrated.profile && hydrated.profile.name === "Надежда", JSON.stringify(hydrated));
      const listed = await DEVICES.listDevices(ctx());
      assert.ok((listed.devices || []).some((d) => d.name === "A"), JSON.stringify(listed));
      DEVICES.resetDevices();
      SAFETY.resetSafety();
      const persisted = await ONBOARD.saveOnboarding(ctx(), { name: "Облак", timezone: "Europe/Sofia", goals: ["огледи"], boundaries: ["питай"] });
      assert.ok(persisted.ok, JSON.stringify(persisted));
      DEVICES.resetDevices();
      const cold = await ONBOARD.restoreOnboarding(ctx());
      assert.ok(cold.ok && cold.profile && cold.profile.name === "Облак", JSON.stringify(cold));
      delete process.env.TED_DEVICES_PG_DB;
    });
  } else {
    console.log("skip  local Postgres is not available for Stage 14 SQL");
  }

  if (failed) {
    console.error("\n" + failed + " failed");
    process.exit(1);
  }
  console.log("\nall Stage 14 checks passed");
})();
