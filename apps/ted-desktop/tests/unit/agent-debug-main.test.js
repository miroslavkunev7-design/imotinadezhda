// Debug round 0.1.11 (MAIN): every test here failed on the code before its fix. All fakes; nothing leaves the machine.
import { describe, it, expect } from "vitest";
import os from "node:os";
import { createAgent, URL_REFUSED, URL_REFUSED_SITE } from "../../electron/agent/loop.js";
import { guardTools } from "../../electron/agent/gate.js";
import { createUploads } from "../../electron/agent/uploads.js";
import { STAFF_TOOLS } from "../../electron/agent/tools-spec.js";
import { consumeStream } from "../../electron/realgpt/responses.js";
import { createRealGpt, CANCEL_TTL_MS } from "../../electron/realgpt/index.js";
import { createTools } from "../../electron/backend/tools.js";
import { createAssistant, normalize } from "../../electron/backend/assistant.js";
import { createBrowser } from "../../electron/browse/net.js";
import { createPages, robotsAllows } from "../../electron/browse/page.js";
import { extractImages, extractLinks } from "../../electron/browse/extract.js";
import { createFiles, sniffKind } from "../../electron/files.js";
import { readDocument } from "../../electron/docs/read.js";
import { createProjects, ZIP_MAX_FILES } from "../../electron/projects.js";

const enc = new TextEncoder();
const sse = (obj) => `event: ${obj.type}\ndata: ${JSON.stringify(obj)}\n\n`;
const streamOf = (text) => new ReadableStream({ start(c) { c.enqueue(enc.encode(text)); c.close(); } });

async function round({ text = "", calls = [], reasoning = true, incomplete = false } = {}) {
  const items = [];
  if (reasoning) items.push({ type: "reasoning", id: "rs_1", summary: [], encrypted_content: "ENC" });
  if (text) items.push({ type: "message", id: "msg_1", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] });
  calls.forEach((c, i) => items.push({ type: "function_call", id: `fc_${i}`, call_id: `call_${i}`, namespace: "ted", name: c.name, arguments: typeof c.raw === "string" ? c.raw : JSON.stringify(c.args || {}), status: "completed" }));
  let wire = "";
  if (text) wire += sse({ type: "response.output_text.delta", delta: text });
  for (const it of items) wire += sse({ type: "response.output_item.done", item: it });
  wire += incomplete
    ? sse({ type: "response.incomplete", response: { model: "gpt-test", status: "incomplete", incomplete_details: { reason: "max_output_tokens" } } })
    : sse({ type: "response.completed", response: { model: "gpt-test", status: "completed", output: items } });
  return consumeStream(streamOf(wire));
}

const manifest = STAFF_TOOLS.map((name) => ({ name, description: `описание ${name}` }));
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(20_000).fill(3)]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBPVP8 "), Buffer.alloc(40, 1)]);

