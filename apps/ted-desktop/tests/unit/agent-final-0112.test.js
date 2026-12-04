// 0.1.12 – last review/attack round of the agent: Stop of a folder save, honest statuses after an unanswered card,
// exact „already stored“ keys, shared uploads and Stop, „Продължи“ history, e-mail ✗, limited.minutes over IPC.
// Drives the real loop.js, projects.js, uploads.js, gate.js, chat.js and assistant.js with plain fakes.
import { describe, it, expect } from "vitest";
import { createAgent, NO_ANSWER_AGAIN, URL_NO_ANSWER_AGAIN } from "../../electron/agent/loop.js";
import { guardTools } from "../../electron/agent/gate.js";
import { createUploads } from "../../electron/agent/uploads.js";
import { createProjects, crmKeys, STOPPED_TEXT } from "../../electron/projects.js";
import { STAFF_TOOLS } from "../../electron/agent/tools-spec.js";
import { consumeStream } from "../../electron/realgpt/responses.js";
import { normalize } from "../../electron/backend/assistant.js";
import { createHandlers } from "../../electron/ipc.js";
import { cleanChats, doneNote, rgHistory } from "../../src/lib/chat.js";
import { SESSION_CUT_PLAIN_TEXT } from "../../src/lib/consts.js";

const enc = new TextEncoder();
const sse = (obj) => `event: ${obj.type}\ndata: ${JSON.stringify(obj)}\n\n`;
const streamOf = (text) => new ReadableStream({ start(c) { c.enqueue(enc.encode(text)); c.close(); } });
async function round({ text = "", calls = [], incomplete = false } = {}) {
  const items = [];
  if (text) items.push({ type: "message", id: "msg_1", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] });
  calls.forEach((c, i) => items.push({ type: "function_call", id: `fc_${c.id || i}`, call_id: `call_${c.id || i}`, namespace: "ted", name: c.name, arguments: JSON.stringify(c.args || {}), status: "completed" }));
  let wire = "";
  if (text) wire += sse({ type: "response.output_text.delta", delta: text });
  for (const it of items) wire += sse({ type: "response.output_item.done", item: it });
  wire += incomplete
    ? sse({ type: "response.incomplete", response: { model: "gpt-test", status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: items } })
    : sse({ type: "response.completed", response: { model: "gpt-test", status: "completed", output: items } });
  return consumeStream(streamOf(wire));
}
const manifest = STAFF_TOOLS.map((name) => ({ name, description: `описание ${name}` }));

