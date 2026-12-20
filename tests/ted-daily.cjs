"use strict";

// No network, model, browser, real credentials or database are used here.
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {DEFAULT_TENANT_ID} = require("../api/_tenant-auth.js");
const {createDaily} = require("../api/_ted-daily.js");
const owner = {tenantId: DEFAULT_TENANT_ID, userId: "11000000-0000-0000-0000-000000000001", token: "private-crm-token"};
const other = {...owner, userId: "11000000-0000-0000-0000-000000000002"};
const away = {...owner, tenantId: "11000000-0000-0000-0000-000000000003"};
const url = "https://example.org/offers?q=house";

function harness() {
  let time = Date.parse("2026-12-20T05:00:00Z");
  const rows = new Map(), scans = [], employees = new Set([owner.userId, other.userId]);
  const mock = {
    scans, rows, employees, member: true,
    nextDay: () => {time += 86400000;},
    read: async input => ({url: input.url, status: "ok", text: "ВХОД  Нови   имоти\n confidential website content", restored: true})
  };
  const reply = (data, status = 200) => ({ok: status === 200, status, json: async () => structuredClone(data)});
  async function fakeFetch(address, init) {
    const {pathname, searchParams: q} = new URL(address);
    assert.equal(init.headers.Authorization, "Bearer offline-test");
    const uid = q.get("user_id")?.slice(3);
    if (pathname === "/rest/v1/nd_staff") return reply(employees.has(uid) ? [{user_id: uid}] : []);
    if (pathname === "/rest/v1/tenant_members") return reply(mock.member && q.get("tenant_id") === "eq." + away.tenantId ? [{user_id: uid, tenant_id: away.tenantId}] : []);
    assert.equal(pathname, "/rest/v1/nd_secrets");
    const data = init.body && JSON.parse(init.body);
    if (init.method === "GET") {
      const prefix = q.get("key").slice(5, -1);
      const due = q.get("value->>due")?.slice(4);
      return reply([...rows.values()].filter(r => r.key.startsWith(prefix) && (!due || r.value.active && r.value.due <= due)));
    }
    if (init.method === "POST") {
      if (rows.has(data.key)) return reply([], 409);
      rows.set(data.key, data);
      return reply([data]);
    }
    const key = q.get("key").slice(3), row = rows.get(key);
    if (!row || q.get("value->>version") !== "eq." + row.value.version) return reply([]);
    if (init.method === "DELETE") {rows.delete(key); return reply([row]);}
    assert.equal(init.method, "PATCH");
    rows.set(key, {key, ...data});
    return reply([rows.get(key)]);
  }
  const service = createDaily({
    fetch: fakeFetch, now: () => time, serviceKey: "offline-test", secret: "mock-profiles",
    checkSite: async input => {scans.push(input); return mock.read(input);}
  });
  const call = (action, data = {}, user = owner) => service.dispatch(user, {action: "daily_" + action, ...data});
  return Object.assign(mock, {call, tick: service.tick, add: (goal = "", page = url, user = owner) => call("create", {url: page, goal}, user)});
}

test("CRM identity is mandatory and a different user or tenant cannot see, change or run another task", async () => {
  const h = harness();
  assert.equal((await h.call("list", {}, {...owner, token: null})).ok, false);
  assert.equal((await h.call("list", {}, {...owner, tenantId: "*"})).ok, false);
  const {id} = (await h.add()).items[0];
  for (const ctx of [other, away]) {
    assert.deepEqual((await h.call("list", {}, ctx)).items, []);
    for (const action of ["delete", "pause", "run"]) assert.equal((await h.call(action, {id}, ctx)).ok, false);
  }
  assert.equal(h.scans.length, 0);
  assert.equal(h.rows.size, 1);
});

test("reject risky targets, encoded credentials, mutating endpoints and secrets before persistence", async () => {
  const h = harness();
  for (const page of ["file:///etc/hosts", "http://example.org", "https://user:pw@example.org", "https://example.org:8080",
    "https://localhost", "https://127.1", "https://[::1]", "https://metadata.google.internal", "https://example.org/#password=p",
    "https://example.org/?%74oken=xyz", "https://example.org/?ticket=1234", "https://example.org/?q=pass%77ord%3Dp",
    "https://example.org/?action=delete", "https://example.org/log-out", "https://example.org/%2564elete"]) {
    assert.equal((await h.add("", page)).ok, false, page);
  }
  for (const phrase of ["password=test", "bearer abc", "x".repeat(141)]) assert.equal((await h.add(phrase)).ok, false);
  assert.equal(h.rows.size, 0);
});

