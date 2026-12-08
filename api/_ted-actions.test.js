"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const mail = require("./email.js");
const nodemailer = require("./_vendor/nodemailer/lib/nodemailer.js");
const ted = require("./_ted-skills.js");
const assistant = require("./assistant.js");
const llm = require("./_llm.js");
const memory = require("./_ted-memory.js");

function draftStore(t) {
  const serviceKey = "fixture-server-role";
  const previous = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = serviceKey;
  t.after(() => {
    if (previous === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previous;
  });
  const rows = new Map();
  t.mock.method(global, "fetch", async (input, options) => {
    const url = new URL(input);
    assert.equal(url.pathname, "/rest/v1/nd_secrets");
    assert.equal(options.headers.Authorization, "Bearer " + serviceKey);
    assert.equal(options.headers.apikey, serviceKey);
    if (options.method === "POST") {
      const { key, value } = JSON.parse(options.body);
      assert.match(key, /^maildraft:broker-a:/);
      assert.equal(rows.has(key), false);
      rows.set(key, value);
      return new Response(null, { status: 201 });
    }
    const key = url.searchParams.get("key").slice(3);
    const current = rows.get(key);
    if (options.method === "GET") return Response.json(current ? [{ value: current }] : []);
    assert.equal(options.method, "PATCH");
    assert.equal(options.headers.Prefer, "return=representation");
    assert.equal(url.searchParams.get("select"), "key");
    if ("eq." + current?.status !== url.searchParams.get("value->>status")) return Response.json([]);
    rows.set(key, JSON.parse(options.body).value);
    return Response.json([{ key }]);
  });
  return rows;
}

function runTool(ctx, name, input) {
  const tool = ted.tools[name];
  const parsed = tool.input.safeParse(input);
  assert.equal(parsed.success, true);
  return tool.run(ctx, parsed.data);
}

function inquiryDb(tables, calls) {
  return {
    from(table) {
      const request = { table, filters: {}, order: [] };
      const query = {
        select(columns, options) { Object.assign(request, { columns, options }); return query; },
        in(field, values) { request.filters[field] = values; return query; },
        eq(field, value) { request.filters[field] = [value]; return query; },
        order(field, options) { request.order.push({ field, ...options }); return query; },
        limit(limit) { request.limit = limit; return query; },
        then(resolve) {
          calls.push(request);
          const records = tables[table];
          if (!Array.isArray(records)) return Promise.resolve(resolve({ error: records || { code: "PGRST205" } }));
          const rows = records.filter((row) => Object.entries(request.filters)
            .every(([field, values]) => values.includes(row.data[field.split("->>")[1]])));
          rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)));
          return Promise.resolve(resolve({ count: rows.length, data: request.options.head ? null : rows.slice(0, request.limit) }));
        },
      };
      return query;
    },
  };
}

function inquiry(id, kind, day, status = "Ново") {
  return { id, created_at: new Date(Date.UTC(2026, 11, 1, 0, day)).toISOString(), data: { kind, status } };
}

test("inquiries merge newest mortgage and site records with exact counts and a single result limit", async () => {
  const calls = [];
  const site = Array.from({ length: 42 }, (_, day) => inquiry("site-" + day, day % 2 ? "viewing" : "inquiry", day));
  const mortgage = inquiry("mortgage", "mortgage", 39, "Записан");
  mortgage.data.at = "2025-01-01";
  const ctx = { sb: inquiryDb({
    nd_site_inquiries: [...site, inquiry("wrong-store-mortgage", "mortgage", 44)],
    nd_inquiries: [mortgage, inquiry("wrong-store-inquiry", "inquiry", 43)],
  }, calls) };
  const result = await runTool(ctx, "inquiries.list", {});
  assert.equal(result.count, 43);
  assert.equal(result.new, 42);
  assert.equal(result.inquiries.length, 40);
  assert.deepEqual(result.inquiries.slice(0, 3).map((item) => item.id), ["site-41", "site-40", "site-39"]);
  assert.equal(result.inquiries.find((item) => item.id === "mortgage").at, mortgage.created_at);
  assert.ok(calls.filter((call) => call.options.head !== true).every((call) => call.limit === 40 && call.options.count === "exact"));
});

test("kind and status are filtered on the relevant inquiry table before limiting", async () => {
  const calls = [];
  const ctx = { sb: inquiryDb({
    nd_site_inquiries: [inquiry("new-viewing", "viewing", 5), inquiry("reviewed-viewing", "viewing", 6, "Разгледано"), inquiry("inquiry", "inquiry", 7)],
    nd_inquiries: [inquiry("mortgage", "mortgage", 4)],
  }, calls) };
  const viewing = await runTool(ctx, "inquiries.list", { kind: "viewing", status: "Ново" });
  assert.equal(viewing.count, 1);
  assert.equal(viewing.new, 1);
  assert.equal(viewing.inquiries[0].id, "new-viewing");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, "nd_site_inquiries");
  assert.deepEqual(calls[0].filters, { "data->>kind": ["viewing"], "data->>status": ["Ново"] });
  const mortgage = await runTool(ctx, "inquiries.list", { kind: "mortgage" });
  assert.equal(mortgage.inquiries[0].id, "mortgage");
  assert.ok(calls.slice(1).every((call) => call.table === "nd_inquiries"));
  const queried = calls.length;
  assert.deepEqual(await runTool(ctx, "inquiries.list", { kind: "other" }), { count: 0, new: 0, inquiries: [] });
  assert.equal(calls.length, queried);
});

