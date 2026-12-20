"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.resolve(__dirname, "../api/push.js"), "utf8");

const primary = {
  VAPID_PUBLIC_KEY: " public-a ", VAPID_PRIVATE_KEY: " private-a ",
  VAPID_SUBJECT: "mailto:primary@example.invalid"
};
const legacy = {
  IMNAD_LEGACY_VAPID_PUBLIC_KEY: " public-b ", IMNAD_LEGACY_VAPID_PRIVATE_KEY: " private-b ",
  IMNAD_LEGACY_VAPID_SUBJECT: "mailto:older@example.invalid"
};
const crm = {ND_CRM_USE_SITE_CONFIG: "1"};
const owner = "7b6ac8ed-9b49-4809-8c38-02289a65ce1b";
const other = "358a83f0-066f-4dc5-b9c3-9cbed298f369";
const rows = [owner, other].map((user_id, i) => ({
  user_id, id: "sub-" + i, endpoint: "https://device.invalid/" + i,
  keys: {auth: "auth-" + i, p256dh: "key-" + i}
}));
const message = {title: "Тед · Лични задачи", body: "Има нов резултат в личния ти график.",
  url: "/mobile/crm/crm-nachalo.html#ted-daily", tag: "ted-daily-test"};
const copy = value => JSON.parse(JSON.stringify(value));

function setup(env, subscriptions = rows) {
  const mod = {}, keys = [], requests = [], sent = [];
  const mocks = {
    "./_supabase-env.js": {
      url: () => "https://storage.invalid", anon: () => "test-anon", serviceRole: () => "test-server"
    },
    crypto: {},
    "./_vendor/web-push.min.js": {
      setVapidDetails(subject, pub, priv) {
        keys.push([subject, pub, priv]);
        if (pub === "invalid") throw Error("Invalid VAPID key");
      },
      async sendNotification(device, body, options) {
        sent.push(copy({device, payload: JSON.parse(body), options}));
      }
    }
  };
  vm.runInNewContext(source, {
    module: mod, process: {env: {...env}},
    require(name) {
      if (!Object.hasOwn(mocks, name)) throw Error("Unexpected dependency");
      return mocks[name];
    },
    async fetch(input, options) {
      const url = new URL(input);
      const method = options.method || "GET";
      requests.push({url, method, headers: options.headers, body: options.body});
      const filter = url.searchParams.get("user_id");
      const found = subscriptions.filter(row => !filter || filter.includes('"' + row.user_id + '"'));
      return {ok: true, json: async () => method === "GET" ? copy(found) : null};
    }
  });
  return {keys, requests, sent, deliver: async () => copy(await mod.exports.pushTo([owner], message))};
}

test("the complete standard pair and subject take precedence with or without legacy CRM settings", async () => {
  for (const env of [primary, {...crm, ...primary, ...legacy}]) {
    const t = setup(env);
    assert.deepEqual(await t.deliver(), {devices: 1, ok: 1, gone: 0});
    assert.deepEqual(t.keys, [[primary.VAPID_SUBJECT, "public-a", "private-a"]]);
  }
});

test("CRM falls back to the entire legacy pair when the standard pair is missing or incomplete", async () => {
  for (const partial of [{}, {...primary, VAPID_PRIVATE_KEY: ""}, {...primary, VAPID_PUBLIC_KEY: "  "}]) {
    const t = setup({...crm, ...legacy, ...partial});
    assert.equal((await t.deliver()).ok, 1);
    assert.deepEqual(t.keys, [[legacy.IMNAD_LEGACY_VAPID_SUBJECT, "public-b", "private-b"]]);
  }
});

test("missing, mixed or non-CRM legacy credentials fail before looking up subscriptions", async () => {
  for (const env of [
    {}, legacy, {...legacy, ND_CRM_USE_SITE_CONFIG: "0"},
    {...crm, VAPID_PUBLIC_KEY: "public-a", IMNAD_LEGACY_VAPID_PRIVATE_KEY: "private-b"},
    {...crm, VAPID_PRIVATE_KEY: "private-a", IMNAD_LEGACY_VAPID_PUBLIC_KEY: "public-b"},
    {...crm, ...legacy, IMNAD_LEGACY_VAPID_PRIVATE_KEY: "  "}
  ]) {
    const t = setup(env);
    await assert.rejects(t.deliver(), /VAPID/);
    assert.deepEqual([t.keys, t.requests, t.sent], [[], [], []]);
  }
});

test("a rejected standard key never triggers a retry with a different identity", async () => {
  const t = setup({...crm, ...legacy, ...primary, VAPID_PUBLIC_KEY: "invalid"});
  await assert.rejects(t.deliver(), /Invalid VAPID key/);
  assert.deepEqual(t.keys, [[primary.VAPID_SUBJECT, "invalid", "private-a"]]);
  assert.deepEqual([t.requests, t.sent], [[], []]);
});

test("only the owner's subscription is queried, notified and marked successful", async () => {
  const t = setup({...crm, ...legacy});
  assert.deepEqual(await t.deliver(), {devices: 1, ok: 1, gone: 0});
  assert.deepEqual(t.requests.map(r => r.method), ["GET", "PATCH"]);
  for (const {url, headers} of t.requests) {
    assert.equal(url.origin + url.pathname, "https://storage.invalid/rest/v1/nd_push_subs");
    assert.equal(headers.apikey, "test-server");
    assert.equal(headers.Authorization, "Bearer test-server");
  }
  assert.deepEqual(t.requests[0].url.searchParams.getAll("user_id"), ['in.("' + owner + '")']);
  assert.deepEqual(t.sent, [{
    device: {endpoint: rows[0].endpoint, keys: rows[0].keys}, payload: message,
    options: {TTL: 3600, urgency: "high"}
  }]);
  assert.deepEqual(t.requests[1].url.searchParams.getAll("id"), ["eq." + rows[0].id]);
  assert.equal(JSON.parse(t.requests[1].body).fails, 0);
});

test("no subscription for the owner never falls back to a different broker", async () => {
  const t = setup(primary, [rows[1]]);
  assert.deepEqual(await t.deliver(), {devices: 0, ok: 0, gone: 0});
  assert.equal(t.requests.length, 1);
  assert.deepEqual(t.sent, []);
});
