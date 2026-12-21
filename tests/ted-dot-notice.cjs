"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const code = fs.readFileSync(path.resolve(__dirname, "../api/_dot-notice.js"), "utf8");
const ticket = "d7f0cce3-b8bd-498a-bc4b-a9c0fc98521c";
const owner = "7b6ac8ed-9b49-4809-8c38-02289a65ce1b";
const other = "358a83f0-066f-4dc5-b9c3-9cbed298f369";
const job = {owner, id: "50b55dcd-2790-417b-85a9-dc9129170bfa", day: "2026-12-20", dry: false};
const claim = "nd_dot_notice_claim", finish = "nd_dot_notice_finish";

function setup({lease = job, saved = true, env = {}, fail, result = {ok: 2, devices: 3, gone: 1}} = {}) {
  const calls = [], pushes = [], logs = [], unit = {};
  const config = {VAPID_PUBLIC_KEY: "test-public", VAPID_PRIVATE_KEY: "test-private", ...env};
  let used = false, pushImports = 0, tags = 0;
  const record = (...args) => logs.push(args);
  vm.runInNewContext(code, {
    module: unit, process: {env: config}, AbortSignal,
    console: {log: record, warn: record, error: record, info: record},
    require(name) {
      if (name === "./_supabase-env.js") return {
        serviceRole: () => fail === "key" ? "" : "test-server", url: () => "https://storage.invalid"
      };
      if (name === "node:crypto") return {randomUUID: () => "opaque-" + (++tags)};
      if (name !== "./push.js") throw Error("unexpected import");
      pushImports++;
      return {pushTo: async (ids, payload) => {
        pushes.push(JSON.parse(JSON.stringify({ids, payload})));
        if (fail === "push") throw Error("test-private device secret");
        return result;
      }};
    },
    fetch: async (url, opts) => {
      const name = url.split("/").pop();
      calls.push({url, name, opts, data: JSON.parse(opts.body)});
      if (name === fail) return {ok: false, json: async () => ({error: "test-server secret"})};
      if (fail === "network") throw Error("test-server secret");
      if (name !== claim && name !== finish) throw Error("unexpected endpoint");
      const value = name === finish ? saved : used ? null : lease;
      if (name === claim) used = true;
      return {ok: true, json: async () => value};
    }
  });
  async function call(overrides = {}) {
    const req = {
      method: "POST", headers: {authorization: "Bearer " + ticket},
      body: {owner: other, prompt: "private input", title: "private title", dry: false, p_ticket: other},
      query: {owner: other, ticket: other, dry: "true"}, ...overrides
    };
    const headers = {}, responses = [];
    const res = {setHeader(k, v) { headers[k] = v; }, end(body) { responses.push(body); }};
    await unit.exports(req, res);
    assert.deepEqual(responses, [undefined]);
    assert.deepEqual(headers, {"Cache-Control": "private, no-store"});
    assert.deepEqual(logs, []);
    return res.statusCode;
  }
  function completed(status, count = 0) {
    assert.deepEqual(calls.map(x => x.name), [claim, finish]);
    assert.deepEqual(calls[0].data, {p_ticket: ticket});
    assert.deepEqual(calls[1].data, {p_ticket: ticket, p_status: status, p_count: count});
  }
  return {call, calls, pushes, completed, imports: () => pushImports};
}

test("POST requires a UUID bearer ticket, never a CRM session, query or body credential", async () => {
  const t = setup();
  assert.equal(await t.call({method: "GET"}), 405);
  for (const authorization of [undefined, "", "Bearer crm.session.jwt", ticket, "Bearer " + ticket + " extra", ["Bearer " + ticket]])
    assert.equal(await t.call({headers: {authorization}}), 401);
  assert.equal(t.calls.length, 0);
  assert.equal(t.imports(), 0);
});