function fakeFiles() {
  const map = new Map();
  let n = 0;
  return {
    map,
    add: ({ name, mime, data, origin, ...rest }) => {
      const id = `file${String(++n).padStart(6, "0")}`;
      const ref = { id, name, mime: mime || "application/octet-stream", size: data.length, kind: /^image\//.test(mime) ? "image" : /pdf/.test(mime || "") ? "pdf" : "other", origin, createdAt: "2026-11-17T10:00:00.000Z", ...Object.fromEntries(Object.entries(rest).filter(([k, v]) => ["chatId", "caseId", "savedTo", "crm"].includes(k) && v !== undefined)) };
      map.set(id, { ref, bytes: Buffer.from(data) });
      return { ok: true, file: { ...ref } };
    },
    get: (id) => map.get(id) || null,
    ref: (id) => (map.get(id) ? { ...map.get(id).ref } : null),
    update: (id, patch) => { const m = map.get(id); m.ref = { ...m.ref, ...patch }; return m.ref; },
    extract: async () => ({ ok: false, error: "не" }),
  };
}

// The agent with scripted rounds, a recording CRM and auto-answered cards (approvals[] in order, default allow).
function env({ rounds = [], toolsAnswer, approvals = [], fileStore, httpImpl, pagesImpl, projects, now, roleOk = true, answerDelay = 0 } = {}) {
  const bodies = [];
  const events = [];
  const toolCalls = [];
  const store = fileStore || fakeFiles();
  let i = 0;
  const stream = async (body, prefix) => {
    bodies.push(structuredClone(body));
    const next = rounds[i++];
    if (!next) throw new Error("no more rounds scripted");
    const r = typeof next === "function" ? await next(body, prefix) : next;
    return r.ok === false ? r : { ok: true, outcome: r };
  };
  const tools = guardTools({
    manifest: async () => manifest,
    rolePrompt: async (id) => (roleOk && id === "rent" ? { name: "Наеми", prompt: "Ти си специалист по наеми." } : null),
    call: async (tool, input, opts) => {
      toolCalls.push([tool, structuredClone(input), opts]);
      return toolsAnswer ? toolsAnswer(tool, input, toolCalls.length, opts) : { ok: true, result: { ok: 1 } };
    },
  });
  const session = { authed: async (o) => (/object\/sign/.test(o.url) ? { ok: true, status: 200, json: o.json.paths.map((p) => ({ path: p, signedURL: `/object/sign/nd-files/${p}?token=t` })) } : { status: 200, ok: true, text: "{}" }) };
  const uploads = createUploads({ session, files: store, now: () => new Date(Date.UTC(2026, 10, 17)) });
  const httpSeen = [];
  const http = httpImpl || { request: async (opts) => (httpSeen.push(opts), { status: 200, ok: true, headers: { "content-type": "application/pdf" }, buffer: Buffer.from("%PDF-1.4 server file").buffer }) };
  let agent;
  const emit = (ev) => {
    events.push(ev);
    if (ev.type === "approval") {
      const d = approvals.shift() || { decision: "allow" };
      if (d.decision !== "none") setTimeout(() => agent.approve({ requestId: "r1", approvalId: ev.approval.id, ...d }), answerDelay);
    }
  };
  agent = createAgent({
    tools, files: store, uploads, http, confirm: async () => true, projects,
    search: async ({ query }) => ({ ok: true, query, results: [{ title: "Обява", url: "https://imoti.example.com/1", snippet: "" }] }),
    pages: pagesImpl || { readPage: async ({ url }) => ({ ok: true, url, title: "t", text: "x", truncated: false, links: [], images: [], phones: [], emails: [], prices: [] }), fetchImage: async () => ({ ok: false, error: "no" }) },
    getSettings: () => ({}), newId: (() => { let n = 0; return () => `id${++n}`; })(),
    ...(now ? { now } : {}),
  });
  const run = (extra = {}) => agent.run({ requestId: "r1", model: "gpt-test", messages: [{ role: "user", text: "Намери тристаен в Шумен" }], stream, emit, ...extra });
  return { run, bodies, events, toolCalls, agent, store, httpSeen };
}
const outputs = (body) => body.input.filter((x) => x.type === "function_call_output").map((x) => JSON.parse(x.output));

describe("„Спри“ stops the rest of the round (confirmed #0 / new #1)", () => {
  it("allow_all + Stop during the first write: the later writes of the round never run", async () => {
    const ctl = new AbortController();
    const e = env({
      rounds: [
        await round({ calls: ["А", "Б", "В"].map((name) => ({ name: "crm", args: { tool: "clients.create", input: { name } } })) }),
        await round({ text: "x" }),
      ],
      approvals: [{ decision: "allow_all" }],
      toolsAnswer: (tool, input) => { if (input.name === "А") ctl.abort(); return { ok: true, result: { id: input.name } }; },
    });
    const r = await e.run({ signal: ctl.signal });
    expect(r.code).toBe("aborted");
    expect(e.toolCalls.map(([, i]) => i.name)).toEqual(["А"]);
    expect(r.steps.filter((s) => s.status === "ok")).toHaveLength(1); // the write done before Stop stays in the steps
  });

  it("reads after Stop: no further search, page read or file download; reads carry the signal, writes do not", async () => {
    const ctl = new AbortController();
    const e = env({
      rounds: [
        await round({ calls: [
          { name: "crm", args: { tool: "clients.search", input: { query: "А" } } },
          { name: "crm", args: { tool: "clients.search", input: { query: "Б" } } },
          { name: "read_page", args: { url: "https://imoti.example.com/1" } },
          { name: "crm", args: { tool: "documents.download_link", input: { id: "d1" } } },
        ] }),
        await round({ text: "x" }),
      ],
      toolsAnswer: (tool, input) => { if (input.query === "А") ctl.abort(); return { ok: true, result: {} }; },
    });
    const r = await e.run({ signal: ctl.signal, messages: [{ role: "user", text: "виж https://imoti.example.com/1" }] });
    expect(r.code).toBe("aborted");
    expect(e.toolCalls.map(([t, i]) => `${t}:${i.query || i.id}`)).toEqual(["clients.search:А"]);
    expect(e.toolCalls[0][2] && e.toolCalls[0][2].signal).toBe(ctl.signal);
    expect(e.httpSeen).toHaveLength(0);
    expect(e.events.filter((x) => x.type === "approval")).toHaveLength(0);
  });

  it("a write is sent without the signal (an in-flight write is never cut off)", async () => {
    const e = env({ rounds: [await round({ calls: [{ name: "crm", args: { tool: "clients.create", input: { name: "А" } } }] }), await round({ text: "ok" })] });
    await e.run({ signal: new AbortController().signal });
    expect(e.toolCalls[0][2]).toBeUndefined();
  });

  it("Stop during the upload of a chat file: the upload gets the signal and the CRM write is never sent", async () => {
    const files = fakeFiles();
    const id = files.add({ name: "скица.jpg", mime: "image/jpeg", data: JPEG }).file.id;
    const ctl = new AbortController();
    const seen = [];
    const session = { authed: (o) => new Promise((_, reject) => { seen.push(o); o.signal.addEventListener("abort", () => reject(Object.assign(new Error("спряно"), { code: "aborted" }))); setTimeout(() => ctl.abort(), 5); }) };
    const calls = [];
    const rounds = [await round({ calls: [{ name: "crm", args: { tool: "files.attach", input: { path: `file:${id}`, client_id: "cl-1" } } }] }), await round({ text: "ok" })];
    let agent;
    agent = createAgent({
      tools: { manifest: async () => manifest, rolePrompt: async () => null, call: async (t, i) => { calls.push(t); return { ok: true, result: {} }; } },
      files, uploads: createUploads({ session, files }), http: {}, confirm: async () => true,
    });
    let k = 0;
    const r = await agent.run({ requestId: "r1", model: "gpt-test", messages: [{ role: "user", text: "запиши", files: [id] }], signal: ctl.signal,
      emit: (ev) => { if (ev.type === "approval") setTimeout(() => agent.approve({ requestId: "r1", approvalId: ev.approval.id, decision: "allow" }), 0); },
      stream: async () => ({ ok: true, outcome: rounds[k++] }) });
    expect(r.code).toBe("aborted");
    expect(seen[0].signal).toBe(ctl.signal);
    expect(calls).toEqual([]);
  });

  it("browser.get and readPage with an already aborted signal send nothing, and robots.txt is not remembered as allowed", async () => {
    const urls = [];
    const browser = createBrowser({
      fetchImpl: async (url) => { urls.push(url); return new Response(url.endsWith("robots.txt") ? "User-agent: *\nDisallow: /\n" : "<html><title>x</title></html>", { status: 200, headers: { "content-type": url.endsWith("robots.txt") ? "text/plain" : "text/html" } }); },
      lookup: async () => [{ address: "93.184.216.34", family: 4 }],
    });
    const ctl = new AbortController();
    ctl.abort();
    await expect(browser.get("https://www.olx.bg/d/ad/x", { signal: ctl.signal })).rejects.toMatchObject({ code: "aborted" });
    const pages = createPages({ browser });
    const r = await pages.readPage({ url: "https://www.olx.bg/d/ad/x" }, { signal: ctl.signal });
    expect(r).toMatchObject({ ok: false, code: "aborted" });
    expect(urls).toEqual([]);
    expect(await pages.readPage({ url: "https://www.olx.bg/d/ad/x" })).toMatchObject({ ok: false, code: "robots" });
  });

  it("a server file in a read result is downloaded with the answer's signal", async () => {
    const seen = [];
    const e = env({
      rounds: [await round({ calls: [{ name: "crm", args: { tool: "documents.download_link", input: { id: "d1" } } }] }), await round({ text: "ok" })],
      toolsAnswer: () => ({ ok: true, result: { name: "a.pdf", download_url: "https://imotinadezhda.bg/f/abcdefgh12.pdf" } }),
      httpImpl: { request: async (o) => (seen.push(o), { status: 200, ok: true, headers: { "content-type": "application/pdf" }, buffer: Buffer.from("%PDF-1.4").buffer }) },
    });
    const ctl = new AbortController();
    await e.run({ signal: ctl.signal });
    expect(seen[0].signal).toBe(ctl.signal);
  });
});

// Realgpt + the real agent on a fake plan route.
function rgSetup({ rounds = [], hold = null, agentOpts = {}, rgOpts = {} } = {}) {
  const store = new Map();
  const secureStore = { available: () => true, read: (n) => (store.has(n) ? structuredClone(store.get(n)) : null), write: (n, v) => { store.set(n, structuredClone(v)); return true; }, remove: (n) => store.delete(n) };
  secureStore.write("realgpt-u1", { email: "t@example.com", issuer: "https://auth.openai.com", subject: "sub-1", client_id: "oaiapp_test", ext_agent_host_id: "urn:uuid:x", id_token: "x.y.z", access_token: "at", refresh_token: "rt", token_type: "Bearer", expires_in: 3600, scopes: ["openid", "chatgpt.tokens.use.direct"], saved_at: new Date().toISOString(), earliest_refresh_at: null });
  secureStore.write("realgpt-consent-u1", { v: 1, bySubject: { "sub-1": "all" } });
  const requests = [];
  const http = {
    request: async (opts) => {
      requests.push(opts);
      const next = rounds.shift();
      if (typeof next === "function") return next(opts);
      const chunks = next || [sse({ type: "response.output_text.delta", delta: "Здравейте" }), sse({ type: "response.completed", response: { model: "m", output: [] } })];
      const body = new ReadableStream({ pull(c) { if (chunks.length) c.enqueue(enc.encode(chunks.shift())); else if (hold && hold.has(requests.length)) return new Promise(() => {}); else c.close(); return undefined; } });
      return { status: 200, ok: true, headers: new Headers(), body };
    },
  };
  const toolCalls = [];
  const agent = createAgent({
    tools: { manifest: async () => manifest, rolePrompt: async () => null, call: async (t, i) => { toolCalls.push([t, i]); return { ok: true, result: { found: 0 } }; } },
    files: { ref: () => null, get: () => null, add: () => ({ ok: false }) }, uploads: { hasRefs: () => false, resolve: async (x) => x },
    http: { request: async () => { throw new Error("no downloads"); } }, confirm: async () => false, ...agentOpts,
  });
  const emitted = [];
  const rg = createRealGpt({ http, secureStore, dataDir: os.tmpdir(), openExternal: async () => {}, owner: () => "u1", emit: (c, p) => emitted.push([c, p]), agent, deltaIntervalMs: 0, ...rgOpts });
  return { rg, requests, toolCalls, emitted };
}
const fcItem = (name, args) => ({ type: "function_call", id: "fc_1", call_id: "call_1", namespace: "ted", name, arguments: JSON.stringify(args), status: "completed" });

describe("Real GPT send/cancel (confirmed #1, #4, #5)", () => {
  it("Stop while a later round streams keeps the text the window already showed", async () => {
    const item = fcItem("crm", { tool: "clients.search", input: { query: "x" } });
    const msg = { type: "message", id: "m1", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Търся обяви.", annotations: [] }] };
    const env1 = rgSetup({
      hold: new Set([2]),
      rounds: [
        [sse({ type: "response.output_text.delta", delta: "Търся обяви." }), sse({ type: "response.output_item.done", item: msg }), sse({ type: "response.output_item.done", item }), sse({ type: "response.completed", response: { model: "m", output: [msg, item] } })],
        [sse({ type: "response.output_text.delta", delta: "Намерих 5 обяви:\n| № | Обява |" })],
      ],
    });
    const pending = env1.rg.send({ requestId: "q1", model: "gpt-test", messages: [{ role: "user", text: "Намери обяви" }] });
    for (let k = 0; k < 200 && !env1.emitted.some(([c, p]) => c === "realgpt:delta" && /Намерих/.test(p.text)); k++) await new Promise((r) => setTimeout(r, 5));
    env1.rg.cancel("q1");
    const r = await pending;
    expect(r).toMatchObject({ ok: false, code: "aborted" });
    expect(r.text).toContain("Търся обяви.");
    expect(r.text).toContain("Намерих 5 обяви");
  });

  it("a cancel that arrives before send() registered the request stops it (short TTL), a stale one does not", async () => {
    let t = 1_000_000;
    const e = rgSetup({ rgOpts: { now: () => t } });
    expect(e.rg.cancel("q9")).toEqual({ ok: true });
    expect(await e.rg.send({ requestId: "q9", model: "gpt-test", messages: [{ role: "user", text: "Здравей" }] })).toMatchObject({ ok: false, code: "aborted" });
    expect(e.requests).toHaveLength(0);
    // remembered once: the same id may be sent again
    expect(await e.rg.send({ requestId: "q9", model: "gpt-test", messages: [{ role: "user", text: "Здравей" }] })).toMatchObject({ ok: true });
    e.rg.cancel("q10");
    t += CANCEL_TTL_MS + 1;
    expect(await e.rg.send({ requestId: "q10", model: "gpt-test", messages: [{ role: "user", text: "Здравей" }] })).toMatchObject({ ok: true });
  });

  it("the header timer leaves time for the upload of a large body", async () => {
    const big = Buffer.alloc(900_000, 7).toString("base64"); // ≈ 1.2 MB of picture
    const e = rgSetup({
      rgOpts: { headersTimeoutMs: 40, uploadBytesPerMs: 10_000 },
      rounds: [(opts) => new Promise((resolve, reject) => {
        opts.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { code: "aborted" })));
        // the "upload" takes 80 ms – longer than the bare 40 ms header timer
        setTimeout(() => resolve({ status: 200, ok: true, headers: new Headers(), body: streamOf(sse({ type: "response.output_text.delta", delta: "Видях снимката." }) + sse({ type: "response.completed", response: { model: "m", output: [] } })) }), 80);
      })],
    });
    await e.rg.setConsent("text");
    const r = await e.rg.send({ requestId: "q1", model: "gpt-test", messages: [{ role: "user", text: "Какво има?", images: [{ mime: "image/jpeg", data: big }] }] });
    expect(r).toMatchObject({ ok: true, text: "Видях снимката." });
  });
});

