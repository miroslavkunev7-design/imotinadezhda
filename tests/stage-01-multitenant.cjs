"use strict";
// Stage 01 checks: tenant resolution, isolation SQL, no client n8n/service-role leaks, migration shape.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

function walk(dir, acc) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, acc);
    else acc.push(p);
  }
  return acc;
}

let failed = 0;
function check(name, fn) {
  try { fn(); console.log("ok  " + name); }
  catch (e) { failed++; console.error("not ok  " + name + "\n    " + (e && e.stack || e)); }
}

check("42 tables in the Stage 01 migration", () => {
  const sql = read("supabase/migrations/0001_ted_dot_multitenant.sql");
  const tables = [...sql.matchAll(/create table if not exists (\w+)/g)].map((m) => m[1]);
  assert.strictEqual(tables.length, 42);
  assert.ok(tables.includes("tenants") && tables.includes("vault_items") && tables.includes("memories"));
  assert.match(sql, /embedding vector\(1536\)/);
  assert.match(sql, /idx_memories_hnsw/);
  assert.match(sql, /idx_memories_gin/);
  assert.match(sql, /Имоти Надежда/);
  assert.match(sql, /to authenticated/);
  assert.doesNotMatch(sql, /auth\.role\(\)/);
  assert.doesNotMatch(sql, /user_metadata/);
  assert.match(sql, /app_metadata/);
  assert.match(sql, /kms_ciphertext/);
  assert.match(sql, /custom_access_token_hook/);
  assert.match(sql, /alter table public\.profiles add column if not exists tenant_id/i);
  assert.match(sql, /alter table public\.tasks add column if not exists tenant_id/i);
  assert.match(sql, /update public\.profiles set tenant_id = '7e0d4a11-0d01-4e0d-8ade-000000000001' where tenant_id is null/i);
  assert.match(sql, /update public\.tasks set tenant_id = '7e0d4a11-0d01-4e0d-8ade-000000000001' where tenant_id is null/i);
  const enables = [...sql.matchAll(/alter table public\.(\w+) enable row level security/g)].map((m) => m[1]);
  assert.strictEqual(new Set(enables).size, 42);
});

check("Hobby function count stays at 12 and vercel.json is unchanged in shape", () => {
  const fns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.ok(fns.length <= 12, "serverless functions: " + fns.join(","));
  assert.strictEqual(fns.length, 12);
  const vercel = JSON.parse(read("vercel.json"));
  assert.ok(vercel.rewrites && vercel.functions);
});

check("client JS has no n8n webhook URLs and no service role key", () => {
  const files = [
    "mobile/ash.js",
    ...walk(path.join(root, "mobile"), []).filter((p) => p.endsWith(".js") && !p.includes("/vendor/") && !p.includes("/ted/assets/"))
  ];
  const seen = new Set();
  for (const file of files) {
    if (seen.has(file)) continue;
    seen.add(file);
    const src = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(src, /imotinadezhda\.app\.n8n\.cloud\/webhook/, file);
    assert.doesNotMatch(src, /SUPABASE_SERVICE_ROLE_KEY/, file);
    assert.doesNotMatch(src, /service_role/, file);
  }
  const ash = read("mobile/ash.js");
  assert.doesNotMatch(ash, /hyvwfsmjbaynozceookv\.supabase\.co/);
  assert.doesNotMatch(ash, /sb_publishable_/);
  assert.match(ash, /action: "n8n_chat"/);
  assert.match(ash, /action: "chat_history"/);
  assert.match(ash, /public_config/);
});

check("api modules read Supabase from env helper, not hardcoded constants", () => {
  const helper = read("api/_supabase-env.js");
  assert.match(helper, /SUPABASE_URL/);
  assert.match(helper, /SUPABASE_ANON_KEY/);
  assert.match(helper, /SUPABASE_SERVICE_ROLE_KEY/);
  const assistant = read("api/assistant.js");
  assert.match(assistant, /_tenant-auth/);
  assert.match(assistant, /public_config/);
  assert.doesNotMatch(assistant, /search_listings/);
  assert.doesNotMatch(assistant, /посетител/);
  const env = require(path.join(root, "api/_supabase-env.js"));
  assert.ok(env.url().startsWith("https://"));
  assert.ok(env.anon());
  assert.strictEqual(typeof env.serviceRole(), "string");
  const pub = env.publicConfig();
  assert.ok(pub.url && pub.anonKey);
  assert.ok(!JSON.stringify(pub).toLowerCase().includes("service"));
});

