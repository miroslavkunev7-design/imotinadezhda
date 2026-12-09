// Плъгини → Конектори (§24.2): клиентът в MAIN/уеб (electron/backend/connectors.js), сайтовете с вход в cloud.js
// и тестовите конектори на мок моста (src/mock/connectors.mock.js).
import { describe, it, expect } from "vitest";
import { cleanConnectorArgs, createConnectors, CONNECTOR_ACTIONS } from "../../electron/backend/connectors.js";
import { createCloud } from "../../electron/backend/cloud.js";
import { createMockConnectors } from "../../src/mock/connectors.mock.js";

function fakeSession(reply, signedIn = true) {
  const sent = [];
  return {
    sent,
    state: () => (signedIn ? { status: "signedIn", user: { id: "u1" } } : { status: "signedOut" }),
    authed: async (opts) => { sent.push(opts); return reply(opts); },
  };
}
const okJson = (json, status = 200) => ({ ok: status < 400, status, json });

describe("cleanConnectorArgs", () => {
  it("keeps only the known fields of each action, with limits", () => {
    expect(cleanConnectorArgs({ action: "tg.send", text: "Здравей", chat_id: 5, token: "x" })).toEqual({ action: "tg.send", text: "Здравей" });
    expect(cleanConnectorArgs({ action: "hooks.add", name: "A", url: "https://x.example/w", extra: 1 })).toEqual({ action: "hooks.add", name: "A", url: "https://x.example/w" });
    expect(cleanConnectorArgs({ action: "meta.publish", message: "m", target: "evil" })).toEqual({ action: "meta.publish", message: "m" });
    expect(cleanConnectorArgs({ action: "check", id: "meta" })).toEqual({ action: "check", id: "meta" });
  });
  it("refuses unknown actions, missing required fields and oversized JSON", () => {
    expect(cleanConnectorArgs({ action: "rm -rf" })).toBe(null);
    expect(cleanConnectorArgs(null)).toBe(null);
    expect(cleanConnectorArgs({ action: "tg.send" })).toBe(null);
    expect(cleanConnectorArgs({ action: "check", id: "email" })).toBe(null);
    expect(cleanConnectorArgs({ action: "hooks.run", id: "h1", payload: { a: "x".repeat(60000) } })).toBe(null);
    expect(cleanConnectorArgs({ action: "mcp.call", id: "m1", tool: "t", args: [1, 2] })).toBe(null);
  });
  it("covers every action of the server and of the mock", async () => {
    for (const a of ["list", "check", "email.get", "email.set", "email.test", "email.delete", "meta.connect", "meta.select", "meta.posts", "meta.publish", "meta.disconnect", "tg.connect", "tg.find_chat", "tg.send", "tg.disconnect", "hooks.add", "hooks.remove", "hooks.test", "hooks.run", "mcp.add", "mcp.remove", "mcp.refresh", "mcp.call", "sites.list", "sites.forget"]) expect(CONNECTOR_ACTIONS).toContain(a);
  });
});

describe("createConnectors", () => {
  it("routes connector actions to /api/voice?fn=connectors and e-mail to /api/email (same actions as the CRM)", async () => {
    const s = fakeSession(() => okJson({ ok: true, email: { status: "off" } }));
    const c = createConnectors({ session: s, cloud: null });
    expect(await c.call({ action: "list" })).toEqual({ ok: true, email: { status: "off" } });
    expect(s.sent[0].url).toBe("https://imotinadezhda.bg/api/voice?fn=connectors");
    expect(s.sent[0].json).toEqual({ action: "list" });
    await c.call({ action: "email.test", provider: "gmail", email: "a@b.bg", password: "" });
    expect(s.sent[1].url).toBe("https://imotinadezhda.bg/api/email");
    expect(s.sent[1].json).toEqual({ action: "test", provider: "gmail", email: "a@b.bg", password: "" });
  });
  it("passes the server's refusal through, without inventing success", async () => {
    const s = fakeSession(() => okJson({ ok: false, error: "Telegram отказа ключа на бота" }));
    const r = await createConnectors({ session: s }).call({ action: "tg.connect", token: "123:abc" });
    expect(r).toMatchObject({ ok: false, error: "Telegram отказа ключа на бота", code: "rejected" });
    const s2 = fakeSession(() => okJson({ ok: false, error: "Невалиден адрес." }, 400));
    expect(await createConnectors({ session: s2 }).call({ action: "hooks.add", name: "a", url: "x" })).toMatchObject({ ok: false, code: "http", status: 400 });
  });
  it("an outward action cut off after sending says it may have run; a read does not", async () => {
    const boom = () => { const e = new Error("timeout"); e.code = "timeout"; e.sent = true; throw e; };
    const r = await createConnectors({ session: fakeSession(boom) }).call({ action: "tg.send", text: "x" });
    expect(r).toMatchObject({ ok: false, maybeExecuted: true });
    const r2 = await createConnectors({ session: fakeSession(boom) }).call({ action: "list" });
    expect(r2.maybeExecuted).toBeUndefined(); expect(r2.code).toBe("timeout");
  });
  it("nothing leaves when signed out or the action is invalid", async () => {
    const s = fakeSession(() => okJson({ ok: true }), false);
    expect(await createConnectors({ session: s }).call({ action: "list" })).toMatchObject({ ok: false, code: "auth" });
    expect(await createConnectors({ session: s }).call({ action: "nope" })).toMatchObject({ ok: false, code: "invalid" });
    expect(s.sent).toHaveLength(0);
  });
});

