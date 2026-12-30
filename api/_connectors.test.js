"use strict";
// Тестове на конекторите (api/_connectors.js) без мрежа: фалшив fetch (Supabase, Graph API, Telegram, webhook, MCP) и фалшив DNS.
// Пускане: node --test api/_connectors.test.js
const test = require("node:test");
const assert = require("node:assert");

process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
delete process.env.FB_APP_ID; delete process.env.FB_APP_SECRET; delete process.env.CONNECTORS_SECRET; delete process.env.CLOUD_BROWSER_SECRET;
const C = require("./_connectors.js");
const T = C._test;
const UID = "user-1";

/* ---------- фалшива мрежа ---------- */
const secrets = new Map();
const calls = [];
let mcpSeen = [];
const DNS = { "hooks.example.com": "93.184.216.34", "mcp.example.com": "93.184.216.35", "evil.example.com": "10.0.0.5", "redir.example.com": "93.184.216.36", "sse.example.com": "93.184.216.37" };
T.deps.lookup = async (h) => { if (!DNS[h]) throw new Error("ENOTFOUND"); return [{ address: DNS[h], family: 4 }]; };
const json = (o, s, h) => new Response(JSON.stringify(o), { status: s || 200, headers: Object.assign({ "Content-Type": "application/json" }, h || {}) });
function sse(events, h) { return new Response(events.map((e) => "event: message\ndata: " + JSON.stringify(e) + "\n\n").join(""), { status: 200, headers: Object.assign({ "Content-Type": "text/event-stream" }, h || {}) }); }
T.deps.fetch = async (url, init) => {
  init = init || {};
  const u = new URL(url), method = init.method || "GET";
  calls.push({ url: String(url), method, body: init.body, headers: init.headers || {} });
  if (u.hostname === "db.169-58-15-6.sslip.io" || u.hostname === "bxtxygakafwusstpptkg.supabase.co") {
    if (u.pathname === "/auth/v1/user") return (init.headers.Authorization === "Bearer staff-token" || init.headers.Authorization === "Bearer guest-token") ? json({ id: UID, email: "broker@example.test" }) : json({}, 401);
    if (u.pathname === "/rest/v1/rpc/nd_is_staff") return json(init.headers.Authorization === "Bearer staff-token");
    if (u.pathname === "/rest/v1/nd_secrets") {
      if (method === "GET") { const k = decodeURIComponent(u.search.match(/key=eq\.([^&]+)/)[1]); return json(secrets.has(k) ? [{ value: secrets.get(k) }] : []); }
      if (method === "POST") { const b = JSON.parse(init.body); secrets.set(b.key, b.value); return json({}, 201); }
      if (method === "DELETE") { const k = decodeURIComponent(u.search.match(/key=eq\.([^&]+)/)[1]); secrets.delete(k); return json({}, 204 === 204 ? 200 : 200); }
    }
  }
  if (u.hostname === "graph.facebook.com") {
    const tok = u.searchParams.get("access_token") || (init.body ? new URLSearchParams(String(init.body)).get("access_token") : null);
    if (tok === "BAD_TOKEN_xxxxxxxxxxxxxxxxxxxx") return json({ error: { message: "Invalid OAuth access token.", code: 190 } }, 400);
    if (u.pathname === "/v21.0/me") return tok === "PAGE_TOKEN_xxxxxxxxxxxxxxxxxxxx" ? json({ id: "111", name: "Имоти Тест", metadata: { type: "page" } }) : json({ id: "u1", name: "Иван", metadata: { type: "user" } });
    if (u.pathname === "/v21.0/111" && method === "GET") return json({ id: "111", name: "Имоти Тест", fan_count: 1200, instagram_business_account: { id: "ig9", username: "imoti_test" } });
    if (u.pathname === "/v21.0/me/accounts") return json({ data: [{ id: "111", name: "Имоти Тест", access_token: "PAGE_TOKEN_xxxxxxxxxxxxxxxxxxxx", tasks: ["CREATE_CONTENT"] }, { id: "222", name: "Втора", access_token: "PAGE2_TOKEN_xxxxxxxxxxxxxxxxxxxx", tasks: ["ANALYZE"] }] });
    if (u.pathname === "/v21.0/111/posts") return json({ data: [{ id: "111_1", message: "Нов имот", created_time: "2026-12-01T10:00:00+0000", permalink_url: "https://facebook.com/111_1", comments: { data: [{ from: { name: "Мария" }, message: "Цена?", created_time: "2026-12-01T11:00:00+0000" }], summary: { total_count: 1 } } }] });
    if (u.pathname === "/v21.0/111/feed" && method === "POST") return json({ id: "111_99" });
    if (u.pathname === "/v21.0/111/photos" && method === "POST") return json({ id: "p1", post_id: "111_100" });
    if (u.pathname === "/v21.0/ig9/media" && method === "POST") return json({ id: "c1" });
    if (u.pathname === "/v21.0/ig9/media_publish" && method === "POST") return json({ id: "m1" });
    if (u.pathname === "/v21.0/m1") return json({ permalink: "https://instagram.com/p/m1" });
    return json({ error: { message: "unknown " + u.pathname } }, 400);
  }
  if (u.hostname === "api.telegram.org") {
    const m = u.pathname.match(/^\/bot([^/]+)\/(\w+)$/);
    if (!m || m[1] !== "123456789:AAEfakeTokenForTestsOnly_abcdefghij") return json({ ok: false, error_code: 401, description: "Unauthorized" }, 401);
    if (m[2] === "getMe") return json({ ok: true, result: { id: 42, username: "imoti_test_bot", first_name: "Тестов бот" } });
    if (m[2] === "getUpdates") return json({ ok: true, result: [{ update_id: 1, message: { text: "здрасти", chat: { id: 7, type: "private", first_name: "Друг" } } }, { update_id: 2, message: { text: "/start", chat: { id: 555, type: "private", first_name: "Иван", last_name: "Петров" } } }] });
    if (m[2] === "sendMessage") { const b = JSON.parse(init.body); return json({ ok: true, result: { message_id: 77, chat: { id: b.chat_id } } }); }
  }
  if (u.hostname === "hooks.example.com") return new Response("Workflow was started", { status: 200, headers: { "Content-Type": "text/plain" } });
  if (u.hostname === "redir.example.com") return new Response("", { status: 302, headers: { Location: "http://169.254.169.254/latest" } });
  if (u.hostname === "mcp.example.com" || u.hostname === "sse.example.com") {
    const h = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (h.authorization !== "Bearer mcp-secret") return json({ error: "unauthorized" }, 401);
    if (method === "DELETE") { mcpSeen.push("DELETE:" + h["mcp-session-id"]); return new Response(null, { status: 204 }); }
    const msg = JSON.parse(init.body);
    mcpSeen.push(msg.method + ":" + (h["mcp-session-id"] || "-") + ":" + (h["mcp-protocol-version"] || "-"));
    assert.match(h.accept, /application\/json/); assert.match(h.accept, /text\/event-stream/);
    if (msg.method === "initialize") { assert.strictEqual(msg.params.protocolVersion, "2025-06-18"); return json({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", serverInfo: { name: "test-mcp", version: "1.2.3" }, capabilities: { tools: {} } } }, 200, { "Mcp-Session-Id": "sess-abc" }); }
    if (h["mcp-session-id"] !== "sess-abc") return json({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: "no session" } }, 400);
    if (msg.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (msg.method === "tools/list") {
      const page1 = { jsonrpc: "2.0", id: msg.id, result: { tools: [{ name: "search_listings", description: "Търси обяви", inputSchema: { type: "object", properties: { q: { type: "string" } } }, annotations: { readOnlyHint: true } }], nextCursor: msg.params && msg.params.cursor ? undefined : "p2" } };
      if (msg.params && msg.params.cursor === "p2") return sse([{ jsonrpc: "2.0", method: "notifications/progress", params: {} }, { jsonrpc: "2.0", id: msg.id, result: { tools: [{ name: "create_lead", description: "Създава запитване" }] } }]);
      return u.hostname === "sse.example.com" ? sse([page1]) : json(page1);
    }
    if (msg.method === "tools/call") return sse([{ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "Намерени 2 обяви за " + msg.params.arguments.q }], isError: false } }]);
  }
  throw new TypeError("fetch failed (no route for " + url + ")");
};