function fakeFiles() {
  const map = new Map();
  let n = 0;
  return {
    map,
    add: ({ name, mime, data, origin, ...rest }) => {
      const id = `file${String(++n).padStart(6, "0")}`;
      const ref = { id, name, mime: mime || "application/octet-stream", size: data.length, kind: /^image\//.test(mime) ? "image" : /pdf/.test(mime || "") ? "pdf" : "other", origin, createdAt: "2026-11-17T10:00:00.000Z", ...(rest.caseId ? { caseId: rest.caseId } : {}) };
      map.set(id, { ref, bytes: Buffer.from(data) });
      return { ok: true, file: { ...ref } };
    },
    get: (id) => map.get(id) || null,
    ref: (id) => (map.get(id) ? { ...map.get(id).ref } : null),
    update: (id, patch) => { const m = map.get(id); m.ref = { ...m.ref, ...patch }; return m.ref; },
    list: ({ caseId } = {}) => { const items = [...map.values()].map((x) => ({ ...x.ref })).filter((r) => !caseId || r.caseId === caseId); return { items, count: items.length, totalBytes: 0 }; },
    assign: () => [],
    extract: async () => ({ ok: false, error: "x" }),
  };
}

function harness({ rounds, onTool, store = fakeFiles(), approvalTimeoutMs = 600_000, answer = "allow", withProjects = false, nowRef = { t: 1_000_000 }, web = false }) {
  const ctl = new AbortController();
  const toolCalls = [];
  const bodies = [];
  let i = 0;
  const stream = async (body) => { bodies.push(structuredClone(body)); const next = rounds[i++]; return { ok: true, outcome: next }; };
  const tools = guardTools({
    manifest: async () => manifest, rolePrompt: async () => null,
    call: async (tool, input) => { toolCalls.push({ tool, input: structuredClone(input), afterStop: ctl.signal.aborted }); return onTool ? onTool(tool, input, { ctl, nowRef }) : { ok: true, result: {} }; },
  });
  const session = { authed: async () => ({ status: 200, ok: true, text: "{}" }) };
  const uploads = createUploads({ session, files: store, now: () => new Date(Date.UTC(2026, 10, 17)) });
  let agent;
  const emit = (ev) => { if (ev.type === "approval" && answer) setTimeout(() => agent.approve({ requestId: "r1", approvalId: ev.approval.id, decision: answer }), 0); };
  const projects = withProjects ? createProjects({ files: store, uploads, tools, session }) : null;
  const searches = [];
  agent = createAgent({
    tools, files: store, uploads, projects, http: { request: async () => ({}) }, confirm: async () => true, approvalTimeoutMs,
    now: () => nowRef.t, newId: (() => { let n = 0; return () => `id${++n}`; })(),
    ...(web ? { search: async (a) => { searches.push(a.query); return { ok: true, results: [] }; }, pages: { readPage: async () => ({ ok: true, text: "x", links: [], images: [] }) } } : {}),
  });
  const run = (extra = {}) => agent.run({ requestId: "r1", model: "gpt-test", messages: [{ role: "user", text: "x" }], stream, emit, signal: ctl.signal, ...extra });
  const outputs = () => {
    const seen = new Map();
    for (const b of bodies) for (const x of b.input) if (x.type === "function_call_output" && !seen.has(x.call_id)) seen.set(x.call_id, JSON.parse(x.output));
    return seen;
  };
  return { run, toolCalls, outputs, store, ctl, searches };
}

const pdfs = (store, names, caseId = "case1") => names.map((n) => store.add({ name: n, mime: "application/pdf", data: Buffer.from(`%PDF-1.4 ${n}`), origin: "user", caseId }).file);

describe("„Спри“ during project_folder save_to_crm", () => {
  it("no file that has not started is uploaded or attached after Stop; the answer ends „stopped“ with an honest step", async () => {
    const store = fakeFiles();
    pdfs(store, ["a.pdf", "b.pdf", "c.pdf"]);
    const h = harness({
      store, withProjects: true,
      rounds: [await round({ calls: [{ id: "a", name: "project_folder", args: { action: "save_to_crm", project: "case1", client_name: "Иван Петров" } }] }), await round({ text: "ok" })],
      onTool: (tool, input, { ctl }) => {
        if (tool === "files.attach") { if (!ctl.signal.aborted) ctl.abort(); return { ok: true, result: { client: { id: "c1", name: "Иван Петров" } } }; }
        return { ok: true, result: {} };
      },
    });
    const r = await h.run({ caseId: "case1" });
    const attaches = h.toolCalls.filter((c) => c.tool === "files.attach");
    expect(r.code).toBe("aborted");
    expect(attaches).toHaveLength(1);
    expect(attaches.filter((c) => c.afterStop)).toHaveLength(0);
    const folderStep = r.steps.find((s) => /папка/.test(s.label));
    expect(folderStep).toMatchObject({ status: "fail", detail: "1 записани, 2 спрени – не са записани" });
    // The one file that was written is marked; the stopped ones are not.
    const saved = [...store.map.values()].map((x) => x.ref.savedTo || null);
    expect(saved).toEqual(["CRM: клиент Иван Петров", null, null]);
  });

  it("projects.upload without a signal (the window's „Запази в сайта“) is unchanged; with an aborted signal nothing is sent", async () => {
    const store = fakeFiles();
    const [a, b] = pdfs(store, ["a.pdf", "b.pdf"]);
    const calls = [];
    const tools = { call: async (tool) => { calls.push(tool); return { ok: true, result: { property: { code: "A1" } } }; } };
    const session = { authed: async () => ({ status: 200, ok: true, text: "{}" }) };
    const projects = createProjects({ files: store, uploads: createUploads({ session, files: store }), tools, session });
    const ctl = new AbortController();
    ctl.abort();
    const stopped = await projects.upload({ fileIds: [a.id, b.id], target: { propertyCode: "A1" }, signal: ctl.signal });
    expect(calls).toEqual([]);
    expect(stopped).toMatchObject({ saved: 0, failed: 0, stopped: 2 });
    expect(stopped.results.every((x) => x.error === STOPPED_TEXT)).toBe(true);
    const plain = await projects.upload({ fileIds: [a.id, b.id], target: { propertyCode: "A1" } });
    expect(plain).toMatchObject({ ok: true, saved: 2, failed: 0 });
    expect(plain.stopped).toBeUndefined();
  });
});

describe("a card left without an answer is never reported as a refusal", () => {
  it("CRM write: the first call says „няма отговор“, the same call again too – never „вече отказа“", async () => {
    const call = { name: "crm", args: { tool: "clients.create", input: { name: "Мария Иванова" } } };
    const h = harness({ answer: null, approvalTimeoutMs: 20, rounds: [await round({ calls: [{ id: "a", ...call }] }), await round({ calls: [{ id: "b", ...call }] }), await round({ text: "край" })] });
    await h.run();
    const out = h.outputs();
    expect(out.get("call_a").error).toBe("Няма отговор от служителя 10 минути – действието не е изпълнено.");
    expect(out.get("call_b")).toMatchObject({ ok: false, repeated: true, error: NO_ANSWER_AGAIN });
    expect(JSON.stringify([...out.values()])).not.toMatch(/отказа/);
  });

  it("a real refusal still says „вече отказа“ on a repeat", async () => {
    const call = { name: "crm", args: { tool: "clients.create", input: { name: "Мария Иванова" } } };
    const h = harness({ answer: "deny", rounds: [await round({ calls: [{ id: "a", ...call }] }), await round({ calls: [{ id: "b", ...call }] }), await round({ text: "край" })] });
    await h.run();
    expect(h.outputs().get("call_b").error).toMatch(/вече отказа/);
  });

  it("web search with personal data: an unanswered card repeated is „не отговори“, the step „няма отговор“", async () => {
    const phone = "0888123456";
    const h = harness({
      web: true, answer: null, approvalTimeoutMs: 20,
      onTool: (tool) => (tool === "clients.get" ? { ok: true, result: { client: { id: "c1", name: "Мария Иванова", phone } } } : { ok: true, result: {} }),
      rounds: [
        await round({ calls: [{ id: "g", name: "crm", args: { tool: "clients.get", input: { id: "c1" } } }] }),
        await round({ calls: [{ id: "a", name: "web_search", args: { query: `телефон ${phone}` } }] }),
        await round({ calls: [{ id: "b", name: "web_search", args: { query: `телефон ${phone}` } }] }),
        await round({ text: "край" }),
      ],
    });
    const r = await h.run();
    const out = h.outputs();
    expect(out.get("call_a").error).toMatch(/не отговори на картата за това търсене 10 минути/);
    expect(out.get("call_b")).toMatchObject({ repeated: true });
    expect(out.get("call_b").error).toMatch(/не отговори на картата за това търсене/);
    expect(JSON.stringify([...out.values()])).not.toMatch(/отказа/);
    expect(h.searches).toEqual([]);
    expect(r.steps.filter((s) => s.kind === "web_search").map((s) => s.detail)).toEqual(["няма отговор 10 минути"]);
    expect(URL_NO_ANSWER_AGAIN).not.toMatch(/отказа/);
  });
});

describe("save_to_crm „already stored“ compares exact target keys", () => {
  const attachOk = (tool, input) => (tool === "clients.get" ? { ok: true, result: { client: { id: "c1", name: "Иван Петров" } } }
    : tool === "files.attach" ? { ok: true, result: input.property_code ? { property: { code: input.property_code } } : { client: { id: "c1", name: "Иван Петров" } } } : { ok: true, result: {} });

  it("files stored at property A12 are still sent to property A1", async () => {
    const store = fakeFiles();
    pdfs(store, ["oferta.pdf", "dogovor.pdf"]);
    const h = harness({
      store, withProjects: true, onTool: attachOk,
      rounds: [
        await round({ calls: [{ id: "a", name: "project_folder", args: { action: "save_to_crm", project: "case1", property_code: "A12" } }] }),
        await round({ calls: [{ id: "b", name: "project_folder", args: { action: "save_to_crm", project: "case1", property_code: "A1" } }] }),
        await round({ calls: [{ id: "c", name: "project_folder", args: { action: "save_to_crm", project: "case1", property_code: "a1" } }] }),
        await round({ text: "край" }),
      ],
    });
    await h.run({ caseId: "case1" });
    expect(h.toolCalls.filter((c) => c.tool === "files.attach").map((c) => c.input.property_code)).toEqual(["A12", "A12", "A1", "A1"]);
    expect(h.outputs().get("call_b")).toMatchObject({ ok: true, saved: 2 });
    // The same property again (any letter case): nothing is sent twice, and the model hears why.
    expect(h.outputs().get("call_c").error).toMatch(/вече са записани при имот a1/);
  });

  it("a folder saved to a client by id is not sent again in a later answer (same id or the CRM's name)", async () => {
    const store = fakeFiles();
    pdfs(store, ["oferta.pdf", "dogovor.pdf"]);
    const first = harness({ store, withProjects: true, onTool: attachOk, rounds: [await round({ calls: [{ id: "a", name: "project_folder", args: { action: "save_to_crm", project: "case1", client_id: "c1" } }] }), await round({ text: "готово" })] });
    await first.run({ caseId: "case1" });
    expect(first.toolCalls.filter((c) => c.tool === "files.attach")).toHaveLength(2);
    expect([...store.map.values()].map((x) => x.ref.savedKeys)).toEqual([["client:c1"], ["client:c1"]]);
    const again = harness({ store, withProjects: true, onTool: attachOk, rounds: [await round({ calls: [{ id: "b", name: "project_folder", args: { action: "save_to_crm", project: "case1", client_id: "c1" } }] }), await round({ text: "готово" })] });
    await again.run({ caseId: "case1" });
    expect(again.toolCalls.filter((c) => c.tool === "files.attach")).toHaveLength(0);
    expect(again.outputs().get("call_b").error).toMatch(/вече са записани при клиент Иван Петров \(id c1\)/);
  });

  it("client names that are prefixes of each other are different targets", () => {
    expect(crmKeys({ client_name: "Иван" })).toEqual(["client_name:иван"]);
    expect(crmKeys({ client_name: " Иван  Петров " }, { client: { id: "c9", name: "Иван Петров" } })).toEqual(["client:c9", "client_name:иван петров"]);
    expect(crmKeys({ property_code: "a12" }, { property: { code: "A12" } })).toEqual(["property:A12"]);
  });
});

describe("one shared upload, two callers with different „Спри“", () => {
  function slowSession() {
    let n = 0;
    return {
      count: () => n,
      authed: (opts) => new Promise((res, rej) => {
        n++;
        const t = setTimeout(() => res({ status: 200, ok: true, text: "{}" }), 30);
        opts.signal?.addEventListener("abort", () => { clearTimeout(t); rej(Object.assign(new Error("aborted"), { code: "aborted" })); });
      }),
    };
  }
  it("Stop of the first caller does not fail a caller without a signal: it uploads the file itself", async () => {
    const store = fakeFiles();
    const f = store.add({ name: "snimka.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4"), origin: "user" });
    const session = slowSession();
    const up = createUploads({ session, files: store });
    const a = new AbortController();
    const pA = up.ensure(f.file.id, null, a.signal).then(() => "ok", (e) => e.code);
    const pB = up.ensure(f.file.id, null, undefined).then((x) => `ok ${x.path}`, (e) => `B failed: ${e.message}`);
    a.abort();
    const [ra, rb] = await Promise.all([pA, pB]);
    expect(ra).toBe("aborted");
    expect(rb).toMatch(/^ok ted-chat\//);
    expect(session.count()).toBe(2);
  });
  it("callers with the same signal share one upload; a second caller's own Stop ends only its own wait", async () => {
    const store = fakeFiles();
    const f = store.add({ name: "snimka.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4"), origin: "user" });
    const session = slowSession();
    const up = createUploads({ session, files: store });
    const [x, y] = await Promise.all([up.ensure(f.file.id), up.ensure(f.file.id)]);
    expect(x.path).toBe(y.path);
    expect(session.count()).toBe(1);
    const g = store.add({ name: "plan.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4 p"), origin: "user" });
    const b = new AbortController();
    const pA = up.ensure(g.file.id);
    const pB = up.ensure(g.file.id, null, b.signal).then(() => "ok", (e) => e.code);
    b.abort();
    expect(await pB).toBe("aborted");
    expect((await pA).path).toMatch(/^ted-chat\//);
  });
});

