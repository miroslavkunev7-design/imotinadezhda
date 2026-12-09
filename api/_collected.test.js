"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { saveCollected } = require("./_collected.js");
const collectPage = require("./_ted-skills.js").tools["listings.collect_page"];
const fixture = { title: "Тестова обява", phone: "test", text: "примерен имот" };
const ok = value => Response.json(value);

test("rejects failed duplicate check before requesting a write", async (t) => {
  const mock = t.mock.method(global, "fetch", async () => new Response(null, { status: 403 }));
  await assert.rejects(saveCollected("test", [fixture]), /403/);
  assert.equal(mock.mock.callCount(), 1);
});

test("old records with arbitrary primary keys are detected across multiple pages", async (t) => {
  const pages = [[{ id: "1", title: "друг запис" }], [{ id: "2", ...fixture }]];
  t.mock.method(global, "fetch", async (url, opts) => {
    assert.equal(opts.method, undefined);
    const page = pages.shift();
    assert.equal(url.searchParams.get("id"), page[0].id === "1" ? null : "gt.1");
    return ok(page);
  });
  const result = await saveCollected("test", [fixture, fixture]);
  assert.equal(result.saved_to_collected, 0);
  assert.equal(result.duplicates, 2);
});

test("a repeat or concurrent call counts only the rows acknowledged by the database", async (t) => {
  const ids = new Set();
  t.mock.method(global, "fetch", async (_url, opts) => {
    if (!opts.method) return ok([]);
    assert.match(opts.headers.Prefer, /resolution=ignore-duplicates/);
    const inserted = [];
    for (const row of JSON.parse(opts.body)) {
      if (!ids.has(row.id)) { ids.add(row.id); inserted.push({ id:row.id }); }
    }
    return ok(inserted);
  });
  const results = await Promise.all([saveCollected("test", [fixture, fixture]), saveCollected("test", [fixture])]);
  assert.deepEqual(results.map(r => r.saved_to_collected).sort(), [0, 1]);
  assert.equal(ids.size, 1);
});

test("native/n8n collection skill propagates database failures even after extraction succeeds", async (t) => {
  t.mock.method(global, "fetch", async (url, opts) => {
    if (String(url).endsWith("/api/collect")) return ok({ ok: true, items: [fixture] });
    return opts.method ? new Response(null, {status:503}) : ok([]);
  });
  await assert.rejects(collectPage.run({token:"test"}, {text:"пример"}), /не потвърди.*503/);
});

test("an invalid write receipt cannot count as success", async (t) => {
  t.mock.method(global, "fetch", async (_url, opts) => opts.method ? ok([{id:"unexpected-id"}]) : ok([]));
  await assert.rejects(saveCollected("test", [fixture]), /не потвърди кои/);
});

test("different ads with the same wording count separately, and slug changes keep the provider ID", async (t) => {
  const ad = (link) => ({...fixture, link});
  const one = ad("https://www.olx.bg/d/ad/first-IDabc1.html");
  const two = ad("https://www.olx.bg/d/ad/second-IDabc2.html");
  const repeat = ad("https://www.olx.bg/d/ad/renamed-IDabc1.html?tracking=1");
  t.mock.method(global, "fetch", async (_url, opts) => opts.method
    ? ok(JSON.parse(opts.body).map(row => ({id:row.id}))) : ok([]));
  const result = await saveCollected("test", [one, two, repeat]);
  assert.equal(result.saved_to_collected, 2);
  assert.equal(result.duplicates, 1);
});