describe("approval waiting time is not agent time (confirmed #2)", () => {
  it("a card answered after 7 minutes in Чат mode does not stop the rest of the answer at the limit", async () => {
    let t = 0;
    const e = env({
      now: () => t,
      rounds: [
        await round({ calls: [{ name: "crm", args: { tool: "cases.create", input: { title: "Добрич" } } }, { name: "web_search", args: { query: "двустаен Добрич" } }] }),
        await round({ text: "Готово." }),
      ],
      approvals: [{ decision: "none" }],
    });
    const p = e.run();
    for (let k = 0; k < 100 && !e.events.some((x) => x.type === "approval"); k++) await new Promise((r) => setTimeout(r, 2));
    const ap = e.events.find((x) => x.type === "approval").approval;
    t += 7 * 60_000;
    e.agent.approve({ requestId: "r1", approvalId: ap.id, decision: "allow" });
    const r = await p;
    expect(r.limited).toBeUndefined();
    expect(outputs(e.bodies[1])[1].ok).toBe(true); // the search ran
  });

  it("a real time limit says so in the text, with correct Bulgarian numbers", async () => {
    let t = 0;
    const e = env({
      now: () => t,
      rounds: [
        async () => { const r = await round({ calls: [{ name: "web_search", args: { query: "a" } }] }); t += 7 * 60_000; return r; },
        await round({}),
      ],
    });
    const r = await e.run();
    expect(r.ok).toBe(true);
    expect(r.text).toMatch(/лимита за време \(6 минути работа\)/);
  });
});

