// Rich Ted rendering: tables, fenced code, Mermaid SVG, graphic_card variants, XSS.
// Пускане: node tests/ted-rich-ui.cjs
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "mobile", "ash.js"), "utf8");

function el() {
  return {
    style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {},
    appendChild() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    remove() {}
  };
}

const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  Promise,
  URL,
  TextDecoder,
  AbortController,
  MutationObserver: class { observe() {} disconnect() {} },
  fetch: async () => ({ ok: true, json: async () => ({}) }),
  sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  navigator: { clipboard: { writeText: async () => {} }, userAgent: "node" },
  location: { pathname: "/mobile/crm/crm-nachalo.html", search: "", hash: "", href: "https://imotinadezhda.bg/mobile/crm/crm-nachalo.html" },
  document: {
    readyState: "complete",
    visibilityState: "visible",
    documentElement: { classList: { contains() { return false; } } },
    head: { appendChild() {}, append() {} },
    body: { appendChild() {} },
    createElement: el,
    querySelector() { return null; },
    addEventListener() {}
  },
  addEventListener() {},
  innerWidth: 390
};
sandbox.window = sandbox;
sandbox.self = sandbox;
sandbox.top = sandbox;
sandbox.NDAshNoWidget = true;
sandbox.globalThis = sandbox;

vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: "mobile/ash.js" });
assert.equal(typeof sandbox.NDAsh.fmt, "function");
assert.equal(typeof sandbox.NDAsh.renderUiBlocks, "function");

const fmt = sandbox.NDAsh.fmt;
const renderUiBlocks = sandbox.NDAsh.renderUiBlocks;

const table = fmt("| Тип | Площ |\n| --- | --- |\n| Тристаен | 86 |\n| Къща | 140 |");
assert.match(table, /<table class="ted-md-table">/);
assert.match(table, /Тристаен/);
assert.doesNotMatch(table, /\| Тип \|/);