test("inquiries report a missing site migration without confusing it with access errors", async () => {
  const mortgage = inquiry("mortgage", "mortgage", 4);
  const ctx = { sb: inquiryDb({ nd_inquiries: [mortgage] }, []) };
  await assert.rejects(runTool(ctx, "inquiries.list", { kind: "inquiry" }), { status: 503 });
  const partial = await runTool(ctx, "inquiries.list", {});
  assert.equal(partial.count, 1);
  assert.match(partial.note, /само ипотечните/);
  const denied = { sb: inquiryDb({ nd_inquiries: [mortgage], nd_site_inquiries: { code: "42501", message: "Denied" } }, []) };
  await assert.rejects(runTool(denied, "inquiries.list", {}), { message: "Denied" });
});

test("email confirmation selects the shown draft and delivers once after repeat or concurrency", async (t) => {
  const ctx = { userId: "broker-a" };
  const drafts = draftStore(t);
  t.mock.method(mail, "configFor", async () => ({ email: "broker@example.test" }));
  let release;
  const unblock = new Promise((resolve) => { release = resolve; });
  let entered;
  const inSmtp = new Promise((resolve) => { entered = resolve; });
  const smtp = t.mock.method(mail, "sendAs", async (_, message) => {
    assert.equal(message.to, "original@example.test");
    assert.equal(message.subject, "Original preview");
    entered();
    await unblock;
    return { message_id: "one-message" };
  });
  const first = await runTool(ctx, "email.preview", { to_email: "original@example.test", subject: "Original preview", body: "First" });
  const second = await runTool(ctx, "email.preview", { to_email: "other@example.test", subject: "Other preview", body: "Second" });
  assert.notEqual(first.draft_id, second.draft_id);
  const confirmation = { draft_id: first.draft_id, confirm: true };
  await assert.rejects(runTool({ ...ctx, userId: "broker-b" }, "email.send", confirmation), { status: 404 });
  await assert.rejects(runTool(ctx, "email.send", { confirm: true, to_email: "original@example.test" }), { status: 412 });
  const original = runTool(ctx, "email.send", confirmation);
  await inSmtp;
  try {
    await assert.rejects(runTool(ctx, "email.send", confirmation), { status: 409 });
    const claimed = drafts.get("maildraft:broker-a:" + first.draft_id);
    assert.deepEqual(Object.keys(claimed).sort(), ["at", "kind", "status"]);
  } finally { release(); }
  const receipt = await original;
  assert.equal(receipt.to, "original@example.test");
  assert.equal(receipt.message_id, "one-message");
  assert.deepEqual(await runTool(ctx, "email.send", confirmation), receipt);
  assert.deepEqual(Object.keys(drafts.get("maildraft:broker-a:" + first.draft_id)).sort(), ["at", "kind", "result", "status"]);
  assert.equal(smtp.mock.callCount(), 1);
});

test("an ambiguous SMTP attempt cannot resend the same draft", async (t) => {
  const ctx = { userId: "broker-a" };
  draftStore(t);
  t.mock.method(mail, "configFor", async () => ({ email: "broker@example.test" }));
  const smtp = t.mock.method(mail, "sendAs", async () => { throw new Error("SMTP disconnected"); });
  const draft = await runTool(ctx, "email.preview", { to_email: "original@example.test", subject: "Preview", body: "Original" });
  const confirmation = { draft_id: draft.draft_id, confirm: true };
  await assert.rejects(runTool(ctx, "email.send", confirmation), { status: 409 });
  await assert.rejects(runTool(ctx, "email.send", confirmation), { status: 409 });
  assert.equal(smtp.mock.callCount(), 1);
});

test("a server that accepts only the broker copy does not mark the draft as sent to the recipient", async (t) => {
  const ctx = { userId: "broker-a", user: { email: "broker@example.test", user_metadata: { name: "Broker" } } };
  const drafts = draftStore(t);
  t.mock.method(mail, "configFor", async (account) => account === "agency" ? { email: "office@example.test" } : null);
  const smtp = t.mock.method(mail, "sendAs", async (_, message) => {
    assert.equal(message.cc, "broker@example.test");
    return { message_id: "copy-only", accepted: [message.cc], rejected: ["ORIGINAL@example.test"] };
  });
  const draft = await runTool(ctx, "email.preview", { to_email: "original@example.test", subject: "Preview", body: "Original" });
  const confirmation = { draft_id: draft.draft_id, confirm: true };
  for (let attempt = 0; attempt < 2; attempt++) {
    await assert.rejects(runTool(ctx, "email.send", confirmation), { status: 422, message: /получателя отказа/ });
  }
  const outcome = drafts.get("maildraft:broker-a:" + draft.draft_id);
  assert.equal(outcome.status, "rejected");
  assert.equal(outcome.body, undefined);
  assert.equal(smtp.mock.callCount(), 1);
});