describe("crm input as a JSON string or flattened (confirmed #3)", () => {
  it("is read as meant; a wrong shape is refused before any card or call", async () => {
    const e = env({
      rounds: [
        await round({ calls: [
          { name: "crm", args: { tool: "clients.search", input: "{\"query\":\"Иванова\"}" } },
          { name: "crm", args: { tool: "clients.search", query: "Петрова" } },
          { name: "crm", args: { tool: "calendar.create", input: "не е JSON" } },
          { name: "crm", args: { tool: "clients.search", input: [1, 2] } },
          { name: "crm", args: { tool: "clients.search" } },
        ] }),
        await round({ text: "ok" }),
      ],
    });
    await e.run();
    expect(e.toolCalls.map(([t, i]) => [t, i])).toEqual([["clients.search", { query: "Иванова" }], ["clients.search", { query: "Петрова" }], ["clients.search", {}]]);
    const out = outputs(e.bodies[1]);
    expect(out[2]).toMatchObject({ ok: false });
    expect(out[2].error).toMatch(/JSON обект/);
    expect(out[3].error).toMatch(/JSON обект/);
    expect(e.events.filter((x) => x.type === "approval")).toHaveLength(0);
  });
});

describe("a round without text after real work (confirmed #6)", () => {
  it("a successful CRM write followed by an empty round is an answer, not „empty“", async () => {
    const e = env({ rounds: [await round({ calls: [{ name: "crm", args: { tool: "properties.create", input: { title: "Тристаен" } } }] }), await round({})] });
    const r = await e.run();
    expect(r.ok).toBe(true);
    expect(r.text).toMatch(/изпълнени: CRM: /);
  });

  it("a file made, then a cut-off round: an unfinished answer with the file, not „прекъснат, преди да започне“", async () => {
    const e = env({
      rounds: [await round({ calls: [{ name: "create_document", args: { format: "txt", title: "Бележка", content: "Текст" } }] }), await round({ incomplete: true })],
      fileStore: fakeFiles(),
    });
    const r = await e.run();
    expect(r).toMatchObject({ ok: true, incomplete: true });
    expect(r.files).toHaveLength(1);
  });

  it("nothing done and no text stays the „empty“ failure", async () => {
    const e = env({ rounds: [await round({})] });
    expect(await e.run()).toMatchObject({ ok: false, code: "empty" });
  });
});

