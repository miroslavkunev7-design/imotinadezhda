// Module 2: rule update, personal instructions, fuzzy forget, project isolation, history order.
// Run: node --test tests/ted-memory-module2.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

const ctx = { tenantId: "agency-A", userId: "person-1", token: "test-access" };
const ask = (ted, text, who = ctx) => ted.turn(who, [{ role: "user", text }]);

function setupLearning() {
  const state = { store: new Map(), status: 200, service: "test-server" };
  const code = fs.readFileSync(require.resolve("../api/_ted-learning.js"), "utf8");
  function reload() {
    const sb = { serviceRole: () => state.service, anon: () => "test-anon", url: () => "https://local.invalid" };
    const module = { exports: {} };
    const fetch = async (url, opt) => {
      const u = new URL(url), params = u.searchParams;
      const reply = (rows) => ({ ok: state.status === 200, status: state.status, json: async () => rows });
      assert.equal(u.pathname, "/rest/v1/nd_secrets");
      if (opt.method === "POST") {
        const row = JSON.parse(opt.body);
        state.store.set(row.key, row);
        return reply([row]);
      }
      if (opt.method === "DELETE") {
        const key = params.get("key").slice(3);
        const row = state.store.get(key); state.store.delete(key);
        return reply(row ? [row] : []);
      }
      const like = params.get("key") || "";
      assert.match(like, /^like\./);
      const prefix = like.slice(5, -1);
      return reply(Array.from(state.store.values()).filter((r) => r.key.startsWith(prefix)).reverse());
    };
    vm.runInNewContext(code, { module, AbortSignal, fetch, require: (n) => n === "./_supabase-env.js" ? sb : require(n) });
    return module.exports;
  }
  return { state, ted: reload(), reload };
}

test("Промени правилото заменя старото правило и оставя само новия текст", async () => {
  const { ted } = setupLearning();
  const save = await ask(ted, "Запомни като правило: М2-КЕДЪР-2712: предпочита оглед в събота сутрин.");
  assert.equal(save.action, "save");
  const upd = await ask(ted, "Промени правилото за М2-КЕДЪР-2712: вече предпочита оглед в неделя следобед.");
  assert.equal(upd.ok, true, JSON.stringify(upd));
  assert.equal(upd.action, "update", JSON.stringify(upd));
  const listed = await ask(ted, "Покажи наученото");
  assert.equal(listed.items.length, 1);
  assert.match(listed.items[0].text, /неделя следобед/);
  assert.doesNotMatch(listed.items[0].text, /събота сутрин/);
  const ctxPrompt = await ted.context(ctx, "Кога да направим оглед?");
  assert.match(ctxPrompt.prompt, /неделя следобед/);
  assert.doesNotMatch(ctxPrompt.prompt, /събота сутрин/);
});

test("Запомни лична инструкция се разпознава, записва се и оцелява след рестарт", async () => {
  const { ted, reload } = setupLearning();
  const text = "Запомни лична инструкция: когато те питам за резюме на обект, винаги отговаряй в markdown таблица с колони Параметър и Стойност.";
  assert.equal(ted.isCommand(text), true);
  const save = await ask(ted, text);
  assert.equal(save.handled, true);
  assert.equal(save.action, "save");
  const again = await ask(reload(), "Покажи наученото");
  assert.equal(again.items.length, 1);
  assert.match(again.items[0].text, /резюме на обект/);
  const injected = await reload().context(ctx, "Дай резюме на обект");
  assert.match(injected.prompt, /markdown таблица/);
});

test("Забрави правилото работи с неточно съвпадение по основа на думите", async () => {
  const { ted } = setupLearning();
  await ask(ted, "Запомни като правило: когато сравняваш два имота, покажи таблица с цена и площ.");
  await ask(ted, "Запомни лична инструкция: когато те питам за резюме на обект, винаги отговаряй в markdown таблица с колони Параметър и Стойност.");
  const gone = await ask(ted, "Забрави правилото за сравняване на имоти");
  assert.equal(gone.action, "forget", JSON.stringify(gone));
  const left = await ask(ted, "Покажи наученото");
  assert.equal(left.items.length, 1);
  const gone2 = await ask(ted, "Забрави личната инструкция за резюме на обект");
  assert.equal(gone2.action, "forget");
  assert.equal((await ted.list(ctx)).length, 0);
});

test("Правилата на проект А не изтичат в проект Б или в общия чат", async () => {
  const { ted } = setupLearning();
  const a = { ...ctx, projectId: "projA" };
  const b = { ...ctx, projectId: "projB" };
  await ask(ted, "Запомни като правило: В проект Алфа винаги питай за бюджета.", a);
  await ask(ted, "Запомни като правило: В проект Бета винаги питай за квартала.", b);
  await ask(ted, "Запомни като правило: В общия чат пиши кратко.");
  const inA = await ted.context(a, "здравей");
  const inB = await ted.context(b, "здравей");
  const general = await ted.context(ctx, "здравей");
  assert.match(inA.prompt, /В проект Алфа/);
  assert.match(inA.prompt, /<project_memory>/);
  assert.doesNotMatch(inA.prompt, /В проект Бета|В общия чат/);
  assert.match(inB.prompt, /В проект Бета/);
  assert.match(inB.prompt, /<project_memory>/);
  assert.doesNotMatch(inB.prompt, /В проект Алфа|В общия чат/);
  assert.match(general.prompt, /В общия чат/);
  assert.doesNotMatch(general.prompt, /В проект Алфа|В проект Бета|<project_memory>/);
});