test("only the claimed owner receives a generic notification and concurrent replay is rejected", async () => {
  const t = setup({lease: {...job, title: "secret title", prompt: "secret prompt", name: "secret name"}});
  const codes = await Promise.all([t.call(), t.call()]);
  assert.deepEqual(codes.sort(), [204, 404]);
  assert.deepEqual(t.pushes, [{ids: [owner], payload: {
    title: "Тед · Лични задачи", body: "Има нов резултат в личния ти график.",
    url: "/mobile/crm/crm-nachalo.html#ted-agenda", tag: "ted-daily-opaque-1"
  }}]);
  assert.deepEqual(t.calls.map(c => c.name), [claim, claim, finish]);
  for (const {url, name, opts, data} of t.calls) {
    assert.equal(url, "https://storage.invalid/rest/v1/rpc/" + name);
    assert.equal(opts.method, "POST");
    assert.equal(opts.cache, "no-store");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.headers.apikey, "test-server");
    assert.equal(opts.headers.Authorization, "Bearer test-server");
    assert.deepEqual(data, name === claim ? {p_ticket: ticket} : {p_ticket: ticket, p_status: "sent", p_count: 2});
  }
});

test("dry runs only check both VAPID keys and unconfigured live runs never send", async () => {
  for (const dry of [true, false]) {
    for (const env of [{VAPID_PRIVATE_KEY: ""}, {VAPID_PUBLIC_KEY: "  "}, ...(dry ? [{}] : [])]) {
      const t = setup({lease: {...job, dry}, env});
      assert.equal(await t.call(), 204);
      assert.equal(t.imports(), 0);
      t.completed(Object.keys(env).length ? "unconfigured" : "dry");
    }
  }
});

test("the complete legacy VAPID pair works only on the CRM deployment", async () => {
  const legacy = {VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "",
    IMNAD_LEGACY_VAPID_PUBLIC_KEY: "legacy-public", IMNAD_LEGACY_VAPID_PRIVATE_KEY: "legacy-private"};
  for (const dry of [true, false]) {
    const crm = setup({lease: {...job, dry}, env: {...legacy, ND_CRM_USE_SITE_CONFIG: "1"}});
    assert.equal(await crm.call(), 204);
    assert.equal(crm.pushes.length, dry ? 0 : 1);
    crm.completed(dry ? "dry" : "sent", dry ? 0 : 2);
    const separate = setup({lease: {...job, dry}, env: legacy});
    assert.equal(await separate.call(), 204);
    separate.completed("unconfigured");
    assert.equal(separate.imports(), 0);
  }
});

test("a primary key and a complementary legacy key never form a pair", async () => {
  for (const partial of [
    {VAPID_PUBLIC_KEY: "", IMNAD_LEGACY_VAPID_PUBLIC_KEY: "legacy-public"},
    {VAPID_PRIVATE_KEY: "", IMNAD_LEGACY_VAPID_PRIVATE_KEY: "legacy-private"}
  ]) {
    const t = setup({env: {...partial, ND_CRM_USE_SITE_CONFIG: "1"}});
    assert.equal(await t.call(), 204);
    t.completed("unconfigured");
    assert.equal(t.imports(), 0);
  }
});

test("no subscription, expired subscriptions and delivery failures save only status and count", async () => {
  for (const [result, status] of [
    [{ok: 0, devices: 0}, "unavailable"], [{ok: 0, devices: 2, gone: 2}, "unavailable"],
    [{ok: 0, devices: 1, gone: 0}, "failed"], [{ok: "secret"}, "failed"]
  ]) {
    const t = setup({result});
    assert.equal(await t.call(), 204);
    t.completed(status);
  }
  const rejected = setup({fail: "push"});
  assert.equal(await rejected.call(), 204);
  rejected.completed("failed");
  assert.equal(await rejected.call(), 404);
  assert.equal(rejected.pushes.length, 1);
});

test("missing and malformed claims cannot select another recipient or default to live delivery", async () => {
  for (const lease of [null, {...job, owner: [owner, other]}, {...job, dry: "false"}, {...job, id: null}, {...job, day: null}]) {
    const t = setup({lease});
    assert.equal(await t.call(), lease === null ? 404 : 503);
    assert.equal(t.imports(), 0);
    assert.equal(t.calls.length, 1);
  }
});

test("storage failures stay private, failed or stale finish never causes a second push", async () => {
  for (const fail of ["key", "network", claim]) {
    const t = setup({fail});
    assert.equal(await t.call(), 503);
    assert.equal(t.imports(), 0);
  }
  for (const options of [{fail: finish}, {saved: false}, {saved: null}]) {
    const t = setup(options);
    assert.equal(await t.call(), options.saved === false ? 409 : 503);
    t.completed("sent", 2);
    assert.equal(await t.call(), 404);
    assert.equal(t.pushes.length, 1);
  }
});
