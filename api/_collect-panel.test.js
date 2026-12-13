"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const collect = require("./collect.js");
const store = require("./_collected.js");
const gem = require("./_gem.js");

const post = { text: "От собственик", keywords: ["от собственик"], source: "Facebook", post_link: "https://example.test/groups/one/post" };
const listing = { kind: "wanted", seller: "private", title: "Търся апартамент", text: "От собственик", phones: ["0800000000"] };

function setup(t, items = [listing]) {
  t.mock.method(global, "fetch", async (url) => {
    const path = new URL(url).pathname;
    if (path === "/auth/v1/user") return Response.json({ id: "staff" });
    if (path === "/rest/v1/rpc/nd_is_staff") return Response.json(true);
    throw new Error("Unexpected request");
  });
  t.mock.method(gem, "generate", async () => ({ data: { items } }));
}

async function postRequest(body) {
  const res = { setHeader() {}, end(text) { this.json = JSON.parse(text); } };
  await collect({ method: "POST", headers: { authorization: "Bearer fixture" }, body }, res);
  return res;
}

test("manual panel saves only vetted extracted records, preserving individual links and shared post provenance", async t => {
  const detail = "https://example.test/property/123";
  setup(t, [listing, { ...listing, link: detail }, { ...listing, seller: "agency" }]);
  const save = t.mock.method(store, "saveCollected", async (_token, records) => {
    assert.equal(records.length, 2);
    assert.deepEqual(records.map(x => x.link), [post.post_link, detail]);
    assert.equal(records[0].phone, listing.phones[0]);
    assert.equal(records[0].source, post.source);
    return { saved_to_collected: 1, duplicates: 1 };
  });
  const result = await postRequest({ ...post, save_to_collected: true, items: [{ id: "settings" }] });
  assert.equal(result.statusCode, 200);
  assert.equal(result.json.saved_to_collected, 1);
  assert.equal(result.json.duplicates, 1);
  assert.equal(result.json.skipped.agency, 1);
  assert.equal(save.mock.callCount(), 1);
});

test("existing extract-only agent calls never write twice", async t => {
  setup(t);
  const save = t.mock.method(store, "saveCollected", async () => { throw new Error("Unexpected save"); });
  const result = await postRequest(post);
  assert.equal(result.statusCode, 200);
  assert.equal(result.json.items.length, 1);
  assert.equal(result.json.saved_to_collected, undefined);
  assert.equal(save.mock.callCount(), 0);
});

test("manual panel does not receive a successful result for a failed database write", async t => {
  setup(t);
  t.mock.method(store, "saveCollected", async () => { throw new Error("Проверката на записа не успя"); });
  const result = await postRequest({ ...post, save_to_collected: true });
  assert.equal(result.statusCode, 502);
  assert.equal(result.json.ok, false);
  assert.equal(result.json.saved_to_collected, undefined);
});

test("invalid extractor output is not counted as an empty successful scan", async t => {
  setup(t, {});
  const result = await postRequest({ ...post, save_to_collected: true });
  assert.equal(result.statusCode, 502);
  assert.equal(result.json.ok, false);
});

test("pasted screenshot form keeps all input and makes no request when any selected file fails", async () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  const script = fs.readFileSync(require.resolve("../mobile/crm/crm-collect.js"), "utf8");
  const panel = {}, footer = {}, input = { files: [] };
  let requests = 0, closed = 0;
  const browser = {
    window: {
      ND: { token() { requests++; return Promise.resolve("test"); } },
      NDAsh: { esc: String, addSkill(skill) { panel.skill = skill; }, show() { closed++; } },
      NDUI: { fld() {}, group() {}, filebox() {}, open(form) { panel.form = form; } }
    },
    document: {
      getElementById() { return input; }, head: { appendChild() {} },
      createElement() { return { getContext: () => ({ drawImage() {} }), toDataURL: () => "data:image/jpeg;base64,eg==" }; }
    },
    FileReader: class {
      readAsDataURL(f) {
        this.result = f.name;
        if (f.name === "error" || f.name === "abort") this["on" + f.name]();
        else this.onload();
      }
    },
    Image: class {
      set src(name) {
        this.width = this.height = 10;
        if (name === "decode") this.onerror();
        else this.onload();
      }
    }
  };
  vm.runInNewContext(script, browser);
  panel.skill.bind({ list: () => ({ _ndc: true }) }, { querySelector: () => footer });
  footer.onclick({ target: { closest: () => ({ getAttribute: () => "paste" }) } });
  const get = id => id === "p-text" ? "Запазен текст" : "";
  for (const reason of ["error", "abort", "decode"]) {
    input.files = [{ name: "valid" }, { name: reason }];
    await assert.rejects(() => panel.form.onSave(get), new RegExp(reason));
    assert.equal(input.files.length, 2);
  }
  input.files = Array.from({ length: 5 }, () => ({ name: "valid" }));
  assert.throws(() => panel.form.onSave(get), /до 4/);
  input.files = [];
  assert.throws(() => panel.form.onSave(() => ""), /текста.*снимка/);
  assert.equal(closed, 0);
  assert.equal(requests, 0);
});