function setupProjects() {
  const state = { store: new Map(), status: 200, service: "test-server" };
  const learnCode = fs.readFileSync(require.resolve("../api/_ted-learning.js"), "utf8");
  const projCode = fs.readFileSync(require.resolve("../api/_ted-projects.js"), "utf8");
  const sb = { serviceRole: () => state.service, anon: () => "test-anon", url: () => "https://local.invalid" };
  const fetch = async (url, opt) => {
    const u = new URL(url), params = u.searchParams;
    const reply = (rows) => ({ ok: state.status === 200, status: state.status, json: async () => rows });
    assert.equal(u.pathname, "/rest/v1/nd_secrets");
    if (opt.method === "POST") {
      const row = JSON.parse(opt.body);
      state.store.set(row.key, row);
      return reply([row]);
    }
    if (opt.method === "DELETE") {
      const key = params.get("key").slice(3);
      const row = state.store.get(key); state.store.delete(key);
      return reply(row ? [row] : []);
    }
    const key = params.get("key") || "";
    if (key.startsWith("eq.")) {
      const row = state.store.get(key.slice(3));
      return reply(row ? [row] : []);
    }
    assert.match(key, /^like\./);
    const prefix = key.slice(5, -1);
    return reply(Array.from(state.store.values()).filter((r) => r.key.startsWith(prefix)).reverse());
  };
  function load(code) {
    const module = { exports: {} };
    vm.runInNewContext(code, { module, AbortSignal, fetch, require: (n) => n === "./_supabase-env.js" ? sb : require(n) });
    return module.exports;
  }
  return { state, ted: load(learnCode), projects: load(projCode) };
}

test("Запомни за този проект записва ОРЕЛ-99 само в проект А и изтриването маха проекта", async () => {
  const { ted, projects } = setupProjects();
  const alpha = await projects.create(ctx, "Тест Проект Алфа");
  const beta = await projects.create(ctx, "Тест Проект Бета");
  const a = { ...ctx, projectId: alpha.id };
  const b = { ...ctx, projectId: beta.id };
  const phrase = "Запомни за този проект правило: кодовото име на проекта е ОРЕЛ-99.";
  assert.equal(ted.isCommand(phrase), true);
  assert.equal(ted.isCommand("Запомни за проекта: кодовото име е ОРЕЛ-99."), true);
  assert.equal(ted.isCommand("Запази за този проект: кодовото име е ОРЕЛ-99."), true);
  assert.equal(ted.isCommand("правило за този проект: кодовото име е ОРЕЛ-99."), true);
  const denied = await ask(ted, phrase);
  assert.equal(denied.action, "clarify");
  const save = await ask(ted, phrase, a);
  assert.equal(save.handled, true, JSON.stringify(save));
  assert.equal(save.action, "save", JSON.stringify(save));
  assert.match(save.text, /Запазих правилото за проекта/);
  const inA = await ted.context(a, "Какво е кодовото име?");
  const inB = await ted.context(b, "Какво е кодовото име?");
  const general = await ted.context(ctx, "Какво е кодовото име?");
  assert.match(inA.prompt, /ОРЕЛ-99/);
  assert.match(inA.prompt, /<project_memory>/);
  assert.doesNotMatch(inB.prompt, /ОРЕЛ-99/);
  assert.doesNotMatch(general.prompt, /ОРЕЛ-99/);
  assert.equal((await ted.list(a)).some((item) => /ОРЕЛ-99/.test(item.text)), true);
  assert.equal((await ted.list(b)).length, 0);
  assert.equal((await ted.list(ctx)).length, 0);
  await ted.clear(a);
  await projects.remove(ctx, alpha.id);
  assert.equal(await projects.get(ctx, alpha.id), null);
  assert.equal((await projects.list(ctx)).some((item) => item.id === beta.id), true);
  assert.equal((await ted.list(a)).length, 0);
});

test("Историята пази реда на вмъкване и id при еднакъв timestamp", () => {
  const { chrono } = require("../api/_chat-history.js");
  const prompt = require("../api/_onyx-prompt.js");
  const same = "2026-12-27T10:00:00.000Z";
  const ordered = chrono([
    { id: 2, role: "assistant", text: "второ", created_at: same },
    { id: 1, role: "user", text: "първо", created_at: same },
    { id: 3, role: "user", text: "трето", created_at: "2026-12-27T10:00:01.000Z" }
  ]);
  assert.deepEqual(ordered.map((m) => m.text), ["първо", "второ", "трето"]);
  const insertion = prompt.chrono([
    { role: "user", text: "едно" },
    { role: "assistant", text: "две" },
    { role: "user", text: "три" }
  ]);
  assert.deepEqual(insertion.map((m) => m.text), ["едно", "две", "три"]);
  const hist = prompt.history([
    { id: 11, role: "user", text: "първо питане", created_at: same },
    { id: 12, role: "assistant", text: "първи отговор", created_at: same }
  ]);
  assert.deepEqual(hist.map((m) => m.text), ["първо питане", "първи отговор"]);
});

test("Кръстосаното припомняне подава дословни реплики без етикет за CRM имот", () => {
  const prompt = require("../api/_onyx-prompt.js");
  const mem = {
    related: [
      { role: "user", content: "Клиентът иска къща в Дибич до 180000 евро.", created_at: "2026-12-01" },
      { role: "assistant", content: "Записах търсенето за къща в Дибич.", created_at: "2026-12-01" }
    ]
  };
  const text = prompt.memo(mem, 1200);
  assert.match(text, /потребител: Клиентът иска къща в Дибич до 180000 евро/);
  assert.match(text, /асистент: Записах търсенето за къща в Дибич/);
  assert.match(text, /не са записи от CRM за имоти/);
  assert.doesNotMatch(text, /имотна карта|properties\.search|CRM запис за имот №/);
});
