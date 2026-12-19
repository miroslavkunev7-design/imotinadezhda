"use strict";
// Stage 08: persistent Linux box, isolated Xvfb, long-lived browser, takeover, Hobby 12.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
const RT = require(path.join(root, "packages/runtime/index.js"));
const HTTP = require(path.join(root, "api/_sandbox-http.js"));
const GW = require(path.join(root, "packages/tools/gateway.js"));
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

function fetchJson(url, opts) {
  return fetch(url, opts).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
}

process.env.TED_SANDBOX_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "ted-stage08-"));
process.env.TED_SANDBOX_TEST = "1";
process.env.TED_SANDBOX_TEST_SECRET = "stage08-test-secret";
process.env.SANDBOX_SECRET = "stage08-test-secret";
process.env.CLOUD_BROWSER_SECRET = "stage08-cloud-secret";
process.env.TED_SAFETY_TEST = "1";
process.env.TED_SANDBOX_ALLOW_LOCAL_EXEC = "1";
process.env.TED_SANDBOX_PROVIDER = "local";

async function approve(c, tool, args) {
  const first = await SAFETY.guard(c, { tool, args });
  if (first.ok) return null;
  assert.ok(first.approval && first.approval.id, JSON.stringify(first));
  const decided = await SAFETY.decideApproval(c, first.approval.id, "allow");
  assert.ok(decided.ok, JSON.stringify(decided));
  return first.approval.id;
}

async function writeOk(c, rel, content) {
  const approvalId = await approve(c, "sandbox.fs.write", { path: rel, content });
  return RT.SANDBOX.writeFile(c, rel, content, { approvalId });
}

check("Hobby functions stay at 12, no new api/*.js, vercel.json untouched", () => {
  const fns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.strictEqual(fns.length, 12, fns.join(","));
  ["sandbox.js", "browser.js", "takeover.js", "desktop.js", "cloud.js"].forEach((f) => {
    assert.ok(!fns.includes(f), f);
  });
  const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  assert.ok(vercel.functions["api/tools.js"]);
  const tools = fs.readFileSync(path.join(root, "api/tools.js"), "utf8");
  assert.match(tools, /_sandbox-http/);
  const worker = fs.readFileSync(path.join(root, "apps/worker/server.js"), "utf8");
  assert.match(worker, /\/api\/sandbox/);
  assert.match(worker, /\/api\/browser/);
  assert.match(worker, /\/api\/takeover/);
  ["sandbox.js", "desktop.js", "browser.js", "takeover.js"].forEach((f) => {
    assert.ok(fs.existsSync(path.join(root, "packages/runtime", f)), f);
  });
  const sql = fs.readFileSync(path.join(root, "supabase/migrations/0008_ted_dot_stage08_cloud_computer.sql"), "utf8");
  assert.match(sql, /add column if not exists/i);
  assert.match(sql, /sandboxes/);
  assert.match(sql, /browser_sessions/);
  assert.match(sql, /auth\.uid\(\)/);
  assert.match(sql, /revoke all on public\.sandboxes from public/i);
  assert.match(sql, /revoke all on public\.browser_sessions from public/i);
  assert.doesNotMatch(sql, /grant insert/i);
  assert.doesNotMatch(sql, /grant update/i);
  assert.doesNotMatch(sql, /grant delete/i);
  assert.doesNotMatch(sql, /drop table/i);
  assert.ok(fs.existsSync(path.join(root, "apps/ted-desktop/src/components/dot/LiveScreen.jsx")));
  assert.ok(fs.existsSync(path.join(root, "apps/ted-desktop/src/components/dot/TakeoverButton.jsx")));
  assert.ok(fs.existsSync(path.join(root, "mobile/ted/cloud-computer.js")));
  const cloud = fs.readFileSync(path.join(root, "api/_cloud-browser.js"), "utf8");
  assert.match(cloud, /AES-256-GCM|aes-256-gcm/);
});

