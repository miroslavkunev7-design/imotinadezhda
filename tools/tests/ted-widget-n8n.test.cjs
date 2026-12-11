const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const widget = fs.readFileSync(path.join(__dirname, "../../mobile/ash.js"), "utf8");

function runWidget(respond, signal) {
  const calls = [];
  const prefs = JSON.stringify({ model: "n8n", free1: true });
  const window = { NDAshNoWidget: true };
  const ctx = {
    window,
    location: { pathname: "/mobile/ilj.html", origin: "https://example.test", search: "" },
    document: { title: "Тед" },
    localStorage: { getItem: key => key === "nd-ted-prefs" ? prefs : null, setItem() {} },
    crypto: { randomUUID: () => "test-session" },
    AbortController, setTimeout, clearTimeout,
    fetch: async (url, opts) => {
      calls.push({ site: url === "/api/assistant", message: JSON.parse(opts.body).message });
      return respond(calls.length);
    },
  };
  vm.runInNewContext(widget, ctx);
  return window.NDAsh.ask([{ role: "user", text: "Запиши оглед" }], { signal })
    .then(result => ({ calls, result }));
}

function reply(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("unconfirmed or failed n8n results never replay a CRM command", async () => {
  for (const respond of [
    () => reply(503, { message: "service unavailable" }),
    () => reply(404, { message: "Missing client" }),
    () => { throw new TypeError("disconnected"); },
    () => reply(200, { success: false, text: "saved" }),
    () => reply(200, { ok: false, output: "saved" }),
    () => reply(200, { status: "failed", error: { message: "write failed" }, output: "saved" }),
    () => reply(200, {}),
  ]) {
    const { result, calls } = await runWidget(respond);
    assert.equal(result.ok, false);
    assert.equal(result.retryable, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].site, false);
  }
});

test("n8n acknowledgement does not report a finished action or offer to send an email", async () => {
  for (const [status, payload] of [[202, {}], [200, { status: "running" }], [200, { executionStatus: "started" }], [200, { message: "Workflow was started" }]]) {
    const { result, calls } = await runWidget(() => reply(status, { ...payload, email: { subject: "draft" }, actions: ["email.send"] }));
    assert.equal(result.ok, true);
    assert.equal(result.actions.length, 0);
    assert.equal(result.email, undefined);
    assert.equal(result.execution_status, "pending");
    assert.match(result.text, /не е потвърден/);
    assert.equal(calls.length, 1);
  }
});

test("an explicitly unregistered webhook may fall back with visible provider attribution", async () => {
  const { result, calls } = await runWidget(n => n === 1
    ? reply(404, { code: 404, message: 'The requested webhook "POST example" is not registered.' })
    : reply(200, { ok: true, text: "Отговор" }));
  assert.equal(result.ok, true);
  assert.match(result.fallback, /вграденият Тед/);
  assert.deepEqual(calls.map(x => x.site), [false, true]);
});

test("normal n8n answers preserve action and email data", async () => {
  const { result, calls } = await runWidget(() => reply(200, [{ output: "Чернова", actions: ["email.prepare"], email: { subject: "оглед" } }]));
  assert.equal(result.text, "Чернова");
  assert.equal(result.actions[0], "email.prepare");
  assert.equal(result.email.subject, "оглед");
  assert.equal(calls.length, 1);
});

test("a request cancelled before dispatch never reaches n8n", async () => {
  const { result, calls } = await runWidget(() => reply(200, { output: "late" }), AbortSignal.abort());
  assert.equal(result.ok, false);
  assert.equal(calls.length, 0);
});

test("structured n8n action outcomes retain their individual status", async () => {
  const { result } = await runWidget(() => reply(200, {
    output: "Частично изпълнено",
    actions: ["clients.list", { tool: "files.attach", ok: false }, { label: "Оглед", status: "succeeded" }, null],
  }));
  assert.deepEqual(Array.from(result.actions), ["clients.list", "files.attach ✗", "Оглед ✓"]);
});

test("retry uses the original recording and files, leaving the next draft intact", async () => {
  for (const originalFiles of [[], ["original.pdf"]]) {
    const calls = [];
    let fileInput, retry;
    const elements = new Map();
    function element() {
      return { value: "", style: {}, classList: { remove() {} }, setAttribute() {}, appendChild() {}, click() {}, remove() {} };
    }
    const root = { querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, element());
      return elements.get(selector);
    } };
    const window = { NDAshNoWidget: true };
    const ctx = {
      window, location: { pathname: "/mobile/ilj.html", search: "" },
      document: { title: "Тед", body: { appendChild() {} }, createElement(tag) {
        const node = element();
        if (tag === "input") fileInput = node;
        return node;
      } },
      localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
      crypto: { randomUUID: () => "test-session" }, AbortController, setTimeout, clearTimeout,
      FileReader: class { readAsDataURL(f) { this.result = "data:" + f.type + ";base64,YQ=="; this.onload(); } },
      fetch: async (_url, opts) => {
        calls.push(JSON.parse(opts.body).messages.at(-1));
        return reply(200, { ok: false, error: "Временна грешка" });
      },
    };
    // Exercise the real composer binding and the same call made by the recorder.
    // The test supplies DOM controls and audio bytes instead of requesting a microphone.
    vm.runInNewContext(widget.replace("  skills.push(chatSkill);", "  window.bindChat = chatSkill.bind.bind(chatSkill);")
      .replace("      function go(voice", "      window.sendRecording = function (v) { go(v); };\n      function go(voice"), ctx);
    window.bindChat({ add() {
      return { ...element(), querySelector() { retry = {}; return retry; } };
    } }, root);
    function pick(names) {
      root.querySelector(".att").onclick({});
      fileInput.files = names.map(name => ({ name, type: "application/pdf", size: 1 }));
      fileInput.onchange();
    }
    const voice = { mime: "audio/mp4", data: "dm9pY2U=", dur: "0:03" };
    pick(originalFiles);
    window.sendRecording(voice);
    await new Promise(resolve => setImmediate(resolve));
    const ta = root.querySelector("textarea");
    ta.value = "Следваща задача";
    pick(["next.pdf"]);
    retry.onclick();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls[0].files.map(f => f.name).filter(Boolean), originalFiles);
    assert.deepEqual(calls[1], calls[0]);
    assert.equal(calls[1].files.at(-1).data, voice.data);
    assert.equal(ta.value, "Следваща задача");
    root.querySelector(".snd").onclick();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls[2].text, "Следваща задача");
    assert.deepEqual(calls[2].files.map(f => f.name), ["next.pdf"]);
  }
});
