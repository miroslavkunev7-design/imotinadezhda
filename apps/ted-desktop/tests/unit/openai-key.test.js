// „Твоят ChatGPT Pro в Тед“: конекторът OpenAI · ChatGPT Pro кредити в MAIN/уеб (electron/backend/connectors.js –
// списъкът с позволени полета), тестовият конектор на мок моста и групата „Вашият ChatGPT Pro (API)“ в менюто с модели.
import { describe, it, expect } from "vitest";
import { cleanConnectorArgs, createConnectors, CONNECTOR_ACTIONS } from "../../electron/backend/connectors.js";
import { createMockConnectors } from "../../src/mock/connectors.mock.js";
import { OWN_GROUP, OWN_PROVIDER, isOwn, markModelsStale, takeModelsStale } from "../../src/lib/ownModels.js";
import { provEm } from "../../src/lib/consts.js";

const KEY = "sk-proj-TestKeyForUnitTestsOnly_0000000000wxyz";
function fakeSession(reply, signedIn = true) {
  const sent = [];
  return {
    sent,
    state: () => (signedIn ? { status: "signedIn", user: { id: "u1" } } : { status: "signedOut" }),
    authed: async (opts) => { sent.push(opts); return reply(opts); },
  };
}
const okJson = (json, status = 200) => ({ ok: status < 400, status, json });

describe("whitelist: the OpenAI actions pass with exactly their fields", () => {
  it("oai.connect keeps only the key, oai.disconnect nothing, check takes id openai", () => {
    expect(CONNECTOR_ACTIONS).toEqual(expect.arrayContaining(["oai.connect", "oai.disconnect", "check"]));
    expect(cleanConnectorArgs({ action: "oai.connect", key: KEY, org: "x", model: "y" })).toEqual({ action: "oai.connect", key: KEY });
    expect(cleanConnectorArgs({ action: "oai.disconnect", key: KEY })).toEqual({ action: "oai.disconnect" });
    expect(cleanConnectorArgs({ action: "check", id: "openai", item: "m1" })).toEqual({ action: "check", id: "openai", item: "m1" });
  });
  it("refuses a missing, non-string or oversized key (never truncated into another key)", () => {
    expect(cleanConnectorArgs({ action: "oai.connect" })).toBe(null);
    expect(cleanConnectorArgs({ action: "oai.connect", key: "" })).toBe(null);
    expect(cleanConnectorArgs({ action: "oai.connect", key: 12345 })).toBe(null);
    expect(cleanConnectorArgs({ action: "oai.connect", key: "sk-" + "a".repeat(500) })).toBe(null);
    expect(cleanConnectorArgs({ action: "check", id: "chatgpt" })).toBe(null);
  });
});

describe("routing: the key goes only to the site's connectors endpoint, with the long timeout", () => {
  it("oai.connect / check openai → /api/voice?fn=connectors (40 s), the reply is passed through masked", async () => {
    const s = fakeSession((o) => okJson(o.json.action === "oai.connect" ? { ok: true, connected: true, openai: { key: "sk-proj-••••wxyz", credits: "ok", models: ["GPT-6.2 Sol"] } } : { ok: true, openai: { key: "sk-proj-••••wxyz", credits: "empty" } }));
    const c = createConnectors({ session: s, cloud: null });
    const r = await c.call({ action: "oai.connect", key: KEY });
    expect(r).toEqual({ ok: true, connected: true, openai: { key: "sk-proj-••••wxyz", credits: "ok", models: ["GPT-6.2 Sol"] } });
    expect(s.sent[0]).toMatchObject({ url: "https://imotinadezhda.bg/api/voice?fn=connectors", method: "POST", json: { action: "oai.connect", key: KEY }, timeoutMs: 40000 });
    await c.call({ action: "check", id: "openai" });
    expect(s.sent[1].json).toEqual({ action: "check", id: "openai" }); expect(s.sent[1].timeoutMs).toBe(40000);
    await c.call({ action: "oai.disconnect" });
    expect(s.sent[2].json).toEqual({ action: "oai.disconnect" }); expect(s.sent[2].timeoutMs).toBe(20000);
  });
  it("the server's honest refusal is passed through; nothing leaves when signed out", async () => {
    const s = fakeSession(() => okJson({ ok: false, error: "OpenAI отказа ключа – невалиден, изтрит или изтекъл." }));
    expect(await createConnectors({ session: s }).call({ action: "oai.connect", key: KEY })).toMatchObject({ ok: false, code: "rejected", error: expect.stringMatching(/отказа ключа/) });
    const out = fakeSession(() => okJson({ ok: true }), false);
    expect(await createConnectors({ session: out }).call({ action: "oai.connect", key: KEY })).toMatchObject({ ok: false, code: "auth" });
    expect(out.sent).toHaveLength(0);
  });
});

describe("mock connector (test data)", () => {
  it("connect → masked key + models for the menu; errors for bad / admin / country; credits states; disconnect", async () => {
    const m = createMockConnectors();
    expect((await m.call({ action: "list" })).openai).toEqual({ status: "off" });
    expect(m.models()).toEqual([]);
    expect(await m.call({ action: "oai.connect", key: "hello" })).toMatchObject({ ok: false, status: 400 });
    expect(await m.call({ action: "oai.connect", key: "sk-admin-AdminKeyForUnitTests_000000000" })).toMatchObject({ ok: false, error: expect.stringMatching(/административен/) });
    expect(await m.call({ action: "oai.connect", key: "sk-proj-BADkeyForUnitTestsOnly_0000000" })).toMatchObject({ ok: false, error: expect.stringMatching(/отказа ключа/) });
    expect(await m.call({ action: "oai.connect", key: "sk-proj-COUNTRYkeyForUnitTests_000000" })).toMatchObject({ ok: false, error: expect.stringMatching(/държава/) });
    const e = await m.call({ action: "oai.connect", key: "sk-proj-EMPTYkeyForUnitTests_00000000" });
    expect(e.openai).toMatchObject({ credits: "empty", note: expect.stringMatching(/свършиха/) });
    const r = await m.call({ action: "oai.connect", key: KEY });
    expect(r.openai).toMatchObject({ key: "sk-proj-••••wxyz", credits: "ok", models: ["GPT-6.2 Sol", "GPT-6.2 Astra", "GPT-6.1 Terra", "GPT-6 Luna"] });
    expect(JSON.stringify(await m.call({ action: "list" }))).not.toContain("TestKeyForUnitTests");
    expect((await m.call({ action: "check", id: "openai" })).openai.credits).toBe("ok");
    expect(m.models().map((x) => x.id)).toEqual(["oai:gpt-6.2-sol", "oai:gpt-6.2-astra", "oai:gpt-6.1-terra", "oai:gpt-6-luna"]);
    expect(m.models().every((x) => x.provider === OWN_PROVIDER && isOwn(x))).toBe(true);
    await m.call({ action: "oai.disconnect" });
    expect(m.models()).toEqual([]);
    expect((await m.call({ action: "list" })).openai.status).toBe("off");
  });
});

describe("model menu helpers", () => {
  it("the group, the key emoji and a one-shot fresh reload after the key changed", () => {
    expect(OWN_GROUP).toBe("Вашият ChatGPT Pro (API)");
    expect(provEm("openai_key")).toBe("🔑");
    expect(provEm("openai")).toBe("⚪"); // the server's own OpenAI models stay as they were
    expect(isOwn({ provider: "gemini" })).toBe(false);
    expect(takeModelsStale()).toBe(false);
    markModelsStale();
    expect(takeModelsStale()).toBe(true);
    expect(takeModelsStale()).toBe(false);
  });
});