describe("server engine replies (confirmed #8, low 7)", () => {
  it("email.send answered with need_setup (ui.panel mail) is a failed step, not ✓", () => {
    const r = normalize({ ok: true, text: "Няма поща за изпращане.", actions: ["email.send"], ui: { panel: "mail" } }, 10, new Set(["email.send"]));
    expect(r.actions[0]).toMatchObject({ tool: "email.send", ok: false });
    expect(normalize({ ok: true, actions: ["email.send"] }, 10, new Set(["email.send"])).actions[0].ok).toBe(true);
  });

  it("an HTTP 200 that is not Ted's JSON says so plainly", async () => {
    const a = createAssistant({ session: { authed: async () => ({ ok: true, status: 200, json: null, text: "<html>Wi-Fi</html>" }) } });
    const r = await a.chat({ requestId: "x1", messages: [{ role: "user", text: "Здравей" }] });
    expect(r).toMatchObject({ ok: false, maybeExecuted: true });
    expect(r.error).toMatch(/неочакван отговор/);
    expect(r.error).not.toMatch(/HTTP 200/);
  });
});

describe("low findings of the loop", () => {
  it("a refused per-site card does not tell GPT the address had personal data", async () => {
    const e = env({
      rounds: [await round({ calls: [{ name: "read_page", args: { url: "https://imoti.example.com/search?q=dvustaen" } }] }), await round({ text: "ok" })],
      approvals: [{ decision: "deny" }],
    });
    await e.run({ caseId: "case-1" });
    const out = outputs(e.bodies[1])[0];
    expect(out.error).toBe(URL_REFUSED_SITE);
    expect(out.error).not.toBe(URL_REFUSED);
  });

  it("an approval that expires closes its card (decided event) and the step does not say „отказано“", async () => {
    const events = [];
    const rounds = [await round({ calls: [{ name: "crm", args: { tool: "clients.create", input: { name: "А" } } }] }), await round({ text: "ok" })];
    const agent = createAgent({
      tools: { manifest: async () => manifest, rolePrompt: async () => null, call: async () => ({ ok: true, result: {} }) },
      files: fakeFiles(), uploads: { hasRefs: () => false, resolve: async (x) => x }, http: {}, confirm: async () => true, approvalTimeoutMs: 20,
    });
    let k = 0;
    const r = await agent.run({ requestId: "r1", model: "gpt-test", messages: [{ role: "user", text: "x" }], emit: (ev) => events.push(ev), stream: async () => ({ ok: true, outcome: rounds[k++] }) });
    const ap = events.find((x) => x.type === "approval").approval;
    expect(events).toContainEqual({ type: "decided", approvalId: ap.id, reason: "timeout" });
    expect(r.steps[0]).toMatchObject({ status: "denied", detail: "няма отговор 10 минути" });
  });

  it("a role whose prompt cannot be read is a failed step, not silently dropped", async () => {
    const e = env({ rounds: [await round({ text: "ok" })], roleOk: false });
    const r = await e.run({ role: "rent" });
    expect(r.steps.find((s) => /Роля/.test(s.label))).toMatchObject({ status: "fail" });
  });

  it("project_folder by title reads the projects list once per answer", async () => {
    const files = createFiles({ library: null, tempRoot: os.tmpdir(), shell: {}, dialog: {}, confirm: async () => true });
    const e = env({
      fileStore: files,
      projects: { targetOf: () => null, zip: async () => ({ ok: false, error: "x" }) },
      toolsAnswer: (tool) => (tool === "cases.list" ? { ok: true, result: { cases: [{ id: "case-2", title: "Наем · студио", client: "Б" }] } } : { ok: true, result: {} }),
      rounds: [
        await round({ calls: [{ name: "project_folder", args: { action: "list", project: "Наем · студио" } }, { name: "project_folder", args: { action: "list", project: "Наем · студио" } }] }),
        await round({ text: "ok" }),
      ],
    });
    await e.run();
    expect(e.toolCalls.filter(([t]) => t === "cases.list")).toHaveLength(1);
  });

  it("a ZIP of a folder with more than ZIP_MAX_FILES files is refused instead of silently leaving files out", async () => {
    const items = Array.from({ length: ZIP_MAX_FILES }, (_, i) => ({ id: `f${i}`, name: `f${i}.txt`, size: 1, kind: "text", createdAt: "2026-11-17T10:00:00.000Z" }));
    const files = { list: () => ({ items, count: ZIP_MAX_FILES + 1, totalBytes: ZIP_MAX_FILES + 1 }), get: () => ({ bytes: Buffer.from("x") }) };
    const p = createProjects({ files, uploads: {}, tools: {}, session: {}, dialog: {}, confirm: async () => true });
    expect(await p.zip({ caseId: "c1", title: "Проект" })).toMatchObject({ ok: false, code: "too_large" });
  });
});

