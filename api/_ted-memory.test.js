"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { tools } = require("./_ted-skills.js");
const memory = require("./_ted-memory.js");

const ctx = { token: "synthetic-token", userId: "synthetic-user" };
const conversation = { user_text: "тестов въпрос", assistant_text: "тестов отговор" };
const tool = tools["cases.log_turn"];
function log(input) {
  const parsed = tool.input.safeParse(input);
  assert.ok(parsed.success);
  return tool.run(ctx, parsed.data);
}
function stub(t, responses) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const call = { url: new URL(url), method: init.method, headers: init.headers, rows: JSON.parse(init.body) };
    calls.push(call);
    const response = responses[calls.length - 1];
    if (response instanceof Error) throw response;
    assert.ok(response, "unexpected fetch");
    return response;
  });
  return calls;
}
const json = (body, status = 200) => Response.json(body, { status });
const pair = () => json([{ role: "user" }, { role: "assistant" }], 201);

test("returns the existing success contract after confirming both stored roles", async (t) => {
  const calls = stub(t, [pair()]);
  assert.deepEqual(await log(conversation), { saved: true, case_id: null });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].url.searchParams.get("select"), "role");
  assert.equal(calls[0].headers.Prefer, "return=representation");
  assert.deepEqual(calls[0].rows.map((row) => [row.role, row.content, row.meta.source]),
    [["user", conversation.user_text, "n8n"], ["assistant", conversation.assistant_text, "n8n"]]);
});

test("supports a single assistant message and confirms the case refresh independently", async (t) => {
  const calls = stub(t, [json([{ role: "assistant" }], 201), json([{ id: "case-1" }])]);
  assert.deepEqual(await log({ assistant_text: "съобщение", case_id: "case-1" }),
    { saved: true, case_id: "case-1", case_updated: true });
  assert.deepEqual(calls.map((call) => call.method), ["POST", "PATCH"]);
  assert.equal(calls[1].url.searchParams.get("id"), "eq.case-1");
  assert.equal(calls[1].url.searchParams.get("select"), "id");
});

for (const status of [403, 404]) {
  test("rejected insert HTTP " + status + " does not claim success or touch the case", async (t) => {
    const calls = stub(t, [json({ message: "private diagnostic" }, status)]);
    await assert.rejects(log({ ...conversation, case_id: "case-1" }),
      (e) => e.status === status && !e.message.includes("private diagnostic"));
    assert.deepEqual(calls.map((call) => call.method), ["POST"]);
  });
}

for (const [label, response] of [
  ["missing role", () => json([{ role: "user" }], 201)],
  ["duplicate role", () => json([{ role: "user" }, { role: "user" }], 201)],
  ["unrecognizable response", () => new Response("unexpected page")],
  ["lost response", () => new Error("connection interrupted")],
  ["gateway timeout", () => json({}, 504)]
]) {
  test(label + " leaves the insert unconfirmed and never retries it", async (t) => {
    const calls = stub(t, [response()]);
    await assert.rejects(log({ ...conversation, case_id: "case-1" }),
      (e) => e.status === 502 && e.message.includes("Проверете историята"));
    assert.deepEqual(calls.map((call) => call.method), ["POST"]);
  });
}

for (const [label, response] of [
  ["no visible case", () => json([])],
  ["case update rejected", () => json({}, 403)],
  ["lost case update response", () => new Error("connection interrupted")]
]) {
  test(label + " reports a committed turn and avoids a second insert", async (t) => {
    const calls = stub(t, [pair(), response()]);
    const result = await log({ ...conversation, case_id: "case-1" });
    assert.equal(result.saved, true);
    assert.equal(result.case_updated, false);
    assert.match(result.warning, /Не повтаряйте записа/);
    assert.deepEqual(calls.map((call) => call.method), ["POST", "PATCH"]);
  });
}

test("empty turns do not write rows or touch a case", async (t) => {
  const calls = stub(t, []);
  assert.deepEqual(await log({ case_id: "case-1" }), { saved: false });
  assert.deepEqual(await memory.save(ctx.token, ctx.userId, "case-1", "", ""), { saved: false });
  assert.equal(calls.length, 0);
});
