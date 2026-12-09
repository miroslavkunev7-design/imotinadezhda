// 0.1.13.5 „Карти на плана“: detection of plan / checklist / stages / stats sections in an answer's Markdown tree and
// the strict ```ted-ui JSON block (src/components/PlanCards.jsx). Pure functions – no DOM, no network.
import { describe, it, expect } from "vitest";
import { parseBlocks } from "../../src/lib/md.js";
import { detectPlans, planFromJson, isHttps, splitEyebrow, tally, MAX_ITEMS } from "../../src/components/PlanCards.jsx";

const D = (md) => detectPlans(parseBlocks(md));
const plans = (md) => D(md).filter((n) => n.t === "plan").map((n) => n.plan);
const plain = (nodes) => (nodes || []).map((n) => (n.t === "text" ? n.v : n.c ? plain(n.c) : "")).join("");

describe("automatic detection from Markdown", () => {
  it("a heading + GFM task list → one progress card with done/total", () => {
    const out = D("Увод.\n\n### Глава 3 — Препоръки\n- [x] Първа\n- [x] Втора\n- [ ] Трета\n\nКрай.");
    expect(out.map((n) => n.t)).toEqual(["p", "plan", "p"]);
    const p = out[1].plan;
    expect(p.kind).toBe("progress");
    expect(plain(p.title)).toBe("Глава 3 — Препоръки");
    expect(p.items.map((i) => [plain(i.c), i.done])).toEqual([["Първа", true], ["Втора", true], ["Трета", false]]);
    expect(tally(p.items)).toEqual({ done: 2, total: 3, pct: 67 });
  });

  it("a bold line + emoji checklist (✅ ☑️ ✔️ ⬜ ☐ ⏳) → progress card; the marks are stripped", () => {
    const [p] = plans("**Днес:**\n\n- ✅ Огледи\n- ☑️ Оферта\n- ✔️ Имейл\n- ⬜ Договор\n- ☐ Банка\n- ⏳ Нотариус");
    expect(p.kind).toBe("progress");
    expect(plain(p.title)).toBe("Днес");
    expect(p.items.map((i) => plain(i.c))).toEqual(["Огледи", "Оферта", "Имейл", "Договор", "Банка", "Нотариус"]);
    expect(p.items.map((i) => i.done)).toEqual([true, true, true, false, false, false]);
    expect(p.items[5].wait).toBe(true);
  });

  it("consecutive „Етап N — …“ sections → ONE stages card; the heading above becomes its title", () => {
    const md = "## План за деня\n\n### Етап 1 — Подготовка\n- [x] а\n- [x] б\n\n---\n\n### Етап 2 — Огледи\n- [ ] в\n- [x] г\n\n### Етап 3 — Документи\n- [ ] д\n\nСледва още.";
    const out = D(md);
    expect(out.map((n) => n.t)).toEqual(["plan", "p"]);
    const p = out[0].plan;
    expect(p.kind).toBe("stages");
    expect(plain(p.title)).toBe("План за деня");
    expect(p.stages.map((s) => [plain(s.title), tally(s.items).done, s.items.length])).toEqual([
      ["Етап 1 — Подготовка", 2, 2], ["Етап 2 — Огледи", 1, 2], ["Етап 3 — Документи", 0, 1],
    ]);
  });

  it("English chapter / step / phase headings count as stages too; a single stage stays a progress card", () => {
    expect(plans("### Chapter 02 — A\n- [x] a\n\n### Chapter 03 — B\n- [ ] b")[0].kind).toBe("stages");
    expect(plans("### Стъпка 1\n- [x] a\n- [ ] b")[0].kind).toBe("progress");
    // „Етапите“ is not „Етап“ – a word boundary is required.
    expect(plans("### Етапите\n- [x] a\n\n### Етапите 2\n- [x] b").map((p) => p.kind)).toEqual(["progress", "progress"]);
  });

  it("a heading + 3–8 „**Етикет:** стойност“ lines → stats card; a link line right after is its button", () => {
    const out = D("### Видео — V2\n**Продължителност:** 20 секунди\n**Резолюция:** 720 × 1280\n**Сцени**: 4/4\n\n[Виж готовото видео](https://example.com/v.mp4)");
    expect(out).toHaveLength(1);
    const p = out[0].plan;
    expect(p.kind).toBe("stats");
    expect(p.stats.map((s) => [plain(s.k), plain(s.v)])).toEqual([["Продължителност", "20 секунди"], ["Резолюция", "720 × 1280"], ["Сцени", "4/4"]]);
    expect(p.button).toEqual({ t: "Виж готовото видео", href: "https://example.com/v.mp4" });
    // as a bullet list too
    expect(plans("### Имот\n- **Цена:** 99 000 €\n- **Площ:** 65 кв.м\n- **Етаж:** 3")[0].kind).toBe("stats");
  });

  it("is conservative: ordinary lists, tables, short stat blocks and untitled checklists are left alone", () => {
    const keep = [
      "### Съвети\n- първо\n- второ\n- трето",                          // ordinary bullets
      "### Задачи\n- [x] готово\n- обикновен ред",                       // mixed list
      "- [x] а\n- [ ] б",                                                // checklist without a title
      "Текст\n\n- [x] а\n- [ ] б",                                       // title must be a heading / bold line
      "# Голямо заглавие\n- [x] а\n- [ ] б",                             // h1 is not a section title
      "### Данни\n**Цена:** 1\n**Площ:** 2",                             // only 2 stat lines
      "### Данни\n**Цена:** 1\n**Площ:** 2\nобикновен ред",              // not every line is a stat
      "**Тестова справка** (измислени числа)\n\n- Активни имоти: 3\n- Огледи тази седмица: 2",
      "| A | B |\n|---|---|\n| 1 | 2 |",
      "### Плюсове\n- ❌ скъпо\n- ✅ ново",                                // ❌ is not a checklist mark
    ];
    for (const md of keep) expect(D(md), md).toEqual(parseBlocks(md));
  });

  it("a half-typed last item while streaming does not turn the card back into a list", () => {
    const [p] = plans("### Днес\n- [x] а\n- [ ] б\n- [");
    expect(p.kind).toBe("progress");
    expect(p.items).toHaveLength(2);
  });

  it("splitEyebrow separates „Етап 2 —“ from the title text", () => {
    expect(splitEyebrow([{ t: "text", v: "Етап 2 — Огледи" }])).toEqual({ eyebrow: "Етап 2", rest: [{ t: "text", v: "Огледи" }] });
    expect(splitEyebrow([{ t: "text", v: "CHAPTER 03 — Character References" }]).eyebrow).toBe("CHAPTER 03");
    expect(splitEyebrow([{ t: "text", v: "Подготовка" }]).eyebrow).toBe("");
  });
});