test("literal Bulgarian phrase match, no login inference from text, no page/goal/credential leaks", async () => {
  const h = harness();
  const {id} = (await h.add("нови имоти")).items[0];
  assert.equal((await h.add("НОВИ имоти")).ok, false);
  const [result] = (await h.call("run", {id})).items;
  assert.equal(result.lastStatus, "match");
  assert.equal(result.restored, true);
  assert.equal(result.lastAt, "2026-12-20T05:00:00.000Z");
  assert.deepEqual(h.scans, [{tenantId: owner.tenantId, userId: owner.userId, url}]);
  assert.doesNotMatch(JSON.stringify([...h.rows]), /confidential|нови имоти|example\.org|private-crm-token|offline-test/);
  h.read = async () => ({status: "ok", url, text: "Само автомобили", truncated: true});
  const [missing] = (await h.call("run", {id})).items;
  assert.equal(missing.lastStatus, "missing");
  assert.match(missing.summary, /100 000/);
});

test("change tracking survives login, empty responses, cross-origin redirects and failed scans", async () => {
  const h = harness();
  const {id} = (await h.add()).items[0];
  const run = async () => (await h.call("run", {id})).items[0].lastStatus;
  assert.equal(await run(), "baseline");
  assert.equal(await run(), "unchanged");
  for (const page of [{status: "login", url}, {status: "ok", text: "", url}, {status: "ok", text: "data", url: "https://other.example/"}]) {
    h.read = async () => page;
    assert.equal(await run(), page.status === "login" ? "login" : "unavailable");
  }
  h.read = async () => {throw Error("private browser error");};
  assert.equal(await run(), "unavailable");
  h.read = async () => ({url, status: "ok", text: "different page"});
  assert.equal(await run(), "changed");
  assert.equal(await run(), "unchanged");
});

test("simultaneous cron invocations open once, with bounded parallelism, then only next day", async () => {
  const h = harness();
  for (let i=0; i<5; i++) assert.equal((await h.add("test " + i)).ok, true);
  assert.equal((await h.add("six")).ok, false);
  let parallel = 0, peak = 0;
  h.read = async () => {
    peak = Math.max(peak, ++parallel);
    await new Promise(resolve => setImmediate(resolve));
    --parallel;
    return {url, text: "test", status: "ok"};
  };
  const [a, b] = await Promise.all([h.tick(), h.tick()]);
  assert.equal(a.checked + b.checked, 5);
  assert.equal(h.scans.length, 5);
  assert.equal((await h.tick()).checked, 0);
  h.nextDay();
  peak = 0;
  assert.equal((await h.tick()).checked, 5);
  assert.equal(peak, 2);
});

test("removed staff and revoked tenant membership cannot trigger background sessions", async () => {
  const h = harness();
  await h.add();
  await h.add("", url, {...away, userId: other.userId});
  h.employees.delete(owner.userId);
  h.member = false;
  assert.equal((await h.tick()).skipped, 2);
  assert.equal(h.scans.length, 0);
  for (const row of h.rows.values()) assert.equal(row.value.active, false);
});

test("pause, resume and delete during execution invalidate stale writes", async () => {
  const h = harness();
  const {id} = (await h.add()).items[0];
  assert.equal((await h.call("pause", {id})).items[0].active, false);
  assert.equal((await h.tick()).checked, 0);
  assert.equal((await h.call("run", {id})).ok, false);
  assert.equal((await h.call("resume", {id})).items[0].active, true);
  const started = Promise.withResolvers(), end = Promise.withResolvers();
  h.read = async () => {started.resolve(); return end.promise;};
  const running = h.tick();
  await started.promise;
  assert.equal((await h.call("list")).items[0].lastStatus, "running");
  assert.equal((await h.call("run", {id})).ok, false);
  assert.deepEqual((await h.call("delete", {id})).items, []);
  const next = (await h.add("replacement")).items[0];
  assert.notEqual(next.id, id);
  end.resolve({url, status: "ok", text: "outdated"});
  await running;
  assert.deepEqual((await h.call("list")).items, [next]);
  assert.equal(h.scans.length, 1);
});