describe("CRM validation errors name the refused fields (new #2)", () => {
  it("createTools keeps the issues and GPT gets them as fields", async () => {
    const t = createTools({ session: { authed: async () => ({ ok: false, status: 400, json: { ok: false, error: "Invalid input", issues: [{ path: ["floor"], message: "Expected string, received number" }] } }) } });
    const r = await t.call("properties.create", { title: "x", floor: 3 });
    const e = env({ rounds: [await round({ calls: [{ name: "crm", args: { tool: "properties.create", input: { title: "x", floor: 3 } } }] }), await round({ text: "ok" })], toolsAnswer: () => r });
    await e.run();
    const out = outputs(e.bodies[1])[0];
    expect(out.fields).toEqual(["floor: Expected string, received number"]);
    expect(out.error).toBe("Невалидни данни за заявката. (Invalid input)");
  });
});

describe("robots.txt wildcards (new #3)", () => {
  it("„*“ and „$“ are matched as RFC 9309 says, not cut to a prefix", () => {
    const bazar = "User-agent: *\nDisallow: /obiavi/*/oblast-shumen\nDisallow: /user/\nDisallow: /*?sort=\nDisallow: /*.pdf$\n";
    expect(robotsAllows(bazar, "/obiavi/imoti?q=тристаен")).toBe(true);
    expect(robotsAllows(bazar, "/obiavi/apartamenti/shumen")).toBe(true);
    expect(robotsAllows(bazar, "/obiava/1")).toBe(true);
    expect(robotsAllows(bazar, "/obiavi/apartamenti/oblast-shumen")).toBe(false);
    expect(robotsAllows(bazar, "/obiavi/imoti?sort=price")).toBe(false);
    expect(robotsAllows(bazar, "/user/login")).toBe(false);
    expect(robotsAllows(bazar, "/docs/a.pdf")).toBe(false);
    expect(robotsAllows(bazar, "/docs/a.pdf?x=1")).toBe(true);
    expect(robotsAllows("User-agent: *\nDisallow: /a\nAllow: /a*b\n", "/a1b")).toBe(true);
  });
});