describe("cloud.sites / cloud.forget (Сайтове с вход)", () => {
  it("sends the sealed session only to the site, keeps the new one and closes the warm server tab", async () => {
    let blob = "v1.OLD";
    const store = { get: () => blob, set: (_u, v) => { blob = v; } };
    const s = fakeSession((o) => {
      if (o.json.action === "sites.list") return okJson({ ok: true, sites: [{ domain: "imot.bg", cookies: 3, current: true }], url: "imot.bg" });
      if (o.json.action === "sites.forget") return okJson({ ok: true, session: "v1.NEW", sites: [], forgot: "imot.bg" });
      if (o.json.action === "reset") return okJson({ ok: true, session: null });
      return okJson({ ok: false }, 400);
    });
    const cloud = createCloud({ session: s, store });
    const l = await cloud.sites();
    expect(l).toEqual({ ok: true, sites: [{ domain: "imot.bg", cookies: 3, current: true }], url: "imot.bg" });
    expect(s.sent[0].json).toEqual({ action: "sites.list", session: "v1.OLD" });
    const f = await cloud.forget("imot.bg");
    expect(f).toMatchObject({ ok: true, sites: [], forgot: "imot.bg" });
    expect(s.sent.map((x) => x.url)).toEqual(["https://imotinadezhda.bg/api/voice?fn=connectors", "https://imotinadezhda.bg/api/voice?fn=connectors", "https://imotinadezhda.bg/api/voice?fn=browser"]);
    expect(blob).toBe("v1.NEW");
  });
  it("no saved session → empty list without any request", async () => {
    const s = fakeSession(() => okJson({ ok: true }));
    const cloud = createCloud({ session: s, store: { get: () => null, set: () => {} } });
    expect(await cloud.sites()).toEqual({ ok: true, sites: [], url: "" });
    expect(s.sent).toHaveLength(0);
  });
});

describe("mock connectors (test data)", () => {
  it("starts disconnected, connects with test data and marks it as test", async () => {
    const m = createMockConnectors();
    const l = await m.call({ action: "list" });
    expect(l.telegram.status).toBe("off"); expect(l.meta.status).toBe("off");
    const t = await m.call({ action: "tg.connect", token: "123456789:AAEfakeTokenForTestsOnly_abcdefghij" });
    expect(t.bot.name).toBe("Тестов бот");
    expect((await m.call({ action: "tg.send", text: "x" })).ok).toBe(false); // чатът още не е намерен
    await m.call({ action: "tg.find_chat" });
    expect(await m.call({ action: "tg.send", text: "x" })).toMatchObject({ ok: true, sent: true });
    const h = await m.call({ action: "hooks.add", name: "A", url: "http://x" });
    expect(h.ok).toBe(false);
    const meta = await m.call({ action: "meta.connect", token: "USER_xxxxxxxxxxxxxxxxxxxxxxx" });
    expect(meta.choose).toHaveLength(2);
    expect((await m.call({ action: "meta.select", page_id: "1000" })).page.name).toMatch(/Тестова/);
  });
});