describe("explicit ```ted-ui JSON block", () => {
  it("valid progress / stages / stats blocks become cards (both ted-ui and ted-plan)", () => {
    const pr = D('```ted-ui\n{"type":"progress","title":"Глава 3","label":"архивирани","items":[{"t":"а","done":true},{"t":"б"}]}\n```');
    expect(pr[0].t).toBe("plan");
    expect(pr[0].plan).toMatchObject({ kind: "progress", label: "архивирани" });
    expect(pr[0].plan.items.map((i) => i.done)).toEqual([true, false]);
    const st = D('```ted-plan\n{"type":"stages","stages":[{"t":"Етап 1 — А","items":[{"t":"x","done":true}]},{"t":"Етап 2 — Б","done":false}]}\n```');
    expect(st[0].plan.kind).toBe("stages");
    expect(st[0].plan.title).toBeNull();
    const ss = planFromJson(JSON.stringify({ type: "stats", title: "Видео", stats: [{ k: "Кредити", v: 0, good: true }], button: { t: "Виж", href: "https://example.com/v" }, foot: "MP4 · 24 FPS" }));
    expect(ss).toMatchObject({ kind: "stats", button: { t: "Виж", href: "https://example.com/v" }, foot: "MP4 · 24 FPS" });
    expect(ss.stats[0]).toMatchObject({ v: [{ t: "text", v: "0" }], good: true });
  });

  it("invalid JSON or a wrong shape stays a normal code block", () => {
    const bad = [
      "{нe е json",
      '"низ"',
      "[]",
      '{"type":"chart","title":"x","items":[]}',
      '{"type":"progress","title":"x","items":[]}',
      '{"type":"progress","items":[{"t":"а"}]}',                                 // no title
      '{"type":"progress","title":"x","items":[{"t":5}]}',
      '{"type":"progress","title":"x","items":[{"t":"а","done":"yes"}]}',
      '{"type":"progress","title":"' + "я".repeat(161) + '","items":[{"t":"а"}]}',
      JSON.stringify({ type: "progress", title: "x", items: Array.from({ length: MAX_ITEMS + 1 }, () => ({ t: "а" })) }),
      '{"type":"stats","title":"x","stats":[{"k":"а","v":{"x":1}}]}',
      '{"type":"stats","title":"x","stats":[{"k":"а","v":"1"}],"button":{"t":"Виж","href":"javascript:alert(1)"}}',
    ];
    for (const code of bad) {
      expect(planFromJson(code), code).toBeNull();
      const out = D("```ted-ui\n" + code + "\n```");
      expect(out[0].t, code).toBe("code");
    }
    // other languages are never parsed
    expect(D('```json\n{"type":"progress","title":"x","items":[{"t":"а"}]}\n```')[0].t).toBe("code");
  });

  it("button links: only https – no http, mailto, javascript, data or file", () => {
    expect(isHttps("https://example.com/x")).toBe(true);
    for (const h of ["http://example.com", "mailto:a@b.bg", "javascript:alert(1)", "data:text/html,x", "file:///C:/x", "https://a b", "", null]) expect(isHttps(h), String(h)).toBe(false);
    const http = '{"type":"stats","title":"x","stats":[{"k":"а","v":"1"}],"button":{"t":"Виж","href":"http://example.com"}}';
    expect(planFromJson(http)).toBeNull();
    // a Markdown stats block followed by an http link: no button, the link line stays
    const out = D("### Данни\n**А:** 1\n**Б:** 2\n**В:** 3\n\n[Виж](http://example.com)");
    expect(out.map((n) => n.t)).toEqual(["plan", "p"]);
    expect(out[0].plan.button).toBeNull();
  });
});

describe("prompts ask for the plan shape", () => {
  it("the Real GPT rules and the server's staff prompt carry the formatting instruction", async () => {
    const { AGENT_RULES } = await import("../../electron/agent/instructions.js");
    expect(AGENT_RULES).toContain("„### Етап N — Заглавие“");
    expect(AGENT_RULES).toContain("„- [x] …“");
    const fs = await import("node:fs");
    const modes = fs.readFileSync(new URL("../../../../api/_ted-modes.js", import.meta.url), "utf8");
    expect(modes).toContain("ФОРМАТ НА ПЛАН");
  });
});
