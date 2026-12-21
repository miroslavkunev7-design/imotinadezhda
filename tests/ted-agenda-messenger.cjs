"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.resolve(__dirname, "../api/_agenda-messenger.js"), "utf8");
const owner = "7b6ac8ed-9b49-4809-8c38-02289a65ce1b";
const page = {name: "Imoti Nadezhda", id: "14578903219", token: "test-opaque-page-credential"};
const identity = {name: page.name, id: page.id, metadata: {type: "page"}};
const greeting = "Здравейте, как да помогна?";
const at = new Date(Date.now() - 15000).toISOString();
const before = new Date(Date.now() - 30000).toISOString();
function row(n, overrides = {}, previous) {
  const last = {id: "private-message-" + n, created_time: at, message: "👍",
    from: {id: "669932021"}, to: {data: [{id: page.id}]}, tags: {data: [{name:"inbox"}]}, ...overrides};
  return {id: "private-thread-" + n, updated_time: last.created_time, messages: {data: previous ? [last, previous] : [last]}};
}
function setup({selected = page, me = identity, service = true, pin, folders = {}} = {}) {
  const calls = [], reads = [], logs = [], unit = {};
  const output = (...a) => logs.push(a);
  vm.runInNewContext(source, {
    module: unit, URL, AbortSignal,
    process: {env: pin === undefined ? {} : {ND_AGENDA_MESSENGER_PAGE_ID: pin}},
    console: {log: output, error: output, warn: output, info: output},
    require(k) {
      if (k === "node:crypto") return require(k);
      if (k === "./_supabase-env.js") return {serviceRole: () => service && "test-server-secret"};
      if (k === "./_connectors.js") return {core: {metaPage: async uid => {
        reads.push(uid);
        if (!selected) throw Error("sensitive-token");
        return selected;
      }}};
      throw Error("unexpected dependency");
    },
    async fetch(input, options) {
      const url = new URL(input);
      const folder = url.searchParams.get("folder");
      calls.push({url, options, folder});
      let value = folder ? folders[folder] ?? [] : me;
      if (typeof value === "function") value = value(url.searchParams);
      if (value === "offline") throw Error("sensitive-token");
      const data = Array.isArray(value) ? {data:value} : value;
      return {ok: !data.error, status: data.error ? 400 : 200, json: async () => data};
    }
  });
  async function run(state, job = {kind: "messenger", owner, token: "sensitive-token", pageId: "123"}) {
    const result = await unit.exports({job, state});
    assert.deepEqual(logs, []);
    assert.doesNotMatch(JSON.stringify(result), /private-|test-server-secret|sensitive-token|669932021|14578903219|test-opaque|\.invalid/);
    for (const {url, options, folder} of calls) {
      assert.equal(url.origin, "https://graph.facebook.com");
      assert.equal(url.pathname, "/v27.0/" + (folder ? page.id + "/conversations" : "me"));
      assert.equal(options.method, "GET");
      assert.equal(options.cache, "no-store");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Authorization, "Bearer " + page.token);
      assert.equal(url.searchParams.has("access_token"), false);
      if (folder) assert.equal(url.searchParams.get("platform"), "MESSENGER");
      if (folder && folder !== "inbox") assert.equal(url.searchParams.get("fields"), "id,updated_time");
    }
    return result;
  }
  return {run, calls, reads};
}

test("no job identity, invalid deployment, missing connector or wrong selected page fail before Meta", async () => {
  const missing = setup();
  assert.equal((await missing.run({}, {kind:"messenger"})).status, "blocked");
  assert.equal((await missing.run({}, {kind:"campaign", owner})).status, "blocked");
  assert.deepEqual(missing.reads, []);
  for (const opts of [{service: false}, {pin:""}, {pin:"234"}, {selected:null},
    {selected:{...page, name:"Imoti Nadezhda 2"}}, {selected:{...page, id:"me"}}, {selected:{...page, token:""}}]) {
    const t = setup(opts);
    const result = await t.run();
    assert.equal(result.status, "blocked");
    assert.equal(result.notify, true);
    assert.equal((await t.run(result.state)).notify, false);
    assert.equal(t.calls.length, 0);
  }
});