describe("copies of CRM files and of this computer's files stay out of the Проект folder (new #4, #5)", () => {
  const realFiles = () => { let n = 0; return createFiles({ library: null, tempRoot: os.tmpdir(), shell: {}, dialog: {}, confirm: async () => true, newId: () => `file${String(++n).padStart(6, "0")}` }); };
  const dl = { request: async () => ({ ok: true, status: 200, headers: { "content-type": "image/jpeg" }, buffer: JPEG.buffer.slice(JPEG.byteOffset, JPEG.byteOffset + JPEG.length) }) };

  it("documents.find in a Проект chat: the copies are cards, not folder files", async () => {
    const files = realFiles();
    const e = env({
      fileStore: files, httpImpl: dl,
      toolsAnswer: (tool) => (tool === "cases.get" ? { ok: true, result: { kase: { id: "case-1", title: "Продажба" } } } : { ok: true, result: { documents: [1, 2, 3, 4].map((k) => ({ name: `doc-${k}.jpg`, path: `clients/cl-1/doc-${k}.jpg`, download_url: `https://imotinadezhda.bg/f/doc${k}xxxxxx.jpg` })) } }),
      rounds: [await round({ calls: [{ name: "crm", args: { tool: "documents.find", input: { query: "скица" } } }] }), await round({ text: "ok" })],
    });
    const r = await e.run({ chatId: "c1", caseId: "case-1" });
    expect(r.files).toHaveLength(4);
    expect(files.list({ caseId: "case-1" }).count).toBe(0);
  });

  it("chat photos into a gallery: the server's copies do not join the folder, the originals are marked as saved", async () => {
    const files = realFiles();
    const ids = [1, 2, 3].map((k) => files.add({ name: `хол-${k}.jpg`, mime: "image/jpeg", data: JPEG, caseId: "case-1", caseTitle: "Продажба" }).file.id);
    let saves = 0;
    const tools = (tool, input) => {
      if (tool === "cases.get") return { ok: true, result: { kase: { id: "case-1", title: "Продажба" } } };
      if (tool === "images.download") { saves++; return { ok: true, result: { downloaded: input.urls.length, of: input.urls.length, images: input.urls.map((u, k) => ({ name: `Снимка от интернет ${k + 1}.jpg`, path: `properties/P-1042/photos/${k}.jpg`, download_url: `https://hyvwfsmjbaynozceookv.supabase.co/storage/v1/object/sign/nd-files/copy-${k}.jpg?token=t` })) } }; }
      return { ok: true, result: {} };
    };
    const projects = createProjects({ files, uploads: createUploads({ session: { authed: async () => ({ ok: true, status: 200, text: "{}" }) }, files }), tools: { call: async (t, i) => tools(t, i) }, session: { authed: async (o) => ({ ok: true, status: 200, json: o.json.paths.map((p) => ({ path: p, signedURL: `/object/sign/nd-files/${p}?token=t` })) }) }, dialog: {}, confirm: async () => true });
    const e = env({
      fileStore: files, httpImpl: dl, projects, toolsAnswer: tools,
      rounds: [
        await round({ calls: [{ name: "crm", args: { tool: "images.download", input: { urls: ids.map((x) => `file:${x}`), property_code: "P-1042" } } }] }),
        await round({ calls: [{ name: "project_folder", args: { action: "save_to_crm", property_code: "P-1042" } }] }),
        await round({ text: "ok" }),
      ],
    });
    await e.run({ chatId: "c1", caseId: "case-1", messages: [{ role: "user", text: "в галерията", files: ids }] });
    expect(files.list({ caseId: "case-1" }).count).toBe(3);
    expect(files.ref(ids[0]).savedTo).toBe("CRM: имот P-1042 (снимки)");
    expect(saves).toBe(1); // the folder's save does not send the same three photos again
    expect(outputs(e.bodies[2]).at(-1).error).toMatch(/вече са записани при имот P-1042/);
  });

  it("files.attach: the copy is named by the file name, not by the client's name", async () => {
    const files = realFiles();
    const id = files.add({ name: "скица.jpg", mime: "image/jpeg", data: JPEG }).file.id;
    const e = env({
      fileStore: files, httpImpl: dl,
      toolsAnswer: (tool, input) => ({ ok: true, result: { client: { id: "cl-1", name: "Тестов Клиент А", file: "скица.jpg", path: "clients/cl-1/chat/1-skica.jpg", download_url: "https://imotinadezhda.bg/f/copy9xxxxx.jpg" }, source_path: input.path } }),
      rounds: [await round({ calls: [{ name: "crm", args: { tool: "files.attach", input: { path: `file:${id}`, client_id: "cl-1" } } }] }), await round({ text: "ok" })],
    });
    const r = await e.run({ messages: [{ role: "user", text: "запиши", files: [id] }] });
    expect(r.files.map((f) => f.name)).toEqual(["скица.jpg"]);
  });
});