const py = fmt("```python\nprint('<script>alert(1)</script>')\n```");
assert.match(py, /<pre class="ted-code"|<div class="ted-code">/);
assert.match(py, /<pre><code>/);
assert.match(py, /print\(&#39;&lt;script&gt;alert\(1\)&lt;\/script&gt;&#39;\)|&lt;script&gt;/);
assert.doesNotMatch(py, /<script>alert/);

const mer = fmt("```mermaid\ngraph TD\nA[Старт] --> B[Край]\n```");
assert.match(mer, /<svg[\s\S]*<\/svg>/);
assert.match(mer, /Старт/);
assert.doesNotMatch(mer, /graph TD/);

const xss = fmt("<img src=x onerror=alert(1)>\n\n| A | B |\n| --- | --- |\n| <script>x</script> | 1 |");
assert.doesNotMatch(xss, /<script>/);
assert.doesNotMatch(xss, /<img src=x/);
assert.match(xss, /&lt;script&gt;/);

const links = fmt("Виж [обявата](https://imotinadezhda.bg/x) и **важно**.\n- точка");
assert.match(links, /nda-dl/);
assert.match(links, /<b>важно<\/b>/);
assert.match(links, /<li>точка<\/li>|• точка/);

const fence = fmt("```graphic-card\n" + JSON.stringify({
  variant: "kpi",
  label: "Доходност",
  value: "37,50%",
  accent: "green",
  rows: [{ label: "Наем", value: "€ 620" }],
  table: { columns: ["Описание", "Сума"], rows: [["Такса", "€ 40"]] }
}) + "\n```");
assert.match(fence, /ted-gc-kpi/);
assert.match(fence, /37,50%/);
assert.match(fence, /#22c55e/);

const fence2 = fmt("```json:graphic-card\n" + JSON.stringify({
  variant: "status_table",
  title: "Етапи",
  columns: ["Задача", "Статус"],
  rows: [["Оглед", "✅"], ["Банка", "🟡"], ["Нотариус", "?"]]
}) + "\n```");
assert.match(fence2, /ted-gc-table/);
assert.match(fence2, /✅/);

const xssCard = renderUiBlocks([{
  type: "graphic_card",
  variant: "kpi",
  label: "<script>alert(1)</script>",
  value: "<img src=x onerror=alert(1)>",
  rows: [{ label: "A", value: "<b>x</b>" }]
}]);
assert.match(xssCard, /ted-gc/);
assert.doesNotMatch(xssCard, /<script>/);
assert.doesNotMatch(xssCard, /<img src=x/);
assert.match(xssCard, /&lt;script&gt;/);

const variants = renderUiBlocks([
  { type: "graphic_card", variant: "architecture", eyebrow: "СИСТЕМА", hero: { title: "Onyx 7.3", subtitle: "ядро" }, nodes: [{ icon: "⌘", label: "CRM" }, { icon: "◎", label: "Памет" }, { icon: "✉", label: "Поща" }], tiles: [{ icon: "1", label: "Търсене" }, { icon: "2", label: "Огледи" }, { icon: "3", label: "Сделки" }], highlight: "Готово" },
  { type: "graphic_card", variant: "flowchart", title: "Поток", subtitle: "сделка", nodes: [{ label: "Клиент", color: "blue" }, { label: "Оферта", color: "green" }], progress: { label: "Напредък", percent: 60 } },
  { type: "graphic_card", variant: "config", title: "Настройки", fields: [{ id: "host", label: "Хост", value: "imotinadezhda.bg" }], status: [{ key: "API", value: "online", color: "green" }] },
  { type: "graphic_card", variant: "status_table", title: "Статус", columns: ["Име", "Статус"], rows: [["Тед", "✅"]] }
]);
assert.match(variants, /ted-gc-arch/);
assert.match(variants, /ted-gc-grid/);
assert.match(variants, /ted-gc-flow/);
assert.match(variants, /<svg/);
assert.match(variants, /ted-gc-config/);
assert.match(variants, /Копирай конфигурацията/);
assert.match(variants, /ted-gc-table/);
assert.match(variants, /ted-gc-tile/);
assert.match(src, /word-break:keep-all/);
assert.match(src, /grid-template-columns:repeat\(3,1fr\)/);
assert.match(src, /border-radius:16px/);
assert.match(src, /#0d0e11/);
assert.match(src, /#16181d/);
assert.match(src, /#22c55e/);

const composed = renderUiBlocks([{
  type: "graphic_card",
  id: "audit-1",
  sections: [
    { type: "header", title: "Одит", subtitle: "документи", eyebrow: "CRM", badge: "живо", accent: "green" },
    { type: "kpi_hero", label: "Готово", value: "70%", color: "green", rows: [{ label: "Файлове", value: "12", color: "white" }] },
    { type: "stat_row", items: [{ label: "Общо", value: "70", color: "white" }, { label: "ОК", value: "48", color: "green" }, { label: "Чакат", value: "22", color: "amber" }], segments: [{ pct: 68, color: "green" }, { pct: 32, color: "amber" }] },
    { type: "progress_bar", label: "Напредък", value_text: "48/70", pct: 68, color: "green" },
    { type: "stages", overall_label: "Етапи", allow_add_stage: true, allow_add_subtask: true, allow_edit: true, stages: [{ id: "st1", num: 1, title: "Преглед", time_badge: "След 17:30", subtasks: [{ id: "a", title: "Сканирай", done: true }, { id: "b", title: "<script>x</script>", done: false, files_enabled: true }] }] },
    { type: "accordion_groups", filters: ["Всички", "Потвърдени", "За проверка"], show_expand_all: true, groups: [{ title: "Досие", done_count: 1, total_count: 2, items: [{ title: "Лична карта", status: "done" }, { title: "Скица", status: "warn" }] }] },
    { type: "category_tabs", tabs: [{ id: "docs", title: "Документи", count_label: "2", icon: "📄", color: "blue", items: [{ title: "Нотариален акт", icon: "📄" }] }, { id: "photos", title: "Снимки", count_label: "4", icon: "🖼", color: "green", items: [{ title: "Фасада" }] }] },
    { type: "tile_grid", columns: 2, items: [{ title: "Шумен", subtitle: "център", icon: "⌂", accent: "blue" }] },
    { type: "callout", tone: "warn", text: "⚠ 4 документа без уточнен брой страници" },
    { type: "table", title: "Суми", headers: ["Описание", "Сума"], rows: [["Такса", "€ 40"]], sortable: true }
  ]
}]);
assert.match(composed, /data-gc-id="audit-1"/);
assert.match(composed, /ted-gc-stage/);
assert.match(composed, /data-gc-check/);
assert.match(composed, /Добави етап/);
assert.match(composed, /Добави подзадача/);
assert.match(composed, /Прикачване на документ/);
assert.match(composed, /Разгъни всички/);
assert.match(composed, /data-gc-filter/);
assert.match(composed, /data-gc-tab/);
assert.match(composed, /ted-gc-call warn/);
assert.match(composed, /4 документа без уточнен брой страници/);
assert.doesNotMatch(composed, /<script>/);
assert.match(composed, /&lt;script&gt;/);
assert.match(composed, /data-gc-theme-toggle/);
assert.match(composed, /--gc-accent:#22c55e/);
assert.match(src, /--gc-bg:var\(--gc-bg\)|--gc-bg:#0d0e11/);
assert.match(src, /gcHex/);

const themed = renderUiBlocks([
  { type: "graphic_card", id: "gold-card", variant: "kpi", label: "Злато", value: "9%", theme: { preset: "gold", accent: "#d4af37" } },
  { type: "graphic_card", id: "bad-card", variant: "kpi", value: "1", theme: { preset: "royal", bg: "#fff;background:red", accent: "javascript:alert(1)", text: "#abc" } }
]);
assert.match(themed, /data-gc-id="gold-card"/);
assert.match(themed, /--gc-accent:#d4af37/);
assert.match(themed, /data-gc-preset="royal"/);
assert.match(themed, /--gc-text:#abc/);
assert.doesNotMatch(themed, /background:red|javascript:alert/);
assert.match(themed, /--gc-bg:#0e0a16/);
assert.match(src, /--gc-accent/);
assert.match(src, /data-gc-accent-pick/);
assert.match(src, /light-emerald/);
assert.match(src, /function hexToRgb/);
assert.match(src, /function relLum/);
assert.match(src, /function contrastRatio/);
assert.match(src, /function pickReadableText/);
assert.match(src, /#16a34a/);
assert.match(src, /data-gc-live/);
assert.match(src, /transition:width \.25s ease,background-color \.25s ease/);

const lowContrast = renderUiBlocks([{
  type: "graphic_card",
  id: "contrast-1",
  theme: { bg: "#ffffff", surface: "#fffdf9", text: "#f5f5f7", muted: "#eeeeee", accent: "#7a162b", border: "#7a162b" },
  sections: [{ type: "header", title: "Контраст" }, { type: "stages", overall_label: "Общ LIVE прогрес", stages: [{ id: "s1", title: "Етап", subtasks: [{ id: "t1", title: "A", done: true }, { id: "t2", title: "B", done: false }, { id: "t3", title: "C", done: false }] }] }]
}]);
assert.match(lowContrast, /data-gc-mode="light"/);
assert.doesNotMatch(lowContrast, /--gc-text:#f5f5f7/);
assert.match(lowContrast, /--gc-text:#111827|--gc-text:#1e1b18|--gc-text:#000000/);
assert.match(lowContrast, /Общ LIVE прогрес/);
assert.match(lowContrast, /data-gc-live="low"/);
assert.match(lowContrast, /data-gc-check/);

const twoTone = renderUiBlocks([{ type: "graphic_card", id: "ivory", variant: "kpi", value: "1", theme: { preset: "ivory-burgundy" } }]);
assert.match(twoTone, /--gc-bg:#fffdf9/);
assert.match(twoTone, /--gc-accent:#7a162b/);
assert.match(twoTone, /data-gc-mode="light"/);

const burgundyWhite = renderUiBlocks([{
  type: "graphic_card",
  id: "bordo-white",
  theme: { bg: "#5c1022", surface: "#ffffff", accent: "#c9a227" },
  sections: [
    { type: "header", title: "План", subtitle: "етапи", eyebrow: "LIVE" },
    { type: "stages", overall_label: "Общ LIVE прогрес", allow_add_stage: true, stages: [{ id: "s1", title: "Етап 1", subtasks: [{ id: "t1", title: "Готово", done: true }, { id: "t2", title: "Чака", done: false, files_enabled: true }] }] }
  ]
}]);
assert.match(burgundyWhite, /--gc-bg:#5c1022/);
assert.match(burgundyWhite, /--gc-surface:#ffffff/);
assert.match(burgundyWhite, /--gc-bg-text:#ffffff|--gc-bg-text:#f5f5f7|--gc-bg-text:#fffdf9/);
assert.match(burgundyWhite, /--gc-surface-text:#111827|--gc-surface-text:#1e1b18|--gc-surface-text:#000000/);
assert.match(burgundyWhite, /data-gc-bg-mode="dark"/);
assert.match(burgundyWhite, /data-gc-surface-mode="light"/);
assert.match(burgundyWhite, /--gc-surface-done:#15803d/);
assert.match(burgundyWhite, /--gc-surface-todo:#b45309/);
assert.match(burgundyWhite, /Бордо и бяло/);
assert.match(burgundyWhite, /Червено и бяло/);
assert.match(src, /burgundy-white/);
assert.match(src, /red-white/);
assert.match(src, /gcPickText7/);
assert.match(src, /--gc-bg-text/);
assert.match(src, /--gc-surface-text/);

const redOnly = renderUiBlocks([{ type: "graphic_card", id: "red-auto", variant: "kpi", value: "1", theme: { bg: "#8f1d2c" } }]);
assert.match(redOnly, /--gc-bg:#8f1d2c/);
assert.match(redOnly, /--gc-surface:#ffffff/);
assert.match(redOnly, /--gc-bg-text:#ffffff|--gc-bg-text:#f5f5f7|--gc-bg-text:#fffdf9/);

const presetRW = renderUiBlocks([{ type: "graphic_card", id: "rw", variant: "kpi", value: "1", theme: { preset: "red-white" } }]);
assert.match(presetRW, /--gc-bg:#8f1d2c/);
assert.match(presetRW, /--gc-surface:#ffffff/);
assert.match(presetRW, /data-gc-preset="red-white"/);

const ui = renderUiBlocks([
  { type: "table", columns: ["Град", "Цена"], rows: [["Шумен", "100000"]] },
  { type: "mermaid", code: "flowchart LR\nA-->B" },
  { type: "chart", kind: "bar", labels: ["A", "B"], values: [3, 5] },
  { type: "card", title: "План", stages: [{ title: "Оглед", done: true }] },
  { type: "calc", inputs: [{ id: "a", label: "A", value: 2 }], outputs: [{ id: "b", label: "B", expr: "a*2" }] },
  { type: "canvas", text: "Чернова" },
  { type: "web_app", html: "<p>ok</p>" },
  { type: "map", lat: 43.27, lng: 26.92, label: "Шумен" }
]);
assert.match(ui, /ted-ui-table/);
assert.match(ui, /ted-ui-filter/);
assert.match(ui, /<svg/);
assert.match(ui, /ted-chart/);
assert.match(ui, /data-ui="card"/);
assert.match(ui, /data-ui="calc"/);
assert.match(ui, /contenteditable/);
assert.match(ui, /sandbox="allow-scripts"/);
assert.match(ui, /openstreetmap/);

const wav = "https://169.58.15.6/api/v1/site-media/aabbcc.wav";
const spoken = fmt("[Аудио](" + wav + ")");
assert.match(spoken, /data-ted-audio="https:\/\/169\.58\.15\.6\/api\/v1\/site-media\/aabbcc\.wav"/);
assert.match(spoken, /ted-audio/);
assert.match(fmt("https://cdn.example.test/reply.mp3"), /data-ted-audio="https:\/\/cdn\.example\.test\/reply\.mp3"/);
assert.match(fmt("линк https://cdn.example.test/reply.ogg край"), /data-ted-audio="https:\/\/cdn\.example\.test\/reply\.ogg"/);
for (const bad of ["http://cdn.example.test/reply.wav", "javascript:alert(1)", "https://cdn.example.test/reply.wav\" onload=\"alert(1)"]) {
  const html = fmt("[Аудио](" + bad + ")");
  assert.doesNotMatch(html, /data-ted-audio="http:/);
  assert.doesNotMatch(html, /data-ted-audio="javascript:/);
  assert.doesNotMatch(html, /href="javascript:/);
  assert.doesNotMatch(html, /<audio[^>]+onload/);
}
assert.match(src, /createElement\(["']audio["']\)/);
assert.match(src, /preload/);
assert.match(src, /audio\/\*,\.wav,\.mp3,\.m4a,\.ogg,\.webm/);
assert.match(src, /DeepShark · Onyx 7\.3/);
assert.match(src, /voice_token/);
assert.match(src, /nda-dot/);

console.log("ted-rich-ui: ok");