/* фалшиви req/res за HTTP входа */
function run(body, token) {
  return new Promise((resolve) => {
    const res = { headers: {}, statusCode: 0, setHeader(k, v) { this.headers[k] = v; }, end(s) { resolve({ status: this.statusCode, body: JSON.parse(s) }); } };
    C({ method: "POST", headers: { authorization: "Bearer " + (token || "staff-token") }, body }, res);
  });
}
const noSecrets = (obj, ...words) => { const s = JSON.stringify(obj); for (const w of words) assert.ok(!s.includes(w), "secret leaked: " + w); };

test("only staff: guest and missing tokens get 401", async () => {
  assert.strictEqual((await run({ action: "list" }, "guest-token")).status, 401);
  assert.strictEqual((await run({ action: "list" }, "nope")).status, 401);
  const r = await run({ action: "list" });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.ok, true);
  assert.strictEqual(r.body.meta.status, "off"); assert.strictEqual(r.body.telegram.status, "off"); assert.strictEqual(r.body.email.status, "off");
});

test("SSRF guard: same private ranges as the cloud browser, https only, no internal hosts", async () => {
  const CB = require("./_cloud-browser.js")._test;
  for (const ip of ["10.1.2.3", "127.0.0.1", "169.254.169.254", "172.16.0.1", "192.168.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "8.8.8.8", "93.184.216.34", "2606:4700::1111"]) assert.strictEqual(T.privateIp(ip), CB.privateIp(ip), ip);
  await assert.rejects(T.safeUrl("http://hooks.example.com/x"), /https/);
  await assert.rejects(T.safeUrl("https://localhost/x"), /Вътрешни/);
  await assert.rejects(T.safeUrl("https://10.0.0.1/x"), /Вътрешни/);
  await assert.rejects(T.safeUrl("https://evil.example.com/x"), /Вътрешни/);
  await assert.rejects(T.safeUrl("https://user:pw@hooks.example.com/x"), /потребител/);
  assert.strictEqual(await T.safeUrl("https://hooks.example.com/webhook/abc"), "https://hooks.example.com/webhook/abc");
});

test("secrets are stored encrypted (AES-GCM) and never returned", async () => {
  const r = await run({ action: "tg.connect", token: "123456789:AAEfakeTokenForTestsOnly_abcdefghij" });
  assert.strictEqual(r.body.ok, true); assert.strictEqual(r.body.bot.username, "imoti_test_bot");
  noSecrets(r.body, "AAEfakeToken");
  const stored = secrets.get("conn:tg:" + UID);
  assert.ok(stored && /^v1\./.test(stored.enc)); noSecrets(stored, "AAEfakeToken");
  assert.strictEqual(T.unsealWith(T.connKey("other-user"), stored.enc), null, "bound to the employee");
  assert.strictEqual(T.unsealWith(T.connKey(UID), stored.enc).token, "123456789:AAEfakeTokenForTestsOnly_abcdefghij");
  const l = await run({ action: "list" });
  assert.strictEqual(l.body.telegram.status, "connected"); noSecrets(l.body, "AAEfakeToken");
});

test("Telegram: bad token, find chat via /start, send, no polling", async () => {
  assert.strictEqual((await run({ action: "tg.connect", token: "nonsense" })).status, 400);
  const bad = await run({ action: "tg.connect", token: "999999999:AAEfakeTokenForTestsOnly_zzzzzzzzzz" });
  assert.strictEqual(bad.body.ok, false); assert.match(bad.body.error, /BotFather/);
  await run({ action: "tg.connect", token: "123456789:AAEfakeTokenForTestsOnly_abcdefghij" });
  const noChat = await run({ action: "tg.send", text: "Здравей" });
  assert.strictEqual(noChat.body.ok, false); assert.match(noChat.body.error, /start/);
  const f = await run({ action: "tg.find_chat" });
  assert.strictEqual(f.body.ok, true); assert.strictEqual(f.body.chat.title, "Иван Петров");
  noSecrets(f.body, "555");
  const s = await run({ action: "tg.send", text: "Нов оглед утре в 10:00" });
  assert.strictEqual(s.body.ok, true); assert.strictEqual(s.body.message_id, 77);
  const sent = calls.filter((c) => /sendMessage$/.test(c.url)).pop();
  assert.deepStrictEqual(JSON.parse(sent.body), { chat_id: 555, text: "Нов оглед утре в 10:00" });
  const d = await run({ action: "tg.disconnect" });
  assert.strictEqual(d.body.ok, true); assert.ok(!secrets.has("conn:tg:" + UID));
});

test("Meta: page token → page + Instagram, posts with comments, publish FB text/photo and IG", async () => {
  const bad = await run({ action: "meta.connect", token: "BAD_TOKEN_xxxxxxxxxxxxxxxxxxxx" });
  assert.strictEqual(bad.body.ok, false); assert.match(bad.body.error, /невалиден или изтекъл/);
  const c = await run({ action: "meta.connect", token: "PAGE_TOKEN_xxxxxxxxxxxxxxxxxxxx" });
  assert.strictEqual(c.body.ok, true); assert.strictEqual(c.body.page.name, "Имоти Тест"); assert.deepStrictEqual(c.body.page.instagram, { username: "imoti_test" });
  noSecrets(c.body, "PAGE_TOKEN");
  const p = await run({ action: "meta.posts" });
  assert.strictEqual(p.body.posts[0].comments[0].text, "Цена?");
  const t = await run({ action: "meta.publish", message: "Нов имот в Шумен" });
  assert.strictEqual(t.body.facebook.id, "111_99");
  const ph = await run({ action: "meta.publish", message: "Снимка", photo_url: "https://imotinadezhda.bg/a.jpg", target: "both" });
  assert.strictEqual(ph.body.facebook.id, "111_100"); assert.strictEqual(ph.body.instagram.link, "https://instagram.com/p/m1");
  assert.strictEqual((await run({ action: "meta.publish", message: "x", photo_url: "http://insecure/a.jpg" })).status, 400);
  const ig = await run({ action: "meta.publish", message: "без снимка", target: "instagram" });
  assert.strictEqual(ig.status, 400);
  const chk = await run({ action: "check", id: "meta" });
  assert.strictEqual(chk.body.page.fans, 1200);
});

test("Meta: user token with several pages → choose → select", async () => {
  const c = await run({ action: "meta.connect", token: "USER_TOKEN_xxxxxxxxxxxxxxxxxxxx" });
  assert.strictEqual(c.body.connected, false); assert.strictEqual(c.body.choose.length, 2);
  noSecrets(c.body, "PAGE_TOKEN", "PAGE2_TOKEN", "USER_TOKEN");
  const l = await run({ action: "list" }); assert.strictEqual(l.body.meta.status, "choose");
  const s = await run({ action: "meta.select", page_id: "111" });
  assert.strictEqual(s.body.ok, true); assert.strictEqual(s.body.page.id, "111");
  assert.strictEqual((await run({ action: "list" })).body.meta.status, "connected");
});

test("n8n webhooks: https + SSRF, test and run with real status/response, redirects not followed", async () => {
  assert.strictEqual((await run({ action: "hooks.add", name: "x", url: "http://hooks.example.com/a" })).status, 400);
  assert.strictEqual((await run({ action: "hooks.add", name: "x", url: "https://evil.example.com/a" })).status, 400);
  const a = await run({ action: "hooks.add", name: "Нов клиент → n8n", url: "https://hooks.example.com/webhook/0f9a1c2b3d4e5f60718293a4b5c6d7e8" });
  assert.strictEqual(a.body.ok, true); assert.strictEqual(a.body.hook.target, "hooks.example.com/webhook/…d7e8");
  noSecrets(a.body, "0f9a1c2b3d4e5f60718293a4b5c6d7e8");
  const id = a.body.hook.id;
  const t = await run({ action: "hooks.test", id });
  assert.strictEqual(t.body.ok, true); assert.strictEqual(t.body.success, true); assert.strictEqual(t.body.status, 200); assert.strictEqual(t.body.response, "Workflow was started");
  const sentTest = calls.filter((c) => c.url.includes("hooks.example.com")).pop();
  assert.strictEqual(JSON.parse(sentTest.body).test, true); assert.strictEqual(sentTest.method, "POST");
  const r = await run({ action: "hooks.run", id, payload: { client: "Иван", phone: "0888" } });
  assert.strictEqual(r.body.status, 200);
  assert.deepStrictEqual(JSON.parse(calls.filter((c) => c.url.includes("hooks.example.com")).pop().body), { client: "Иван", phone: "0888" });
  assert.strictEqual((await run({ action: "hooks.run", id, payload: "{not json" })).status, 400);
  const rd = await run({ action: "hooks.add", name: "redir", url: "https://redir.example.com/x" });
  const rr = await run({ action: "hooks.test", id: rd.body.hook.id });
  assert.strictEqual(rr.body.ok, false); assert.match(rr.body.error, /пренасочва/);
  assert.ok(!calls.some((c) => c.url.includes("169.254")), "redirect target never requested");
  const l = await run({ action: "list" });
  assert.strictEqual(l.body.hooks.items.length, 2); assert.strictEqual(l.body.hooks.items[0].last.status, 200);
  await run({ action: "hooks.remove", id: rd.body.hook.id });
  assert.strictEqual((await run({ action: "list" })).body.hooks.items.length, 1);
});

test("MCP: initialize + session id + initialized + paginated tools/list (JSON and SSE) + tools/call over SSE", async () => {
  mcpSeen = [];
  const noKey = await run({ action: "mcp.add", url: "https://mcp.example.com/mcp" });
  assert.strictEqual(noKey.body.ok, false); assert.match(noKey.body.error, /401/);
  mcpSeen = [];
  const a = await run({ action: "mcp.add", name: "Тест MCP", url: "https://mcp.example.com/mcp", token: "mcp-secret" });
  assert.strictEqual(a.body.ok, true, JSON.stringify(a.body));
  assert.strictEqual(a.body.server.server.name, "test-mcp"); assert.strictEqual(a.body.server.server.version, "1.2.3");
  assert.deepStrictEqual(a.body.server.tools.map((t) => t.name), ["search_listings", "create_lead"]);
  assert.strictEqual(a.body.server.tools[0].readOnly, true); assert.strictEqual(a.body.server.tools[1].readOnly, false);
  assert.strictEqual(a.body.server.auth, "Bearer ••••cret"); noSecrets(a.body, "mcp-secret");
  assert.deepStrictEqual(mcpSeen, ["initialize:-:-", "notifications/initialized:sess-abc:2025-06-18", "tools/list:sess-abc:2025-06-18", "tools/list:sess-abc:2025-06-18", "DELETE:sess-abc"]);
  const call = await run({ action: "mcp.call", id: a.body.server.id, tool: "search_listings", args: '{"q":"Шумен"}' });
  assert.strictEqual(call.body.ok, true); assert.strictEqual(call.body.text, "Намерени 2 обяви за Шумен"); assert.strictEqual(call.body.is_error, false);
  assert.strictEqual((await run({ action: "mcp.call", id: a.body.server.id, tool: "x", args: "[1]" })).status, 400);
  const b = await run({ action: "mcp.add", name: "SSE", url: "https://sse.example.com/mcp", token: "mcp-secret" });
  assert.strictEqual(b.body.ok, true); assert.strictEqual(b.body.items.length, 2);
  const ref = await run({ action: "check", id: "mcp", item: b.body.server.id });
  assert.strictEqual(ref.body.server.tools.length, 2);
  await run({ action: "mcp.remove", id: b.body.server.id });
  assert.strictEqual((await run({ action: "list" })).body.mcp.items.length, 1);
});

test("SSE parser: multi-line data, CRLF, other messages before the response", async () => {
  const body = "event: message\r\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"x\"}\r\n\r\n: comment\n\ndata: {\"jsonrpc\":\"2.0\",\n" + "data: \"id\":3,\"result\":{\"ok\":1}}\n\n";
  const r = new Response(body, { headers: { "Content-Type": "text/event-stream" } });
  assert.deepStrictEqual(await T.readSse(r, 3, 100000), { jsonrpc: "2.0", id: 3, result: { ok: 1 } });
});

test("site logins: reads the cloud browser's sealed session, lists domains, forgets one", async () => {
  const CB = require("./_cloud-browser.js")._test;
  const blob = CB.seal(UID, { url: "https://www.imot.bg/moi-obiavi", cookies: [{ name: "s", value: "SECRETCOOKIE", domain: ".imot.bg" }, { name: "t", value: "x", domain: "www.imot.bg" }, { name: "g", value: "y", domain: ".google.com" }, { name: "u", value: "z", domain: "shop.example.co.uk" }], at: 1 });
  const l = await run({ action: "sites.list", session: blob });
  assert.deepStrictEqual(l.body.sites.map((s) => s.domain), ["imot.bg", "example.co.uk", "google.com"]);
  assert.strictEqual(l.body.sites[0].current, true); assert.strictEqual(l.body.sites[0].cookies, 2);
  noSecrets(l.body, "SECRETCOOKIE");
  const f = await run({ action: "sites.forget", session: blob, domain: "imot.bg" });
  assert.strictEqual(f.body.ok, true);
  const back = CB.unseal(UID, f.body.session);
  assert.ok(back, "the cloud browser can read the new session");
  assert.deepStrictEqual(back.cookies.map((c) => c.domain), [".google.com", "shop.example.co.uk"]); assert.strictEqual(back.url, "");
  assert.deepStrictEqual((await run({ action: "sites.list", session: "garbage" })).body.sites, []);
});

test("email status comes from /api/email's own record, masked", async () => {
  secrets.set("smtp:" + UID, { provider: "gmail", email: "ivan.petrov@gmail.com", pass: "abcd efgh ijkl mnop", at: "2026-12-01" });
  const l = await run({ action: "list" });
  assert.strictEqual(l.body.email.status, "connected"); assert.strictEqual(l.body.email.account, "iv•••@gmail.com"); assert.strictEqual(l.body.email.provider, "gmail");
  noSecrets(l.body, "abcd efgh", "ivan.petrov");
  secrets.delete("smtp:" + UID);
});

test("broken record (server key changed) shows an error, not a crash", async () => {
  secrets.set("conn:tg:" + UID, { v: 1, enc: "v1.AAAA" });
  const l = await run({ action: "list" });
  assert.strictEqual(l.body.telegram.status, "error"); assert.match(l.body.telegram.error, /свържете отново/);
  secrets.delete("conn:tg:" + UID);
});

test("Ted skills: sending needs a draft and confirm=true executes exactly the draft", async () => {
  const S = require("./_ted-skills.js");
  const ctx = { userId: UID };
  await run({ action: "tg.connect", token: "123456789:AAEfakeTokenForTestsOnly_abcdefghij" });
  await run({ action: "tg.find_chat" });
  await assert.rejects(S.tools["telegram.send"].run(ctx, { confirm: true }), /Няма подготвено/);
  const before = calls.filter((c) => /sendMessage$/.test(c.url)).length;
  const d = await S.tools["telegram.send"].run(ctx, { text: "Оглед в 10:00", confirm: false });
  assert.strictEqual(d.draft_saved, true); assert.match(d.ask, /пратя ли/); assert.ok(!/изпратя ли/.test(d.ask));
  assert.strictEqual(calls.filter((c) => /sendMessage$/.test(c.url)).length, before, "nothing sent without confirm");
  const s = await S.tools["telegram.send"].run(ctx, { confirm: true, text: "друг текст" });
  assert.strictEqual(s.sent, true);
  assert.strictEqual(JSON.parse(calls.filter((c) => /sendMessage$/.test(c.url)).pop().body).text, "Оглед в 10:00");
  await assert.rejects(S.tools["telegram.send"].run(ctx, { confirm: true }), /Няма подготвено/, "a draft runs once");
  // MCP: readOnly tool runs directly, the other needs confirm
  const list = await S.tools["connectors.list"].run(ctx, {});
  const srv = list.mcp.items[0];
  const ro = await S.tools["mcp.call"].run(ctx, { server: srv.name, tool: "search_listings", args_json: '{"q":"Варна"}' });
  assert.strictEqual(ro.text, "Намерени 2 обяви за Варна");
  const w = await S.tools["mcp.call"].run(ctx, { server: srv.name, tool: "create_lead", args_json: '{"q":"x"}' });
  assert.strictEqual(w.draft_saved, true);
  const w2 = await S.tools["mcp.call"].run(ctx, { confirm: true });
  assert.strictEqual(w2.tool, "create_lead");
  // automation
  const hk = list.hooks.items[0];
  const ad = await S.tools["automation.run"].run(ctx, { hook: hk.name, payload_json: '{"a":1}' });
  assert.strictEqual(ad.draft_saved, true);
  const ar = await S.tools["automation.run"].run(ctx, { confirm: true });
  assert.strictEqual(ar.status, 200);
});
