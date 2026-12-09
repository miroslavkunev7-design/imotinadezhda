// 0.2.1 – Real Claude (API ключ от console.anthropic.com) в програмата, „Тед (n8n)“ и семействата в менюто с модели.
import { describe, it, expect } from "vitest";
import { cleanConnectorArgs, createConnectors, CONNECTOR_ACTIONS } from "../../electron/backend/connectors.js";
import { createMockConnectors } from "../../src/mock/connectors.mock.js";
import { ANT_PROVIDER, isAnt, isN8n, familyOf, families } from "../../src/lib/ownModels.js";
import { provEm } from "../../src/lib/consts.js";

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

describe("model menu groups", () => {
  it("Ollama models are one „Ollama (Лама)“ group whatever their name; others go by family, order kept", () => {
    const list = [
      { id: "g1", name: "Gemini 3 Flash", provider: "gemini" },
      { id: "o1", name: "Llama 4", provider: "ollama" },
      { id: "o2", name: "Qwen 3", provider: "ollama" },
      { id: "or1", name: "Meta Llama 4 Scout", provider: "groq" },
      { id: "g2", name: "Gemini 3 Pro", provider: "gemini" },
    ];
    expect(familyOf(list[1])).toMatchObject({ id: "ollama", name: "Ollama (Лама)" });
    expect(familyOf(list[3]).id).toBe("llama");
    const f = families(list);
    expect(f.map((x) => x.id)).toEqual(["gemini", "ollama", "llama"]);
    expect(f[0].models.map((x) => x.id)).toEqual(["g1", "g2"]);
    expect(f[1].models.map((x) => x.id)).toEqual(["o1", "o2"]);
  });
  it("n8n and Real Claude models are told apart; both have their own icon", () => {
    expect(isN8n({ id: "n8n:groq", provider: "n8n" })).toBe(true);
    expect(isN8n({ id: "groq" })).toBe(false);
    expect(isAnt({ id: "ant:claude-x", provider: ANT_PROVIDER })).toBe(true);
    expect(provEm("anthropic_key")).not.toBe(provEm("unknown-xyz"));
    expect(provEm("n8n")).not.toBe(provEm("unknown-xyz"));
  });
});