async function tenantResolveTests() {
  const TENANT = require(path.join(root, "api/_tenant-auth.js"));
  const orig = global.fetch;
  const json = (o, s) => ({ ok: (s || 200) < 400, status: s || 200, json: async () => o });
  try {
    global.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/auth/v1/user")) return json({ id: "user-1", email: "a@b.c" });
      if (u.includes("nd_is_staff")) return json(true);
      if (u.includes("tenant_members")) return json([]);
      return json({}, 404);
    };
    const staff = await TENANT.resolve("staff-token");
    assert.ok(staff && staff.user.id === "user-1");
    assert.strictEqual(staff.tenantId, TENANT.DEFAULT_TENANT_ID);
    assert.strictEqual(staff.role, "member");

    global.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/auth/v1/user")) return json({ id: "user-2" });
      if (u.includes("nd_is_staff")) return json(false);
      if (u.includes("tenant_members")) return json([{ tenant_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", role: "owner" }]);
      return json({}, 404);
    };
    const owner = await TENANT.resolve("owner-token");
    assert.strictEqual(owner.tenantId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    assert.strictEqual(owner.role, "owner");

    global.fetch = async (url) => {
      const u = String(url);
      if (u.includes("/auth/v1/user")) return json({}, 401);
      return json(false);
    };
    assert.strictEqual(await TENANT.resolve("bad"), null);
    assert.strictEqual(await TENANT.resolve(""), null);

    const payload = Buffer.from(JSON.stringify({ app_metadata: { tenant_id: "7e0d4a11-0d01-4e0d-8ade-000000000001" }, user_metadata: { tenant_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" } })).toString("base64url");
    assert.strictEqual(TENANT.tenantFromJwt("x." + payload + ".y"), "7e0d4a11-0d01-4e0d-8ade-000000000001");
    console.log("ok  tenant resolution defaults staff to Имоти Надежда and ignores user_metadata");
  } catch (e) {
    failed++;
    console.error("not ok  tenant resolution\n    " + (e && e.stack || e));
  } finally {
    global.fetch = orig;
  }
}

function sqlTests() {
  const psql = spawnSync("psql", ["--version"], { encoding: "utf8" });
  if (psql.status !== 0) {
    console.log("skip  local Postgres is not available");
    return;
  }
  const db = "ted_stage01";
  const admin = ["sudo", "-u", "postgres", "psql", "-v", "ON_ERROR_STOP=1"];
  spawnSync("sudo", ["-u", "postgres", "psql", "-c", "DROP DATABASE IF EXISTS " + db], { encoding: "utf8" });
  const created = spawnSync("sudo", ["-u", "postgres", "psql", "-c", "CREATE DATABASE " + db], { encoding: "utf8" });
  if (created.status !== 0) {
    failed++;
    console.error("not ok  create local database\n    " + created.stderr);
    return;
  }
  const setup = `
    create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key, email text);
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create or replace function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
    $$;
    create table if not exists public.nd_staff (user_id uuid primary key, role text);
  `;
  const run = (sql) => spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
  const file = (p) => spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1"], { encoding: "utf8", input: fs.readFileSync(p, "utf8") });
  let r = run(setup);
  if (r.status !== 0) { failed++; console.error("not ok  auth stubs\n    " + r.stderr); return; }
  const mig = path.join(root, "supabase/migrations/0001_ted_dot_multitenant.sql");
  r = file(mig);
  if (r.status !== 0) { failed++; console.error("not ok  apply migration\n    " + r.stderr + r.stdout); return; }
  r = file(mig);
  if (r.status !== 0) { failed++; console.error("not ok  re-apply migration (idempotent)\n    " + r.stderr + r.stdout); return; }
  console.log("ok  migration applies twice");

  const iso = `
    insert into auth.users(id, email) values
      ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
      ('22222222-2222-4222-8222-222222222222', 'b@example.test')
    on conflict do nothing;
    select public.bootstrap_new_tenant('11111111-1111-4111-8111-111111111111', 'Tenant A');
    select public.bootstrap_new_tenant('22222222-2222-4222-8222-222222222222', 'Tenant B');
    insert into conversations (tenant_id, user_id, title, channel)
      select tenant_id, user_id, 'chat', 'ted' from tenant_members
      where role = 'owner' and user_id in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222');
    do $$
    declare
      a_tid uuid; b_tid uuid; seen int; cipher_ok boolean := false;
    begin
      select tenant_id into a_tid from tenant_members where user_id = '11111111-1111-4111-8111-111111111111' and role = 'owner';
      select tenant_id into b_tid from tenant_members where user_id = '22222222-2222-4222-8222-222222222222' and role = 'owner';
      insert into vault_items (tenant_id, user_id, kind, label, kms_ciphertext)
        values (a_tid, '11111111-1111-4111-8111-111111111111', 'secret', 'a', '\\x00');
      grant authenticated to postgres;
      set role authenticated;
      perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
      perform set_config('request.jwt.claims', json_build_object('sub','11111111-1111-4111-8111-111111111111','role','authenticated','app_metadata', json_build_object('tenant_id', a_tid))::text, true);
      select count(*) into seen from conversations;
      if seen <> 1 then raise exception 'tenant A saw % conversations', seen; end if;
      begin
        perform kms_ciphertext from vault_items;
        cipher_ok := true;
      exception when insufficient_privilege then
        cipher_ok := false;
      end;
      if cipher_ok then raise exception 'authenticated role read vault_items.kms_ciphertext'; end if;
      reset role;
    end $$;
  `;
  r = run(iso);
  if (r.status !== 0) { failed++; console.error("not ok  tenant isolation / vault secrecy\n    " + r.stderr + r.stdout); return; }
  console.log("ok  tenant A cannot see tenant B rows; vault ciphertext stays hidden");
}

function legacyCrmSqlTests() {
  const psql = spawnSync("psql", ["--version"], { encoding: "utf8" });
  if (psql.status !== 0) {
    console.log("skip  local Postgres is not available for legacy CRM tables");
    return;
  }
  const db = "ted_stage01_legacy";
  spawnSync("sudo", ["-u", "postgres", "psql", "-c", "DROP DATABASE IF EXISTS " + db], { encoding: "utf8" });
  const created = spawnSync("sudo", ["-u", "postgres", "psql", "-c", "CREATE DATABASE " + db], { encoding: "utf8" });
  if (created.status !== 0) {
    failed++;
    console.error("not ok  create legacy CRM database\n    " + created.stderr);
    return;
  }
  const run = (sql) => spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
  const file = (p) => spawnSync("sudo", ["-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1"], { encoding: "utf8", input: fs.readFileSync(p, "utf8") });
  const setup = `
    create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key, email text);
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create or replace function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
    $$;
    create table if not exists public.nd_staff (user_id uuid primary key, role text);
    create table public.profiles (
      id uuid primary key,
      full_name text,
      avatar_url text,
      phone text,
      created_at timestamptz,
      updated_at timestamptz,
      crm_background_url text,
      crm_theme jsonb
    );
    create table public.tasks (
      id uuid primary key,
      title text,
      description text,
      due_at timestamptz,
      status text,
      priority text,
      assignee_id uuid,
      client_id uuid,
      property_id uuid,
      created_by uuid,
      created_at timestamptz,
      updated_at timestamptz
    );
    alter table public.profiles enable row level security;
    alter table public.tasks enable row level security;
    create policy crm_profiles_own on public.profiles
      for select to authenticated
      using (id = (select auth.uid()));
    create policy crm_tasks_assignee on public.tasks
      for select to authenticated
      using (assignee_id = (select auth.uid()) or created_by = (select auth.uid()));
    grant select, insert, update, delete on public.profiles to authenticated;
    grant select, insert, update, delete on public.tasks to authenticated;
    insert into auth.users(id, email) values
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'crm@example.test'),
      ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'other@example.test');
    insert into public.nd_staff(user_id, role) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin');
    insert into public.profiles(id, full_name, avatar_url, phone, created_at, updated_at, crm_background_url, crm_theme)
    values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'Надежда CRM',
      'https://example.test/avatar.png',
      '0888123456',
      '2026-01-02 03:04:05+00',
      '2026-01-03 03:04:05+00',
      'https://example.test/crm-bg.png',
      '{"mode":"dark","accent":"gold"}'::jsonb
    );
    insert into public.tasks(id, title, description, due_at, status, priority, assignee_id, client_id, property_id, created_by, created_at, updated_at)
    values (
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'Оглед център',
      'CRM задача без tenant_id',
      '2026-02-01 10:00:00+00',
      'open',
      'high',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '2026-01-04 03:04:05+00',
      '2026-01-05 03:04:05+00'
    );
  `;
  let r = run(setup);
  if (r.status !== 0) { failed++; console.error("not ok  legacy CRM table setup\n    " + r.stderr + r.stdout); return; }
  const mig = path.join(root, "supabase/migrations/0001_ted_dot_multitenant.sql");
  r = file(mig);
  if (r.status !== 0) { failed++; console.error("not ok  apply migration on legacy CRM tables\n    " + r.stderr + r.stdout); return; }
  r = file(mig);
  if (r.status !== 0) { failed++; console.error("not ok  re-apply migration on legacy CRM tables\n    " + r.stderr + r.stdout); return; }

  const verify = `
    do $$
    declare
      profile_ok boolean;
      task_ok boolean;
      crm_policy int;
      seen_profiles int;
      seen_tasks int;
      other_tid uuid;
    begin
      select
        full_name = 'Надежда CRM'
        and avatar_url = 'https://example.test/avatar.png'
        and phone = '0888123456'
        and crm_background_url = 'https://example.test/crm-bg.png'
        and crm_theme = '{"mode":"dark","accent":"gold"}'::jsonb
        and tenant_id = '7e0d4a11-0d01-4e0d-8ade-000000000001'
        and user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      into profile_ok
      from public.profiles
      where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      if profile_ok is not true then
        raise exception 'legacy CRM profile row was changed or missing tenant_id';
      end if;

      select
        title = 'Оглед център'
        and description = 'CRM задача без tenant_id'
        and due_at = '2026-02-01 10:00:00+00'
        and status = 'open'
        and priority = 'high'
        and assignee_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        and client_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
        and property_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
        and created_by = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        and tenant_id = '7e0d4a11-0d01-4e0d-8ade-000000000001'
      into task_ok
      from public.tasks
      where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      if task_ok is not true then
        raise exception 'legacy CRM task row was changed or missing tenant_id';
      end if;

      select count(*) into crm_policy
      from pg_policies
      where schemaname = 'public'
        and policyname in ('crm_profiles_own', 'crm_tasks_assignee');
      if crm_policy <> 2 then
        raise exception 'existing CRM RLS policies were dropped';
      end if;

      insert into public.tenant_members (tenant_id, user_id, role)
      values ('7e0d4a11-0d01-4e0d-8ade-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin')
      on conflict (tenant_id, user_id) do nothing;

      other_tid := public.bootstrap_new_tenant('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Other Tenant');
      insert into public.tasks (id, tenant_id, user_id, title, status)
      values ('ffffffff-ffff-4fff-8fff-ffffffffffff', other_tid, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Other tenant task', 'todo');

      grant authenticated to postgres;
      set role authenticated;
      perform set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
      perform set_config(
        'request.jwt.claims',
        json_build_object(
          'sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          'role','authenticated',
          'app_metadata', json_build_object('tenant_id', '7e0d4a11-0d01-4e0d-8ade-000000000001')
        )::text,
        true
      );
      select count(*) into seen_profiles from public.profiles;
      select count(*) into seen_tasks from public.tasks;
      if seen_profiles <> 1 then raise exception 'default tenant saw % profiles', seen_profiles; end if;
      if seen_tasks <> 1 then raise exception 'default tenant saw % tasks', seen_tasks; end if;
      reset role;

      set role authenticated;
      perform set_config('request.jwt.claim.sub', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', true);
      perform set_config(
        'request.jwt.claims',
        json_build_object(
          'sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          'role','authenticated',
          'app_metadata', json_build_object('tenant_id', other_tid)
        )::text,
        true
      );
      select count(*) into seen_profiles from public.profiles
        where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      select count(*) into seen_tasks from public.tasks
        where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      if seen_profiles <> 0 then raise exception 'other tenant saw the CRM profile'; end if;
      if seen_tasks <> 0 then raise exception 'other tenant saw the CRM task'; end if;
      reset role;
    end $$;
  `;
  r = run(verify);
  if (r.status !== 0) { failed++; console.error("not ok  legacy CRM compatibility / RLS\n    " + r.stderr + r.stdout); return; }
  console.log("ok  legacy CRM profiles/tasks survive migration twice, keep rows, and stay tenant-isolated");
}

(async () => {
  await tenantResolveTests();
  sqlTests();
  legacyCrmSqlTests();
  if (failed) {
    console.error(failed + " check(s) failed");
    process.exit(1);
  }
  console.log("stage 01 checks passed");
})();
