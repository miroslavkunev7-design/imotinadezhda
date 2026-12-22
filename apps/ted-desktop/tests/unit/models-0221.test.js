// Какво се избира в чата (Onyx 7.3 и агентите от n8n) и ключът за Claude, който може само да се изтрие (0.2.1).
import { describe, it, expect } from "vitest";
import { cleanConnectorArgs, createConnectors, CONNECTOR_ACTIONS } from "../../electron/backend/connectors.js";
import { createMockConnectors } from "../../src/mock/connectors.mock.js";
import { ANT_PROVIDER, OWN_PROVIDER, chatModels, isAnt, isN8n, isOnyx } from "../../src/lib/ownModels.js";
import { ONYX_ID, ONYX_NAME, REAL_GPT, provEm } from "../../src/lib/consts.js";
import { retryOffered } from "../../src/lib/chat.js";

const KEY = "sk-ant-api03-TestKeyForUnitTestsOnly_00000000wxyz";
function fakeSession(reply) {
  const sent = [];
  return { sent, state: () => ({ status: "signedIn", user: { id: "u1" } }), authed: async (opts) => { sent.push(opts); return reply(opts); } };
}
const okJson = (json, status = 200) => ({ ok: status < 400, status, json });

describe("Real Claude: the key actions in MAIN", () => {
  it("ant.connect keeps only the key, ant.disconnect nothing, check takes id anthropic", () => {
    expect(CONNECTOR_ACTIONS).toEqual(expect.arrayContaining(["ant.connect", "ant.disconnect"]));
    expect(cleanConnectorArgs({ action: "ant.connect", key: KEY, model: "x" })).toEqual({ action: "ant.connect", key: KEY });
    expect(cleanConnectorArgs({ action: "ant.disconnect", key: KEY })).toEqual({ action: "ant.disconnect" });
    expect(cleanConnectorArgs({ action: "check", id: "anthropic" })).toEqual({ action: "check", id: "anthropic" });
    expect(cleanConnectorArgs({ action: "ant.connect" })).toBe(null);
    expect(cleanConnectorArgs({ action: "ant.connect", key: "" })).toBe(null);
    expect(cleanConnectorArgs({ action: "ant.connect", key: 1 })).toBe(null);
    expect(cleanConnectorArgs({ action: "ant.connect", key: "sk-ant-" + "a".repeat(500) })).toBe(null);
  });

  it("ant.connect goes only to the site's connectors endpoint with the long timeout; the reply comes back masked", async () => {
    const s = fakeSession(() => okJson({ ok: true, connected: true, anthropic: { key: "sk-ant-api03-••••wxyz", credits: "ok", models: ["Claude X"] } }));
    const c = createConnectors({ session: s });
    const r = await c.call({ action: "ant.connect", key: KEY });
    expect(r).toMatchObject({ ok: true, connected: true, anthropic: { key: "sk-ant-api03-••••wxyz" } });
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0].url).toMatch(/\/api\/voice\?fn=connectors$/);
    expect(s.sent[0].json).toEqual({ action: "ant.connect", key: KEY });
    expect(s.sent[0].timeoutMs).toBeGreaterThanOrEqual(30000);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });
});

describe("Real Claude: the test connector of the mock bridge", () => {
  it("refuses a Claude Pro/Max subscription token and an admin key, connects an API key, lists its models", async () => {
    const m = createMockConnectors();
    const oat = await m.call({ action: "ant.connect", key: "sk-ant-oat01-" + "x".repeat(30) });
    expect(oat.ok).toBe(false);
    expect(oat.error).toMatch(/Claude Pro\/Max/);
    expect((await m.call({ action: "ant.connect", key: "sk-ant-admin01-" + "x".repeat(30) })).ok).toBe(false);
    expect(m.keys().anthropic).toBe("off");
    const ok = await m.call({ action: "ant.connect", key: KEY });
    expect(ok).toMatchObject({ ok: true, connected: true });
    expect(JSON.stringify(ok)).not.toContain(KEY);
    expect(m.keys().anthropic).toBe("connected");
    expect(m.models().filter(isAnt).map((x) => x.name)).toEqual(expect.arrayContaining(["Тест Claude Opus"]));
    await m.call({ action: "ant.disconnect" });
    expect(m.keys().anthropic).toBe("off");
    expect(m.models().filter(isAnt)).toHaveLength(0);
  });
});

describe("what the chat offers", () => {
  const list = [
    { id: "onyx-7.3", name: "Onyx 7.3 (лично наш)", provider: "onyx" },
    { id: "g1", name: "Gemini 3 Flash", provider: "gemini" },
    { id: "o1", name: "Llama 4", provider: "ollama" },
    { id: "x1", name: "Grok", provider: "xai" },
    { id: "or1", name: "Meta Llama 4 Scout", provider: "openrouter" },
    { id: "oai:gpt-6.2-sol", name: "GPT-6.2 Sol", provider: OWN_PROVIDER },
    { id: "ant:claude-x", name: "Claude X", provider: ANT_PROVIDER },
    { id: "n8n:groq", name: "Groq GPT-OSS 120B", provider: "n8n" },
    { id: "n8n:claude", name: "Claude", provider: "n8n" },
  ];
  it("only our Onyx and the n8n agents, even when a server still lists other models; Real GPT is off", () => {
    expect(REAL_GPT).toBe(false);
    expect(ONYX_ID).toBe("onyx-7.3");
    expect(ONYX_NAME).toBe("Onyx 7.3 (лично наш)");
    expect(chatModels(list).map((m) => m.id)).toEqual(["onyx-7.3", "n8n:groq", "n8n:claude"]);
    expect(chatModels(null)).toEqual([]);
    expect(isOnyx({ id: "n8n:onyx" })).toBe(false);
  });
  it("n8n and Real Claude models are told apart; each has its own icon", () => {
    expect(isN8n({ id: "n8n:groq", provider: "n8n" })).toBe(true);
    expect(isN8n({ id: "groq" })).toBe(false);
    expect(isAnt({ id: "ant:claude-x", provider: ANT_PROVIDER })).toBe(true);
    for (const p of ["anthropic_key", "n8n", "onyx"]) expect(provEm(p), p).not.toBe(provEm("unknown-xyz"));
  });
  it("a failure that will not change is retried only after an n8n agent is chosen", () => {
    const m = (code) => ({ role: "assistant", engine: "server", text: "", retry: "u", error: { text: "x", code } });
    for (const code of ["onyx_offline", "onyx_busy", "onyx_timeout"]) expect(retryOffered(m(code)), code).toBe(true);
    for (const code of ["onyx_not_configured", "onyx_auth", "onyx_too_long"]) {
      expect(retryOffered(m(code)), code).toBe(false);
      expect(retryOffered(m(code), true), code).toBe(true);
    }
  });
});