describe("„Продължи“ after a limit or a cut answer knows which writes already ran", () => {
  it("time cap after clients.create: the history turn lists the write", async () => {
    const nowRef = { t: 1_000_000 };
    const h = harness({
      nowRef,
      rounds: [
        await round({ calls: [{ id: "a", name: "crm", args: { tool: "clients.create", input: { name: "Мария Иванова", phone: "0888111222" } } }] }),
        await round({ calls: [{ id: "b", name: "crm", args: { tool: "clients.update", input: { id: "c1", notes: "x" } } }] }),
        await round({ text: "" }),
      ],
      onTool: (tool, input, { nowRef: nr }) => { nr.t += 7 * 60_000; return { ok: true, result: { id: "c1" } }; },
    });
    const r = await h.run();
    expect(r.limited).toMatchObject({ minutes: 6 });
    const hist = rgHistory([
      { id: "u1", role: "user", text: "Създай клиент Мария Иванова 0888111222" },
      { id: "a1", role: "assistant", engine: "realgpt", text: r.text, agentOn: true, retry: "u1", agent: { steps: r.steps, limited: r.limited } },
    ]);
    expect(hist[1].text).toMatch(/^Търсенето спря на лимита за време/);
    expect(hist[1].text).toMatch(/\[Изпълнено в този отговор: CRM: клиенти\.създаване\]$/);
  });

  it("text, then a write, then a cut round: the answer's own text plus the write", async () => {
    const h = harness({
      rounds: [
        await round({ text: "Ще създам клиента.", calls: [{ id: "a", name: "crm", args: { tool: "clients.create", input: { name: "Мария Иванова" } } }] }),
        await round({ incomplete: true }),
      ],
      onTool: () => ({ ok: true, result: { id: "c1" } }),
    });
    const r = await h.run();
    expect(r).toMatchObject({ ok: true, incomplete: true, text: "Ще създам клиента." });
    const hist = rgHistory([
      { id: "u1", role: "user", text: "Създай клиент Мария Иванова" },
      { id: "a1", role: "assistant", engine: "realgpt", text: r.text, agentOn: true, retry: "u1", incomplete: true, agent: { steps: r.steps } },
    ]);
    expect(hist[1].text).toBe("Ще създам клиента.\n\n[Изпълнено в този отговор: CRM: клиенти.създаване]");
  });

  it("only writes that really ran (ok) or may have run are listed; reads, refusals and failures are not", () => {
    const steps = [
      { label: "CRM: клиенти.търсене", status: "ok" },
      { label: "CRM: клиенти.създаване", status: "ok", mutating: true },
      { label: "CRM: оглед", status: "denied", mutating: true },
      { label: "CRM: бележка", status: "fail", mutating: true, detail: "HTTP 400" },
      { label: "CRM: задача", status: "fail", mutating: true, detail: "може да е изпълнено – проверете в CRM" },
    ];
    expect(doneNote({ agent: { steps } })).toBe("\n\n[Изпълнено в този отговор: CRM: клиенти.създаване]\n\n[Може да е изпълнено (неясен резултат): CRM: задача]");
    expect(doneNote({ text: "x" })).toBe("");
  });
});