test("Ted tries alternate SMTP ports for verification before a single delivery attempt", async (t) => {
  const verified = [], attempted = [];
  t.mock.method(console, "error", () => {});
  t.mock.method(nodemailer, "createTransport", ({ port }) => ({
    async verify() {
      verified.push(port);
      if (port === 465) throw Object.assign(new Error("Connection refused"), { code: "ECONNREFUSED" });
    },
    async sendMail() {
      attempted.push(port);
      throw Object.assign(new Error("Connection closed during send"), { code: "ECONNRESET" });
    },
  }));
  await assert.rejects(mail.sendAs({ email: "broker@example.test", provider: "custom", port: 465 }, { to: "other@example.test" }), { code: "ECONNRESET" });
  assert.deepEqual(verified, [465, 587]);
  assert.deepEqual(attempted, [587]);
});

test("confirmation requires a fresh preview if the sender changed", async (t) => {
  const ctx = { userId: "broker-a" };
  draftStore(t);
  let from = "broker@example.test";
  t.mock.method(mail, "configFor", async () => ({ email: from }));
  const smtp = t.mock.method(mail, "sendAs", async () => ({ message_id: "unexpected" }));
  const draft = await runTool(ctx, "email.preview", { to_email: "original@example.test", subject: "Preview", body: "Original" });
  from = "changed@example.test";
  await assert.rejects(runTool(ctx, "email.send", { draft_id: draft.draft_id, confirm: true }), { status: 412 });
  assert.equal(smtp.mock.callCount(), 0);
});

async function ask() {
  const response = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
  await assistant({ method: "POST", headers: { authorization: "Bearer staff-test", host: "staging.example.test" },
    body: { messages: [{ role: "user", text: "Провери задачата" }] } }, response);
  return response;
}

function mockProviders(t, tool, toolResponse, firstProviderResponse) {
  const first = { id: "first", provider: "first", name: "First" };
  const fallback = { id: "second", provider: "second", name: "Second" };
  let tools = 0;
  t.mock.method(llm, "pick", () => first);
  t.mock.method(llm, "catalog", () => [first, fallback]);
  t.mock.method(memory, "load", async () => ({ enabled: false }));
  t.mock.method(global, "fetch", async (url, opts) => {
    if (url.endsWith("/auth/v1/user")) return Response.json({ id: "staff" });
    if (url.endsWith("/rest/v1/rpc/nd_is_staff")) return Response.json(true);
    if (url.endsWith("/api/tools")) {
      assert.equal(JSON.parse(opts.body).tool, tool);
      tools++;
      return toolResponse();
    }
    throw new Error("Unexpected request: " + url);
  });
  const chat = t.mock.method(llm, "chat", async (model, { run }) => {
    if (model === fallback) return "Резервният модел отговори.";
    const result = await run({ name: "crm", args: { tool, input_json: "{}" } });
    return firstProviderResponse(result, run);
  });
  return { chat, tools: () => tools };
}

test("provider fallback can retry reads and stops after a completed PDF write", async (t) => {
  for (const [tool, expectCalls, expectedStatus] of [["clients.search", 2, 200], ["files.to_pdf", 1, 502]]) {
    await t.test(tool, async (sub) => {
      const { chat, tools } = mockProviders(sub, tool, () => Response.json({ ok: true, result: [] }), () => {
        throw new Error("Provider stopped after the tool response");
      });
      const response = await ask();
      assert.equal(response.statusCode, expectedStatus);
      assert.equal(chat.mock.callCount(), expectCalls);
      assert.equal(tools(), 1);
      assert.equal(!!response.body.maybe_executed, expectedStatus === 502);
    });
  }
});

test("a missing tool response blocks further writes during the same provider turn", async (t) => {
  const tool = "projects.create_draft";
  const { chat, tools } = mockProviders(t, tool, () => { throw new Error("Disconnected"); }, async (result, run) => {
    assert.equal(result.ok, false);
    const retry = await run({ name: "crm", args: { tool, input_json: "{}" } });
    assert.match(retry.error, /Проверете в CRM/);
    return "Изпълнено";
  });
  const response = await ask();
  assert.equal(response.statusCode, 502);
  assert.equal(response.body.maybe_executed, true);
  assert.equal(chat.mock.callCount(), 1);
  assert.equal(tools(), 1);
});

test("the assistant never dispatches model-requested email confirmation", async (t) => {
  const { tools } = mockProviders(t, "email.send", () => { throw new Error("Model sent mail"); }, (result) => {
    assert.match(result.error, /бутона/);
    return result.error;
  });
  const response = await ask();
  assert.equal(response.statusCode, 200);
  assert.match(response.body.text, /бутона/);
  assert.equal(tools(), 0);
});