test("only /me is read on a personal, unverified, wrong or expired account", async () => {
  for (const me of [{...identity, metadata:{type:"user"}}, {...identity, id:"456"},
    {...identity, name:"Other"}, {...identity, metadata:null}, "offline", {error:{code:190,message:"sensitive-token"}}]) {
    const t = setup({me});
    assert.equal((await t.run()).status, "blocked");
    assert.deepEqual(t.reads, [owner]);
    assert.deepEqual(t.calls.map(c => c.folder), [null]);
  }
});

test("only one greeting draft for fresh inbox emoji or sticker, with no replay or private data", async () => {
  const inbox = [row(1), row(2,{message:"(Y)"}), row(3,{message:"👩‍🍼 👍🏻"}),
    row(4,{message:"",sticker:"https://private-sticker.invalid/"})];
  const t = setup({pin: page.id, folders:{inbox, requests:[row(5)], spam:[row(6)]}});
  const r = await t.run();
  assert.equal(r.status, "partial");
  assert.match(r.text, /You may know/);
  assert.match(r.text, /стикер — 4/);
  assert.equal(r.text.split(greeting).length, 2);
  assert.deepEqual(t.calls.map(c => c.folder), [null,"inbox","requests","spam"]);
  const again = await t.run(r.state);
  assert.equal(again.text.includes(greeting), false);
  assert.equal(again.notify, false);
  inbox.push(row(7,{message:"Имате ли оглед? private-content"}));
  const update = await t.run(again.state);
  assert.equal(update.notify, true);
  assert.match(update.text, /запитвания — 1/);
});

test("no draft for a reaction, previous answer, outgoing, read, stale, mixed or unverified message", async () => {
  const inbox = [
    row(1,{reaction:"👍"}), row(2,{type:"reaction"}), row(3,{from:{id:page.id}}),
    row(4,{tags:{data:[{name:"inbox"},{name:"read"}]}}), row(5,{created_time:"2020-01-01T10:00:00Z"}),
    row(6,{message:"👍 да"}), row(7,{message:"123"}), row(8,{shares:{data:[{type:"link"}]}}),
    row(9,{attachments:{data:[{id:"file"}]}}), row(10,{to:{data:[{id:"987"}]}}),
    row(11,{tags:null}), row(12,{}, {from:{id:page.id}, created_time:before, message:greeting}),
    row(13,{}, {from:{id:page.id}, created_time:at}), row(14), row(15),
    {...row(16), updated_time:before}, row(17, {message:"https://private-link.invalid/"})
  ];
  const t = setup({folders:{inbox, requests:[row(14)], spam:[row(15)]}});
  const r = await t.run();
  assert.equal(r.text.includes(greeting), false);
  assert.equal(t.calls.length, 4);
});

test("denied reads and partial folder coverage are explicit and never mistaken for empty folders", async () => {
  const denied = {error:{code:200, message:"sensitive-token"}};
  const t = setup({folders:{inbox:denied, requests:denied, spam:"offline"}});
  const r = await t.run();
  assert.equal(r.status, "blocked");
  assert.equal((await t.run(r.state)).notify, false);
  const partly = await setup({folders:{requests:denied}}).run();
  assert.equal(partly.status, "partial");
  assert.match(partly.text, /Message Requests — достъпът не е потвърден/);
});

test("pagination is bounded to the same origin and uses only the returned cursor", async () => {
  const t = setup({folders:{inbox:{data:[], paging:{next:"https://private-host.invalid/", cursors:{after:"cursor"}}}}});
  const r = await t.run();
  assert.match(r.text, /частична проверка/);
  assert.equal(t.calls[2].url.searchParams.get("after"), "cursor");
  assert.deepEqual(t.calls.map(c => c.folder), [null, "inbox", "inbox", "requests", "spam"]);
});

test("an unsupported detail field degrades to a list, never an invented message", async () => {
  const t = setup({folders:{inbox: p => p.get("fields").includes("messages")
    ? {error:{code:100, message:"nonexisting field sensitive-token"}} : [{id:"private-thread"}]}});
  const r = await t.run();
  assert.match(r.text, /само списък/);
  assert.equal(r.text.includes(greeting), false);
});