describe("texts and seams", () => {
  it("the fallback answer points to „Изпълнение“ above the answer, not „по-долу“", async () => {
    const h = harness({ rounds: [await round({ calls: [{ id: "a", name: "crm", args: { tool: "clients.create", input: { name: "А" } } }] }), await round({ text: "" })] });
    const r = await h.run();
    expect(r.text).toBe("ChatGPT не написа отговор, но тези действия са изпълнени: CRM: клиенти.създаване. Вижте „Изпълнение“ над отговора.");
  });

  it("IPC passes limited.minutes of the time cap (CONTRACT RgResult)", async () => {
    const h = createHandlers({
      realgpt: { send: async () => ({ ok: true, text: "т", model: "m", limited: { rounds: 3, calls: 5, minutes: 6, extra: 1 } }) },
      imageProvenance: { has: () => true, fromChats() {} },
    });
    const r = await h["ted:realgpt.send"]({ requestId: "r", model: "m", messages: [{ role: "user", text: "x" }] });
    expect(r.limited).toEqual({ rounds: 3, calls: 5, minutes: 6 });
    const plain = createHandlers({ realgpt: { send: async () => ({ ok: true, text: "т", model: "m", limited: { rounds: 3, calls: 5 } }) }, imageProvenance: { has: () => true, fromChats() {} } });
    expect((await plain["ted:realgpt.send"]({ requestId: "r", model: "m", messages: [{ role: "user", text: "x" }] })).limited).toEqual({ rounds: 3, calls: 5 });
  });

  it("a text-only Real GPT answer cut by the end of the session is not „Спряно от вас“", () => {
    const saved = [{ id: "c1", messages: [
      { id: "u1", role: "user", text: "Здрасти", time: 1 },
      { id: "a1", role: "assistant", engine: "realgpt", text: "Здра", stopped: true, retry: "u1", time: 2 },
      { id: "u2", role: "user", text: "още", time: 3 },
      { id: "a2", role: "assistant", engine: "realgpt", text: "", stopped: true, retry: "u2", time: 4 },
    ] }];
    const [c] = cleanChats(saved, { sessionCut: new Set(["a2"]) });
    expect(c.messages[1]).toMatchObject({ stopped: true });
    expect(c.messages[3].stopped).toBeUndefined();
    expect(c.messages[3]).toMatchObject({ interrupted: true, retry: "u2", error: { text: SESSION_CUT_PLAIN_TEXT, code: "interrupted" } });
    expect(c.messages[3].error.maybeExecuted).toBeUndefined();
    // Without the marker (the employee's own Stop, a restart) nothing changes.
    expect(cleanChats(saved)[0].messages[3]).toMatchObject({ stopped: true });
  });
});

describe("server e-mail: email.send ✗ only when the reply shows no mailbox", () => {
  it("a sendable draft in the same reply proves a mailbox: the send stays ✓ although the mail panel opened", () => {
    const r = normalize({ ok: true, text: "Изпратих.", actions: ["email.preview", "email.send", "отворено: Моята поща"], ui: { panel: "mail" }, email: { draft_saved: true, can_send: true } }, 10);
    expect(r.actions.find((a) => a.tool === "email.send")).toMatchObject({ ok: true });
  });
  it("need_setup (panel mail, no proof of a mailbox) stays ✗; a reply without the mail panel stays ✓", () => {
    expect(normalize({ ok: true, text: "x", actions: ["email.send"], ui: { panel: "mail" } }, 10).actions[0]).toMatchObject({ ok: false, raw: "email.send ✗" });
    expect(normalize({ ok: true, text: "x", actions: ["email.send"], ui: { panel: "mail" }, email: { can_send: false } }, 10).actions[0]).toMatchObject({ ok: false });
    expect(normalize({ ok: true, text: "x", actions: ["email.send"], ui: null }, 10).actions[0]).toMatchObject({ ok: true });
  });
});
