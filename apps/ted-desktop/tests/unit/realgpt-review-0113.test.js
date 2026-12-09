// 0.1.13 Real GPT review (docs/CONTRACT.md §2, §4, §8.2, §9.1) and „Без препращане“ (§23): the renderer's wiring of the fixes whose
// logic lives in tested pure helpers (src/lib/chat.js, src/lib/files.js), checked in the sources like the other seam
// tests – and the rule that nothing opens ChatGPT by itself, in Тед for Windows, web Тед and the CRM site's Тед.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const app = read("src/App.jsx");

describe("Real GPT review fixes in the window (src/App.jsx)", () => {
  it("F3: „Модел не е наличен“ offers „Избери друг модел“; a model gone from the list is caught before sending", () => {
    expect(app).toMatch(/e\.code === "quota" \|\| \(m\.engine === "realgpt" && e\.code === "model"\) \? <button className="b" onClick=\{\(ev\) => a\(\)\.openPop\("model", ev\)\}>Избери друг модел<\/button>/);
    expect(app).toMatch(/if \(rgModelGone\(rgModels, S\.rgModel\)\) \{ toast\("Избраният модел вече не е наличен[^"]*"\); done\(""\); return; \}/);
  });

  it("F4/F9: the model list goes through rgModelsView; a sign-in failure refreshes the status once (no loop, no click flag)", () => {
    expect(app).toMatch(/const v = rgModelsView\(r, again === true\);/);
    expect(app).toMatch(/if \(v\.refresh\) refreshRg\(true\);/);
    expect(app).toMatch(/if \(s\.connected && s\.planEnabled !== false\) loadRgModels\(again === true\);/);
    expect(app).toMatch(/async function refreshRg\(again\) \{\n[^\n]*\n\s*applyRg\(st, again === true\);/);
  });

  it("F6: without Ted's tools the photos of earlier questions go with the history (this window's payloads only)", () => {
    expect(app).toMatch(/const imagesOf = tools \? null : \(m\) => \(\(payloads\.current\.get\(m\.id\) \|\| \{\}\)\.items \|\| \[\]\)\.filter\(\(f\) => f\.kind === "image" && f\.data\)/);
    expect(app).toMatch(/const messages = rgHistory\(prior, 20, imagesOf, prep\.images\.reduce\(/);
  });

  it("F8: „encryption unavailable“ keeps its own banner text instead of a silent „ChatGPT не е свързан“", () => {
    expect(app).toMatch(/\{ connected: false, \.\.\.\(st && st\.storage === false \? \{ storage: false \} : \{\}\) \}/);
    expect(app).toContain("rg.storage === false ? \"Защитеното хранилище на Windows не е достъпно – запазеният вход с ChatGPT не може да се прочете.\"");
  });

  it("F13: the end of the CRM session mid-answer is an error with the session text, never „Спряно от вас“", () => {
    expect(app).toMatch(/const cutText = r && r\.code === "session_cut" \? \(tools \? SESSION_CUT_TEXT : SESSION_CUT_PLAIN_TEXT\) : null;/);
    expect(app).toMatch(/const stopped = !!r && r\.code === "aborted";/);
  });

  it("F19: „Опитай отново“ follows retryOffered", () => {
    expect(app).toMatch(/const canRetry = retryOffered\(m\);/);
  });

  it("F20: „Рестартирай“ while Тед answers asks first", () => {
    expect(app).toMatch(/if \(busyRef\.current\) setConfirm\(\{ title: "Тед още отговаря", text: "Рестартът ще спре текущия отговор\.[^"]*", okLabel: "Рестартирай", ok: go \}\);\s*else go\(\);/);
  });
});

describe("„Без препращане“: ChatGPT opens only on the employee's click", () => {
  it("the window opens the ChatGPT panel only from the top-bar button and the card's buttons", () => {
    const calls = [...app.matchAll(/^.*openPanel\(.*$/gm)].map((m) => m[0].trim());
    // 0.2.2: on the desktop „ChatGPT ↗“ opens the small Real GPT connect; the panel is its link (a click there too)
    expect(calls.length).toBe(5);
    for (const line of calls) {
      expect(line, line).toMatch(/async function openPanel\(args\)|onPanel=\{\(args\) => a\(\)\.openPanel\(args\)\}|onChatGpt=\{\(\) => \(ted\.web \? openPanel\(\{ bare: true \}\) : setModal\("realgpt"\)\)\}|onPanel=\{ted\.web \? null : \(\) => \{ close\(\); openPanel\(\{ bare: true \}\); \}\}/);
    }
    // No other path of the renderer calls the panel or the browser link of ChatGPT.
    const src = fs.readdirSync(path.join(root, "src"), { recursive: true }).map(String)
      .filter((f) => /\.(js|jsx)$/.test(f) && !f.startsWith("mock") && !f.startsWith("web"));
    const users = src.filter((f) => /ted\.chatgpt\.open\(|ted\.realgpt\.openInChatGpt\(/.test(read(path.join("src", f))));
    expect(users.sort()).toEqual(["App.jsx", path.join("components", "agent", "OpenInChatGptCard.jsx")].sort());
  });

  it("the card's main button says „Отвори в ChatGPT ↗“ (or copies first when the prompt is too long for a link)", () => {
    const card = read("src/components/agent/OpenInChatGptCard.jsx");
    expect(card).toMatch(/onClick=\{open\}[^\n]*\{fits \? "Отвори в ChatGPT ↗" : "Копирай и отвори ChatGPT ↗"\}<\/button>/);
    expect(card).toContain('data-testid="chatgpt-copy"');
    expect(card).toContain('data-testid="chatgpt-open-browser"');
    expect(card).not.toMatch(/useEffect/); // nothing runs on its own when the card appears
  });

  it("the agent keeps research and analysis in Тед; the card is only for pictures and video and never opens itself", () => {
    const rules = read("electron/agent/instructions.js");
    expect(rules).toContain("само за снимки и видео/Sora");
    expect(rules).toContain("не ги препращай към ChatGPT");
    expect(rules).toContain("Не казвай, че ChatGPT се отваря или е отворен.");
    expect(read("electron/agent/tools-spec.js")).toContain("Проучване, анализ, текст и документи правиш тук сам, без карта.");
  });

  it("CRM site's Тед („Real ChatGPT“): ➤ keeps the request in the chat; chatgpt.com opens only from its button", () => {
    const ash = read("../../mobile/ash.js");
    const start = ash.indexOf('if (me.id === "chatgpt") {');
    const end = ash.indexOf("lastTry = voice", start);
    expect(start).toBeGreaterThan(0);
    const branch = ash.slice(start, end);
    const opens = [...branch.matchAll(/openGpt\(/g)];
    expect(opens).toHaveLength(1);
    expect(branch).toMatch(/gob\.onclick = function \(\) \{\s*var g = openGpt\(text\);/);
    expect(branch).toContain('gob.textContent = "Отвори в ChatGPT ↗"');
    expect(branch).toContain('gcb.textContent = "Копирай заявката"');
    expect(branch).toMatch(/if \(text\) \{ agentBump\("chatgpt"\); agentDone\("chatgpt"\); agentUse\("chatgpt"\); \}/); // counts unchanged
    expect(ash).not.toContain("отваря се chatgpt.com с нея до CRM");
  });
});
