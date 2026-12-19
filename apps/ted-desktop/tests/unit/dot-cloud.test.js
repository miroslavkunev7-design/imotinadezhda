// 0.1.13.4 – Дот: настройките (cleanSettingsPatch), аргументите към облачния браузър (cleanCloudArgs, createCloud) и
// сървърните предпазители на api/_cloud-browser.js (публичен адрес, криптирана сесия) – без да се стартира браузър.
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { cleanSettingsPatch } from "../../electron/ipc.js";
import { cleanCloudArgs, createCloud } from "../../electron/backend/cloud.js";

const require = createRequire(import.meta.url);

describe("cleanSettingsPatch: tabPins и dot", () => {
  it("закачени: само познатите инструменти, най-много 2", () => {
    expect(cleanSettingsPatch({ tabPins: ["library", "evil", "projects", "agents"] }).tabPins).toEqual(["library", "projects"]);
    expect(cleanSettingsPatch({ tabPins: "x" }).tabPins).toEqual(["projects"]);
  });
  it("Дот: граници и позволени стойности", () => {
    const d = cleanSettingsPatch({ dot: { name: "Н".repeat(40), handle: "<script>", look: { shape: "round", color: "#7a1f2b", hat: "url(javascript:x)", evil: "y" },
      behavior: "a\nb", rules: [{ text: "Имейл", kind: "zzz" }, { text: "" }], computer: "always", device: "desktop", paused: "yes", created: 5 } }).dot;
    expect(d.name).toHaveLength(24);
    expect(d.handle).toBe("@dot");
    expect(d.look).toEqual({ shape: "round", color: "#7a1f2b" });
    expect(d.behavior).toBe("a\nb");
    expect(d.rules).toEqual([{ text: "Имейл", kind: "ask" }]);
    expect(d.computer).toBe("auto");
    expect(d.device).toBe("desktop");
    expect(d.paused).toBe(false);
    expect(d.created).toBe(5);
    expect(cleanSettingsPatch({ dot: null }).dot).toBe(null);
  });
});

describe("cleanCloudArgs", () => {
  it("непознато действие или празна цел → null", () => {
    expect(cleanCloudArgs({ action: "eval" })).toBe(null);
    expect(cleanCloudArgs({ action: "agent", goal: "  " })).toBe(null);
    expect(cleanCloudArgs({ action: "key", key: "F12" })).toBe(null);
  });
  it("само познатите полета стигат до сървъра", () => {
    const a = cleanCloudArgs({ action: "agent", goal: "намери", history: [{ action: "goto", url: "u", extra: 1 }], session: "v1.x", cookie: "y" });
    expect(a).toEqual({ action: "agent", device: "phone", goal: "намери", behavior: undefined, url: undefined, history: [{ action: "goto", i: undefined, url: "u", text: undefined, say: undefined }] });
    expect(cleanCloudArgs({ action: "scroll", dy: 99999 }).dy).toBe(4000);
  });
  it("Stage 09 actions keep inbox filters", () => {
    const a = cleanCloudArgs({ action: "room_inbox", room_id: "r1", to_teammate: "t1", queued: true, extra: "drop" });
    expect(a).toMatchObject({ action: "room_inbox", room_id: "r1", to_teammate: "t1", queued: true });
    expect(a.extra).toBeUndefined();
    expect(cleanCloudArgs({ action: "subagent_list" }).action).toBe("subagent_list");
  });
});

describe("createCloud", () => {
  const signedIn = (resp, seen) => ({
    state: () => ({ status: "signedIn", user: { id: "u1" } }),
    authed: async (req) => { seen.push(req); return resp; },
  });
  it("пази сесията (непрозрачна) и не я връща към страницата", async () => {
    const seen = [];
    const store = new Map();
    const c = createCloud({ session: signedIn({ ok: true, status: 200, json: { ok: true, session: "v1.abc", shot: "data:image/jpeg;base64,AA", url: "https://x" } }, seen),
      store: { get: (u) => store.get(u) || null, set: (u, v) => (v ? store.set(u, v) : store.delete(u)) } });
    const r = await c.call({ action: "look" });
    expect(r.session).toBeUndefined();
    expect(r.shot).toMatch(/^data:image\/jpeg/);
    expect(store.get("u1")).toBe("v1.abc");
    await c.call({ action: "look" });
    expect(seen[1].json.session).toBe("v1.abc");
    expect(seen[0].url).toMatch(/\/api\/voice\?fn=browser$/);
  });
  it("излязъл служител → auth, без заявка", async () => {
    const seen = [];
    const c = createCloud({ session: { state: () => ({ status: "signedOut" }), authed: async (r) => { seen.push(r); return {}; } } });
    expect((await c.call({ action: "look" })).code).toBe("auth");
    expect(seen).toHaveLength(0);
  });
});

describe("api/_cloud-browser.js предпазители", () => {
  process.env.CLOUD_BROWSER_SECRET = "test-secret";
  const cb = require("../../../../api/_cloud-browser.js")._test;
  it("вътрешни адреси са забранени", async () => {
    expect(await cb.publicUrl("http://127.0.0.1/")).toBe(null);
    expect(await cb.publicUrl("http://169.254.169.254/latest/meta-data")).toBe(null);
    expect(await cb.publicUrl("http://localhost:3000")).toBe(null);
    expect(await cb.publicUrl("file:///etc/passwd")).toBe(null);
    expect(await cb.publicUrl("https://user:pw@example.com")).toBe(null);
    expect(await cb.publicUrl("http://[::1]/")).toBe(null);
    expect(cb.privateIp("10.1.2.3")).toBe(true);
    expect(cb.privateIp("8.8.8.8")).toBe(false);
  });
  it("сесията е криптирана и вързана за служителя", () => {
    const blob = cb.seal("u1", { cookies: [{ name: "a", value: "secret" }], url: "https://x" });
    expect(blob.startsWith("v1.")).toBe(true);
    expect(blob).not.toContain("secret");
    expect(cb.unseal("u1", blob)).toEqual({ cookies: [{ name: "a", value: "secret" }], url: "https://x" });
    expect(cb.unseal("u2", blob)).toBe(null);
    expect(cb.unseal("u1", blob.slice(0, -4) + "AAAA")).toBe(null);
  });
});