(async () => {
  await checkAsync("SSRF rejects private IPs, metadata, file:// and credentials", async () => {
    await assert.rejects(() => RT.BROWSER.assertPublicUrl("file:///etc/passwd"));
    await assert.rejects(() => RT.BROWSER.assertPublicUrl("http://127.0.0.1/"));
    await assert.rejects(() => RT.BROWSER.assertPublicUrl("http://169.254.169.254/latest/meta-data"));
    await assert.rejects(() => RT.BROWSER.assertPublicUrl("http://localhost:3000"));
    await assert.rejects(() => RT.BROWSER.assertPublicUrl("https://user:pw@example.com"));
    const blank = await RT.BROWSER.assertPublicUrl("about:blank");
    assert.strictEqual(blank, "about:blank");
  });

  await checkAsync("/workspace files survive restart and cold-start DB reload", async () => {
    RT.resetAll();
    const wrote = await writeOk(ctx(), "notes/hello.txt", "survive-restart");
    assert.ok(wrote.ok, JSON.stringify(wrote));
    const disk = path.join(RT.SANDBOX.workspaceOf(ctx()), "notes/hello.txt");
    assert.strictEqual(fs.readFileSync(disk, "utf8"), "survive-restart");
    RT.SANDBOX.resetRuntime();
    const again = await RT.SANDBOX.readFile(ctx(), "notes/hello.txt");
    assert.ok(again.ok, JSON.stringify(again));
    assert.match(String(again.content), /survive-restart/);
  });

  await checkAsync("path traversal and symlink escape outside /workspace are rejected", async () => {
    await assert.rejects(() => Promise.resolve().then(() => RT.SANDBOX.resolveWorkspacePath(ctx(), "../etc/passwd")));
    await assert.rejects(() => Promise.resolve().then(() => RT.SANDBOX.resolveWorkspacePath(ctx(), "/etc/passwd")));
    const outside = path.join(process.env.TED_SANDBOX_ROOT, "outside.txt");
    fs.writeFileSync(outside, "secret");
    const link = path.join(RT.SANDBOX.workspaceOf(ctx()), "escape");
    try { fs.unlinkSync(link); } catch (e) {}
    fs.symlinkSync(outside, link);
    assert.throws(() => RT.SANDBOX.resolveWorkspacePath(ctx(), "escape"));
    const trav = await RT.SANDBOX.readFile(ctx(), "../../etc/passwd").catch((e) => ({ ok: false, error: e.code || e.message }));
    assert.strictEqual(trav.ok, false);
  });

  await checkAsync("tenant/user isolation on sandbox files", async () => {
    await writeOk(ctx(), "owner.txt", "user-a");
    await writeOk({ tenantId: TENANT, userId: USER_B }, "owner.txt", "user-b");
    const a = await RT.SANDBOX.readFile(ctx(), "owner.txt");
    const b = await RT.SANDBOX.readFile({ tenantId: TENANT, userId: USER_B }, "owner.txt");
    assert.match(String(a.content), /user-a/);
    assert.match(String(b.content), /user-b/);
    const otherTenant = await RT.SANDBOX.readFile({ tenantId: TENANT_B, userId: USER }, "owner.txt");
    assert.strictEqual(otherTenant.ok, false);
  });

  await checkAsync("two agents run on separate Xvfb displays without collision", async () => {
    RT.DESKTOP.resetDesktop();
    const one = await RT.DESKTOP.ensureDisplay(ctx(), "agent-a");
    const two = await RT.DESKTOP.ensureDisplay(ctx(), "agent-b");
    assert.ok(one.ok && two.ok, JSON.stringify({ one, two }));
    assert.notStrictEqual(one.display, two.display);
    const listed = RT.DESKTOP.listDisplays(ctx());
    assert.ok(listed.length >= 2);
    if (one.xvfb) {
      assert.ok(listed.every((d) => d.alive));
    }
  });

  await checkAsync("takeover eval pauses on login/2FA/captcha, signed takeover, handback, resume", async () => {
    process.env.SANDBOX_SECRET = "stage08-test-secret";
    const login = await RT.TAKEOVER.evalTakeover(ctx(), "<form><input type='password' name='password'><button>Вход</button></form>");
    assert.ok(login.paused, JSON.stringify(login));
    assert.strictEqual(login.pause.reason, "login");
    assert.ok(login.takeover_token);
    const verified = RT.TAKEOVER.verifyToken(login.takeover_token, { tenantId: TENANT, userId: USER, kind: "takeover" });
    assert.ok(verified.ok, JSON.stringify(verified));
    const stolen = RT.TAKEOVER.verifyToken(login.takeover_token, { tenantId: TENANT, userId: USER_B, kind: "takeover" });
    assert.strictEqual(stolen.ok, false);
    const attached = await RT.TAKEOVER.attachTakeover(ctx(), login.takeover_token);
    assert.ok(attached.ok, JSON.stringify(attached));
    await RT.BROWSER.setPageContent(ctx(), "<html><body><h1>Готово</h1><p>няма вход</p></body></html>");
    const back = await RT.TAKEOVER.handback(ctx());
    assert.ok(back.ok, JSON.stringify(back));
    assert.strictEqual(back.resumed, true);

    const twofa = await RT.TAKEOVER.evalTakeover(ctx(), "<p>Enter the 2FA verification code</p>");
    assert.strictEqual(twofa.pause.reason, "2fa");
    await RT.BROWSER.setPageContent(ctx(), "<p>captcha recaptcha challenge</p>");
    const cap = await RT.TAKEOVER.inspectAndPause(ctx());
    assert.strictEqual(cap.pause.reason, "captcha");
  });

  await checkAsync("cookies seal with AES-256-GCM and stay compatible with cloud browser", async () => {
    const blob = RT.BROWSER.sealCookies(USER, { url: "https://example.com", cookies: [{ name: "sid", value: "abc" }] });
    assert.ok(blob && blob.startsWith("v1."));
    const open = RT.BROWSER.unsealCookies(USER, blob);
    assert.strictEqual(open.cookies[0].value, "abc");
    const other = RT.BROWSER.unsealCookies(USER_B, blob);
    assert.strictEqual(other, null);
  });

  await checkAsync("production signing has no hardcoded fallback secret", async () => {
    const prev = {
      NODE_ENV: process.env.NODE_ENV,
      SANDBOX_SECRET: process.env.SANDBOX_SECRET,
      TED_SANDBOX_SECRET: process.env.TED_SANDBOX_SECRET,
      CLOUD_BROWSER_SECRET: process.env.CLOUD_BROWSER_SECRET,
      ENCRYPTION_KEY: process.env.ENCRYPTION_KEY,
      TED_OAUTH_SECRET: process.env.TED_OAUTH_SECRET,
      TED_SANDBOX_TEST_SECRET: process.env.TED_SANDBOX_TEST_SECRET
    };
    process.env.NODE_ENV = "production";
    delete process.env.SANDBOX_SECRET;
    delete process.env.TED_SANDBOX_SECRET;
    delete process.env.CLOUD_BROWSER_SECRET;
    delete process.env.ENCRYPTION_KEY;
    delete process.env.TED_OAUTH_SECRET;
    delete process.env.TED_SANDBOX_TEST_SECRET;
    assert.strictEqual(RT.TAKEOVER.signingSecret(), "");
    assert.strictEqual(RT.TAKEOVER.signToken({ kind: "stream", tenantId: TENANT, userId: USER }), null);
    Object.keys(prev).forEach((k) => {
      if (prev[k] == null) delete process.env[k];
      else process.env[k] = prev[k];
    });
    process.env.SANDBOX_SECRET = "stage08-test-secret";
  });

  await checkAsync("HTTP /api/tools sandbox actions and worker routes stay tenant bound", async () => {
    const headers = { "content-type": "application/json", "x-tenant-id": TENANT, "x-user-id": USER };
    const req = {
      method: "POST",
      url: "/api/tools?action=sandbox_fs_write",
      headers,
      body: { tenantId: TENANT, userId: USER, path: "http.txt", content: "via-http", approvalId: await approve(ctx(), "sandbox.fs.write", { path: "http.txt", content: "via-http" }) }
    };
    const httpOut = await new Promise((resolve) => {
      const res = { statusCode: 0, setHeader() {}, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
      HTTP.handle(req, res, { local: true });
    });
    assert.strictEqual(httpOut.status, 200, JSON.stringify(httpOut.json));
    assert.ok(httpOut.json.ok);

    const travReq = {
      method: "POST",
      url: "/api/tools?action=sandbox_fs_read",
      headers,
      body: { tenantId: TENANT, userId: USER, path: "../secret" }
    };
    const trav = await new Promise((resolve) => {
      const res = { statusCode: 0, setHeader() {}, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
      HTTP.handle(travReq, res, { local: true });
    });
    assert.ok(trav.status === 403 || (trav.json && trav.json.ok === false), JSON.stringify(trav));

    const worker = createServer();
    const port = await listen(worker);
    const st = await fetchJson("http://127.0.0.1:" + port + "/api/sandbox?action=sandbox_status", {
      method: "POST", headers, body: JSON.stringify({ tenantId: TENANT, userId: USER })
    });
    assert.ok(st.json && st.json.ok, JSON.stringify(st.json));
    worker.close();
  });

  check("Tool Gateway lists Cloud Computer builtins", () => {
    const tools = GW.discoverTools(ctx(), "sandbox", 80);
    assert.ok(tools.some((t) => t.name === "sandbox.fs.write"), JSON.stringify(tools));
  });

  await checkAsync("statusBox preserves sleeping state", async () => {
    await RT.SANDBOX.wakeBox(ctx());
    const slept = await RT.SANDBOX.sleepBox(ctx());
    assert.strictEqual(slept.sandbox.status, "sleeping");
    const st = await RT.SANDBOX.statusBox(ctx());
    assert.strictEqual(st.sandbox.status, "sleeping");
    await RT.SANDBOX.wakeBox(ctx());
  });

  await checkAsync("agentId path traversal is rejected", async () => {
    const bad = await RT.BROWSER.openBrowser(ctx(), { agentId: "../etc" });
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.error, "invalid_agent_id");
    const headers = { "content-type": "application/json", "x-tenant-id": TENANT, "x-user-id": USER };
    const trav = await new Promise((resolve) => {
      const res = { statusCode: 0, setHeader() {}, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
      HTTP.handle({ method: "POST", url: "/api/tools?action=browser_open", headers, body: { tenantId: TENANT, userId: USER, agentId: "../../tmp" } }, res, { local: true });
    });
    assert.strictEqual(trav.status, 400, JSON.stringify(trav.json));
    assert.strictEqual(trav.json.error, "invalid_agent_id");
  });

  await checkAsync("prod local shell is blocked and host env secrets stay out of sandbox.shell", async () => {
    const prev = { NODE_ENV: process.env.NODE_ENV, ALLOW: process.env.TED_SANDBOX_ALLOW_LOCAL_EXEC, LEAK: process.env.STAGE08_HOST_SECRET };
    process.env.STAGE08_HOST_SECRET = "leak-me-now";
    process.env.NODE_ENV = "production";
    delete process.env.TED_SANDBOX_ALLOW_LOCAL_EXEC;
    const blocked = await RT.SANDBOX.runShell(ctx(), "echo hi");
    assert.strictEqual(blocked.ok, false);
    assert.strictEqual(blocked.error, "sandbox_isolation_required");
    process.env.NODE_ENV = prev.NODE_ENV;
    process.env.TED_SANDBOX_ALLOW_LOCAL_EXEC = "1";
    const approvalId = await approve(ctx(), "sandbox.shell", { command: "printenv STAGE08_HOST_SECRET; printenv PATH" });
    const ran = await RT.SANDBOX.runShell(ctx(), "printenv STAGE08_HOST_SECRET; printenv PATH", { approvalId });
    assert.doesNotMatch(String(ran.stdout || "") + String(ran.stderr || ""), /leak-me-now/);
    if (prev.NODE_ENV == null) delete process.env.NODE_ENV; else process.env.NODE_ENV = prev.NODE_ENV;
    if (prev.ALLOW == null) delete process.env.TED_SANDBOX_ALLOW_LOCAL_EXEC; else process.env.TED_SANDBOX_ALLOW_LOCAL_EXEC = prev.ALLOW;
    if (prev.LEAK == null) delete process.env.STAGE08_HOST_SECRET; else process.env.STAGE08_HOST_SECRET = prev.LEAK;
    process.env.TED_SANDBOX_ALLOW_LOCAL_EXEC = "1";
  });

  await checkAsync("browser_page and takeover_eval return 403 in production", async () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    const headers = { "content-type": "application/json" };
    for (const action of ["browser_page", "takeover_eval"]) {
      const out = await new Promise((resolve) => {
        const res = { statusCode: 0, setHeader() {}, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
        HTTP.handle({ method: "POST", url: "/api/tools?action=" + action, headers, body: { html: "<p>x</p>" } }, res, { local: true, ctx: ctx() });
      });
      assert.strictEqual(out.status, 403, action + " " + JSON.stringify(out.json));
      assert.strictEqual(out.json.error, "forbidden");
    }
    if (prev == null) delete process.env.NODE_ENV; else process.env.NODE_ENV = prev;
  });

  await checkAsync("Vercel worker proxy preserves action and fails closed", async () => {
    const worker = createServer();
    const port = await listen(worker);
    const prev = process.env.TED_RUNTIME_URL;
    process.env.TED_RUNTIME_URL = "http://127.0.0.1:" + port;
    const headers = { "content-type": "application/json", "x-tenant-id": TENANT, "x-user-id": USER };
    const shell = await new Promise((resolve) => {
      const res = { statusCode: 0, setHeader() {}, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
      HTTP.handle({ method: "POST", url: "/api/tools?action=sandbox_shell", headers, body: { tenantId: TENANT, userId: USER, command: "echo proxy-shell" } }, res, {});
    });
    assert.notStrictEqual(shell.json && shell.json.error, "unknown_action", JSON.stringify(shell.json));
    assert.ok(shell.json && (shell.json.error === "approval_required" || shell.json.sandbox == null || shell.json.stdout || shell.json.error === "sandbox_isolation_required" || shell.json.ok === false || shell.json.ok === true), JSON.stringify(shell.json));
    assert.ok(!shell.json.sandbox || shell.json.error, "proxy must not fall through to sandbox_status: " + JSON.stringify(shell.json));
    const goto = await new Promise((resolve) => {
      const res = { statusCode: 0, setHeader() {}, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
      HTTP.handle({ method: "POST", url: "/api/tools?action=browser_goto", headers, body: { tenantId: TENANT, userId: USER, url: "http://127.0.0.1/" } }, res, {});
    });
    assert.ok(goto.json && (goto.json.error === "ssrf" || goto.json.error === "approval_required" || goto.json.ok === false), JSON.stringify(goto.json));
    process.env.TED_RUNTIME_URL = "http://127.0.0.1:1";
    const down = await new Promise((resolve) => {
      const res = { statusCode: 0, setHeader() {}, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s) }); } };
      HTTP.handle({ method: "POST", url: "/api/tools?action=sandbox_status", headers, body: { tenantId: TENANT, userId: USER } }, res, {});
    });
    assert.strictEqual(down.status, 503, JSON.stringify(down.json));
    assert.strictEqual(down.json.error, "worker_unavailable");
    if (prev == null) delete process.env.TED_RUNTIME_URL; else process.env.TED_RUNTIME_URL = prev;
    worker.close();
  });

  await checkAsync("handback works after cold start", async () => {
    await RT.BROWSER.setPageContent(ctx(), "<html><body><h1>Готово</h1></body></html>");
    await RT.TAKEOVER.startTakeover(ctx());
    RT.BROWSER.resetBrowser();
    const back = await RT.TAKEOVER.handback(ctx());
    assert.ok(back.ok, JSON.stringify(back));
  });

  const psql = spawnSync("psql", ["--version"], { encoding: "utf8" });
  if (psql.status === 0) {
    await checkAsync("migration 0008 applies twice, hides secrets, isolates tenant+user", async () => {
      const db = "ted_stage08_cloud";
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
      ["0001_ted_dot_multitenant.sql", "0008_ted_dot_stage08_cloud_computer.sql", "0008_ted_dot_stage08_cloud_computer.sql"].forEach((f) => {
        const out = file(path.join(root, "supabase/migrations", f));
        assert.strictEqual(out.status, 0, f + " " + out.stderr);
      });
      r = run(`
        insert into auth.users(id, email) values
          ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
          ('22222222-2222-4222-8222-222222222222', 'b@example.test')
          on conflict do nothing;
        insert into tenants (id, name) values
          ('${TENANT}', 'Stage08 A'),
          ('${TENANT_B}', 'Stage08 B')
          on conflict do nothing;
        insert into tenant_members (tenant_id, user_id, role) values
          ('${TENANT}', '${USER}', 'owner'),
          ('${TENANT}', '${USER_B}', 'member')
          on conflict do nothing;
        insert into sandboxes (tenant_id, user_id, provider, status) values
          ('${TENANT}', '${USER}', 'local', 'running'),
          ('${TENANT}', '${USER_B}', 'local', 'running');
        insert into browser_sessions (tenant_id, user_id, status, enc_cookies) values
          ('${TENANT}', '${USER}', 'running', 'v1.secret-a'),
          ('${TENANT}', '${USER_B}', 'running', 'v1.secret-b');
        grant authenticated to postgres;
        set role authenticated;
        select set_config('request.jwt.claim.sub', '${USER}', true);
        select set_config('request.jwt.claims', '{"sub":"${USER}","app_metadata":{"tenant_id":"${TENANT}"}}', true);
        do $$
        declare n int; leaked boolean := false;
        begin
          select count(*) into n from sandboxes;
          if n <> 1 then raise exception 'sandbox isolation failed: %', n; end if;
          begin
            perform enc_cookies from browser_sessions;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected enc_cookies'; end if;
          begin
            perform stream_secret_enc from sandboxes;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected stream_secret_enc'; end if;
          begin
            perform takeover_url from browser_sessions;
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated selected takeover_url'; end if;
          begin
            insert into sandboxes (tenant_id, user_id, provider, status) values ('${TENANT}', '${USER}', 'local', 'x');
            leaked := true;
          exception when insufficient_privilege then
            leaked := false;
          end;
          if leaked then raise exception 'authenticated inserted sandboxes'; end if;
        end $$;
        reset role;
      `);
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);

      process.env.TED_SANDBOX_PG_DB = db;
      RT.resetAll();
      fs.rmSync(RT.SANDBOX.workspaceOf(ctx()), { recursive: true, force: true });
      await writeOk(ctx(), "cold.txt", "from-db");
      const snap = RT.SANDBOX.snapshotWorkspace(ctx());
      assert.ok(snap.some((f) => f.path === "cold.txt"));
      RT.SANDBOX.resetRuntime();
      fs.rmSync(RT.SANDBOX.workspaceOf(ctx()), { recursive: true, force: true });
      const cold = await RT.SANDBOX.ensureBox(ctx());
      assert.ok(cold.ok, JSON.stringify(cold));
      const restored = await RT.SANDBOX.readFile(ctx(), "cold.txt");
      assert.ok(restored.ok, JSON.stringify(restored));
      assert.match(String(restored.content), /from-db/);
      delete process.env.TED_SANDBOX_PG_DB;
    });
  } else {
    console.log("skip  local Postgres is not available for Stage 08 SQL");
  }

  RT.resetAll();
  if (failed) {
    console.error("\n" + failed + " failed");
    process.exit(1);
  }
  console.log("\nStage 08 cloud computer checks passed");
})();