describe("text files (new #6, #7)", () => {
  it("a valid UTF-8 text over 64 KB is text whatever byte the sample ends on", () => {
    const line = "Иван Петров;0888123456;Шумен\n";
    const body = line.repeat(3000);
    for (const pad of ["", "a"]) expect(sniffKind("клиенти.csv", "text/csv", Buffer.from(pad + body, "utf8")).kind).toBe("csv");
  });

  it("a Windows-1251 CSV is read as CSV with Cyrillic text", async () => {
    const cp = Buffer.from([0xc8, 0xec, 0xe5, 0x3b, 0xd2, 0xe5, 0xeb, 0xe5, 0xf4, 0xee, 0xed, 0x0a, 0xc8, 0xe2, 0xe0, 0xed, 0x3b, 0x30, 0x38, 0x38, 0x38, 0x0a]);
    expect(sniffKind("клиенти.csv", "text/csv", cp).kind).toBe("csv");
    const doc = await readDocument({ buffer: cp, kind: "csv", name: "клиенти.csv", mime: "text/csv" });
    expect(doc.sheets[0].rows[0]).toEqual(["Име", "Телефон"]);
    expect(doc.sheets[0].rows[1]).toEqual(["Иван", "0888"]);
  });
});

describe("images.download of web photos (new #8)", () => {
  it("more than 15 addresses: max says how many are sent (the server default is 15)", async () => {
    const urls = Array.from({ length: 20 }, (_, i) => `https://imoti.example.com/p${i}.jpg`);
    const e = env({
      toolsAnswer: (tool, input) => ({ ok: true, result: { downloaded: Math.min(input.max || 15, input.urls.length), of: input.urls.length } }),
      rounds: [await round({ calls: [{ name: "crm", args: { tool: "images.download", input: { urls, property_code: "P-1042" } } }] }), await round({ text: "ok" })],
    });
    const r = await e.run({ messages: [{ role: "user", text: urls.join(" ") }] });
    expect(e.toolCalls[0][1].max).toBe(20);
    expect(r.steps.find((s) => s.tool === "images.download")).toMatchObject({ status: "ok" });
  });
});

describe("read_page listings (new #9)", () => {
  it("a later titled link of the same address gives its text; aria-label counts; olx CDN photos without extension are kept; a seller banner is not", () => {
    const html = `<a href="/d/ad/1"><img src="x.jpg"></a><a href="/d/ad/1" data-testid="card-title-link">Тристаен, Център</a>
      <a href="/d/ad/2" aria-label="Двустаен, Добрук"><img src="y.jpg"></a>
      <img src="https://ireland.apollo.olxcdn.com:443/v1/files/abc/image;s=1844x853">
      <img data-testid="seller-banner" src="https://cdn.example.com/b_1366x210_rev001.jpg">
      <img src="https://cdn.example.com/icon.svg">`;
    const links = extractLinks(html, "https://www.olx.bg/");
    expect(links).toContainEqual({ url: "https://www.olx.bg/d/ad/1", text: "Тристаен, Център" });
    expect(links).toContainEqual({ url: "https://www.olx.bg/d/ad/2", text: "Двустаен, Добрук" });
    const imgs = extractImages(html, "https://www.olx.bg/");
    expect(imgs).toContain("https://ireland.apollo.olxcdn.com/v1/files/abc/image;s=1844x853");
    expect(imgs.some((u) => /1366x210/.test(u))).toBe(false);
    expect(imgs.some((u) => /\.svg/.test(u))).toBe(false);
  });

  it("GPT gets the titled links first when a page has more than 80", async () => {
    const links = [...Array.from({ length: 90 }, (_, i) => ({ url: `https://bazar.bg/menu/${i}` })), { url: "https://bazar.bg/obiava-1", text: "Тристаен" }];
    const e = env({
      pagesImpl: { readPage: async ({ url }) => ({ ok: true, url, title: "t", text: "x", truncated: false, links, images: [], phones: [], emails: [], prices: [] }) },
      rounds: [await round({ calls: [{ name: "read_page", args: { url: "https://bazar.bg/obiavi/imoti" } }] }), await round({ text: "ok" })],
    });
    await e.run({ messages: [{ role: "user", text: "https://bazar.bg/obiavi/imoti" }] });
    expect(outputs(e.bodies[1])[0].links[0]).toEqual({ url: "https://bazar.bg/obiava-1", text: "Тристаен" });
  });
});

describe("create_document with photos it cannot embed (new #10)", () => {
  it("a WEBP photo and a web address: the output warns and the step says how many are missing", async () => {
    const files = fakeFiles();
    const webp = files.add({ name: "хол.webp", mime: "image/webp", data: WEBP, origin: "web" }).file.id;
    const e = env({
      fileStore: files,
      rounds: [await round({ calls: [{ name: "create_document", args: { format: "pdf", title: "Оферта", content: [{ type: "h1", text: "Оферта" }, { type: "image", file: `file:${webp}` }, { type: "image", file: "https://imoti.example.com/1.jpg" }] } }] }), await round({ text: "ok" })],
    });
    const r = await e.run();
    const out = outputs(e.bodies[1])[0];
    expect(out.ok).toBe(true);
    expect(out.warning).toMatch(/Не са добавени 2 снимки/);
    expect(r.steps.find((s) => s.kind === "doc").detail).toMatch(/без 2 снимки/);
  });
});
