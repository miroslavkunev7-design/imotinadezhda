// Менюто с модели: в чата се избират само нашият Onyx 7.3 и агентите от n8n; какво се случва със стар запазен
// избор и когато Onyx или n8n не отговори. Срещу мок моста (тестови данни). Последните тестове са за „Real GPT“ и
// „Real Claude“ (rgui=1 – само в тестовата версия) и за долната лента на телефона.
import { test, expect } from "@playwright/test";
import { guard, login, openSettings, PHONE, noHorizontalScroll, openModelMenu, send, lastAnswer, mockCalls, shot } from "./helpers.js";

const ONYX = "Onyx 7.3";
const N8N = ["Groq Qwen 3.8", "Groq GPT-OSS 120B", "Gemini", "ChatGPT", "Claude"];
const GONE = /Стар Gemini|Стар OpenAI|Стара Лама|Ollama|Real GPT|Real Claude|Вашият ChatGPT|GPT-6|Тест Claude|По подразбиране|Свържи/;
const lastFail = (page) => page.locator(".msg.a").last();
// Надписът се вижда целият: нищо от него не е отрязано с многоточие и бутонът е в екрана.
const whole = (el) => el.evaluate((b) => { const r = b.getBoundingClientRect(); return [b, ...b.querySelectorAll("*")].every((x) => x.scrollWidth <= x.clientWidth + 1 || getComputedStyle(x).display === "inline") && r.left >= 0 && r.right <= innerWidth; });

for (const [name, size] of [["390 px", { width: 390, height: 844 }], ["1440 px", { width: 1440, height: 900 }]]) {
  test(`${name}: only our Onyx and the five n8n agents, whatever else a server lists; the full name is on the button`, async ({ page }) => {
    const g = guard(page);
    await page.setViewportSize(size);
    await login(page, "lat=150&old=1&conn=all");
    await page.fill("#composer", "Здравей"); // на телефона бутонът с модела се показва, щом има текст
    const btn = page.getByTestId("model-btn");
    await expect(btn).toBeVisible();
    await expect(btn).toHaveText(new RegExp("^" + ONYX.replace(/[().]/g, "\\$&") + "$"));
    await page.waitForTimeout(350); // анимацията на полето
    expect(await whole(btn)).toBe(true);
    await shot(page, "onyx-composer-" + size.width + ".png");
    await openModelMenu(page);
    const pop = page.locator(".pop.pop-lvl");
    await expect(pop.locator(".it, [role=menuitem]").filter({ hasText: "Groq Qwen" }).first()).toBeVisible();
    const items = await pop.getByRole("menuitem").allInnerTexts();
    expect(items.map((t) => t.split("\n").map((x) => x.trim()).filter((x) => /[А-Яа-яA-Za-z]/.test(x))[0])).toEqual([ONYX, "Агенти n8n", ...N8N]);
    expect(await pop.innerText()).not.toMatch(GONE);
    await expect(pop.getByTestId("acc-n8n")).toContainText("5 модела");
    await expect(pop.getByTestId("lvl-range")).toHaveCount(0); // „Мислене“ беше само за Real GPT
    await noHorizontalScroll(page);
    await shot(page, "onyx-menu-" + size.width + ".png");
    await g.check();
  });
}

const LEVELS = [["Basic", "бързи отговори"], ["Pro", "за всеки ден"], ["Ultra", "дълбок анализ и проверка"], ["UltraCode", "код, проверен преди да го видиш"]];
for (const [name, size] of [["390 px", { width: 390, height: 844 }], ["1280 px", { width: 1280, height: 800 }]]) {
  test(`${name}: the level of Onyx 7.3 – one tap opens, one chooses, 44 px, remembered, sent with the question`, async ({ page }) => {
    const g = guard(page);
    await page.setViewportSize(size);
    await login(page, "lat=150");
    const btn = page.getByTestId("level-btn"), pop = page.locator(".pop.pop-levels");
    await expect(btn).toHaveText("Pro"); // видим и с празно поле
    const box = await btn.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
    expect(await whole(btn)).toBe(true);
    await btn.click();
    await expect(pop).toBeVisible();
    await expect(btn).toHaveAttribute("aria-expanded", "true");
    await expect(pop.getByRole("menuitem").locator(".tx")).toHaveText(LEVELS.map(([n, note]) => n + note));
    for (const it of await pop.getByRole("menuitem").all()) expect((await it.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await expect(pop.locator('[aria-current="true"]')).toContainText("Pro");
    await noHorizontalScroll(page);
    await shot(page, "onyx-levels-" + size.width + ".png");
    await pop.getByRole("menuitem", { name: /UltraCode/ }).click();
    await expect(pop).toHaveCount(0);
    await expect(btn).toHaveText("UltraCode");
    await page.fill("#composer", "Напиши ми формула");
    await page.waitForTimeout(350);
    expect(await whole(btn)).toBe(true); expect(await whole(page.getByTestId("model-btn"))).toBe(true);
    await page.keyboard.press("Enter");
    await expect(lastAnswer(page).getByTestId("model-chip")).toHaveText("Сървър · " + ONYX);
    expect((await mockCalls(page)).chat.at(-1)).toMatchObject({ effort: "ultracode" });
    expect(await page.evaluate(async () => (await window.__tedMock.bridge.store.getSettings()).onyxEffort)).toBe("ultracode");
    await g.check();
  });
}

test("the level is only for Onyx: an n8n agent has no button and gets no effort; back on Onyx the choice is still there", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
  const btn = page.getByTestId("level-btn"), models = page.locator(".pop.pop-lvl");
  await btn.click(); await page.getByTestId("level-basic").click();
  await openModelMenu(page); await models.getByRole("menuitem", { name: /Groq GPT-OSS 120B/ }).click();
  await expect(btn).toHaveCount(0);
  await send(page, "Здравей");
  await expect(lastAnswer(page).getByTestId("model-chip")).toContainText("Groq GPT-OSS 120B");
  expect((await mockCalls(page)).chat.at(-1).effort).toBeUndefined();
  await openModelMenu(page); await models.getByRole("menuitem", { name: /^\S*\s*Onyx 7\.3/ }).click();
  await expect(btn).toHaveText("Basic");
  await send(page, "Още един въпрос");
  await expect(lastAnswer(page).getByTestId("model-chip")).toHaveText("Сървър · " + ONYX);
  expect((await mockCalls(page)).chat.at(-1).effort).toBe("basic");
  await g.check();
});

test("Ultra says at once that it may take minutes; the level is also in the settings, only for Onyx", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=2500");
  await openSettings(page, "model");
  const pane = page.locator('.pane[data-pane="model"]'), levels = pane.getByTestId("set-levels");
  await expect(levels.getByRole("button").locator("b")).toHaveText(LEVELS.map(([n]) => n));
  await expect(levels.locator('[aria-pressed="true"] b')).toHaveText("Pro");
  await levels.getByRole("button", { name: /^Ultra дълбок/ }).click();
  await expect(levels.locator('[aria-pressed="true"] b')).toHaveText("Ultra");
  await shot(page, "onyx-levels-settings.png");
  await pane.locator(".radio", { hasText: "Groq Qwen 3.8" }).click(); await expect(levels).toHaveCount(0);
  await pane.locator(".radio", { hasText: ONYX }).first().click(); await expect(levels).toBeVisible();
  await page.keyboard.press("Escape");
  await send(page, "Анализирай офертата");
  await expect(page.getByTestId("waiting")).toHaveText("Onyx 7.3 мисли на ниво Ultra – до 5 минути");
  await expect(lastAnswer(page).getByTestId("model-chip")).toHaveText("Сървър · " + ONYX);
  await g.check();
});

test("a choice saved under an earlier name of our model opens the same model, without a note", async ({ page }) => {
  const g = guard(page);
  for (const saved of ["onyx-7.3", "Onyx 7.3 (стар надпис)"]) {
    await login(page, "lat=150&saved=" + encodeURIComponent(saved));
    await expect(page.getByTestId("model-btn")).toHaveText(ONYX);
    await expect(page.getByTestId("level-btn")).toHaveText("Pro");
    await expect(page.locator(".toast")).toHaveCount(0);
  }
  await send(page, "Здравей");
  expect((await mockCalls(page)).chat.at(-1)).toMatchObject({ effort: "pro" });
  await g.check();
});

test("an n8n agent answers when chosen (with the chat id as session); then Onyx again, without a session", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
  await send(page, "Първи въпрос");
  await expect(lastAnswer(page).getByTestId("model-chip")).toHaveText("Сървър · " + ONYX);
  expect((await mockCalls(page)).chat.at(-1).model || "").toBe("");
  await openModelMenu(page);
  const pop = page.locator(".pop.pop-lvl");
  await expect(pop.getByTestId("engine-note-n8n")).toContainText("Ако n8n не приеме задачата, отговаря " + ONYX);
  await pop.getByRole("menuitem", { name: /Groq GPT-OSS 120B/ }).click();
  await expect(page.getByTestId("model-btn")).toContainText("Тед (n8n) · Groq GPT-OSS 120B");
  await send(page, "Здравей");
  await expect(lastAnswer(page).getByTestId("model-chip")).toContainText("Тед (n8n) · Groq GPT-OSS 120B");
  const last = (await mockCalls(page)).chat.at(-1);
  expect(last.model).toBe("n8n:groq");
  expect(typeof last.session).toBe("string");
  expect(last.session.length).toBeGreaterThan(3);
  await openModelMenu(page);
  await expect(pop.getByTestId("acc-n8n")).toContainText("избран: Groq GPT-OSS 120B");
  await pop.getByRole("menuitem", { name: /^\S*\s*Onyx 7\.3/ }).click();
  await send(page, "Още един въпрос");
  expect((await mockCalls(page)).chat.at(-1).session).toBeUndefined();
  await g.check();
});

test("a model saved by an older version: Onyx answers, one note says it, and the choice is stored", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&saved=test-gemini&old=1");
  await expect(page.locator(".toast")).toHaveText("Избраният преди модел вече не се предлага – отговаря " + ONYX + ".");
  await expect(page.getByTestId("model-btn")).toHaveText(ONYX);
  await send(page, "Здравей");
  await expect(lastAnswer(page).getByTestId("model-chip")).toHaveText("Сървър · " + ONYX);
  expect((await mockCalls(page)).chat.at(-1).model || "").toBe("");
  expect(await page.evaluate(async () => { return (await window.__tedMock.bridge.store.getSettings()).model; })).toBe("");
  await g.check();
});

test("a saved „Real GPT“ goes to Onyx; a saved n8n agent stays, without any note", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&rg=1&eng=rg&rgui=0");
  await expect(page.locator(".toast")).toContainText("отговаря " + ONYX);
  await expect(page.getByTestId("model-btn")).toHaveText(ONYX);
  await send(page, "Здравей");
  await expect(lastAnswer(page).getByTestId("model-chip")).toHaveText("Сървър · " + ONYX);
  await login(page, "lat=150&saved=n8n:claude");
  await expect(page.getByTestId("model-btn")).toHaveText("Тед (n8n) · Claude");
  await expect(page.locator(".toast")).toHaveCount(0);
  await send(page, "Здравей");
  expect((await mockCalls(page)).chat.at(-1).model).toBe("n8n:claude");
  await g.check();
});

test("Onyx is offline: a clear message, no other model by itself; „Избери агент n8n“ and „Опитай отново“ finish the question", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=100&onyxFail=onyx_offline");
  await page.fill("#composer", "Какво имам утре?");
  await page.keyboard.press("Enter");
  const err = lastFail(page).getByTestId("error-banner");
  await expect(err).toContainText("Onyx 7.3 в момента не е достъпен");
  await expect(err.getByTestId("maybe-note")).toHaveCount(0);
  expect((await mockCalls(page)).chat).toHaveLength(1);
  await shot(page, "onyx-offline.png");
  await err.getByTestId("pick-n8n").click();
  await page.locator(".pop.pop-lvl").getByRole("menuitem", { name: /Groq Qwen 3\.8/ }).click();
  await expect(err.getByTestId("pick-n8n")).toHaveCount(0);
  await err.getByRole("button", { name: "Опитай отново" }).click();
  await expect(lastAnswer(page).getByTestId("model-chip")).toHaveText(/Тед \(n8n\) · Groq Qwen 3\.8/);
  const calls = (await mockCalls(page)).chat;
  expect(calls.map((c) => c.last)).toEqual(["Какво имам утре?", "Какво имам утре?"]);
  expect(calls[1].model).toBe("n8n:groq-llama");
  await g.check();
});

test("Onyx stopped after it changed CRM: the finished step is shown and a retry asks first", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=100&onyxFail=onyx_timeout&onyxDid=1");
  await page.fill("#composer", "Запиши оглед утре в 10");
  await page.keyboard.press("Enter");
  const row = lastFail(page), err = row.getByTestId("error-banner");
  await expect(err).toContainText("Onyx 7.3 не отговори навреме. Проверете в CRM");
  await expect(row).toContainText("промени в CRM"); // изпълнената стъпка остава на реда за дейността
  await err.getByRole("button", { name: "Опитай отново" }).click();
  await expect(page.locator(".modal, [role=alertdialog], [role=dialog]").last()).toContainText("Да опитам ли отново?");
  expect((await mockCalls(page)).chat).toHaveLength(1);
  await g.check();
});

test("Onyx is not set up on the server: its row says so, the n8n agents work, a retry appears after one is chosen", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=100&onyx=0");
  await page.fill("#composer", "Здравей");
  await page.keyboard.press("Enter");
  const err = lastFail(page).getByTestId("error-banner");
  await expect(err).toContainText("още не е настроен на сървъра");
  await expect(err.getByRole("button", { name: "Опитай отново" })).toHaveCount(0);
  await err.getByTestId("pick-n8n").click();
  const pop = page.locator(".pop.pop-lvl");
  await expect(pop.getByRole("menuitem", { name: /Onyx 7\.3/ })).toContainText("още не е настроен на сървъра");
  await pop.getByRole("menuitem", { name: /Groq Qwen 3\.8/ }).click();
  await err.getByRole("button", { name: "Опитай отново" }).click();
  await expect(lastAnswer(page).getByTestId("model-chip")).toContainText("Groq Qwen 3.8");
  await g.check();
});

test("n8n does not take the task: Onyx answers and says so", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=100&n8nFail=1&saved=n8n:gpt");
  await send(page, "Здравей");
  await expect(lastAnswer(page)).toContainText("Агентът в n8n не отговори – отговори " + ONYX);
  await expect(lastAnswer(page).getByTestId("model-chip")).toHaveText("Сървър · " + ONYX);
  await g.check();
});

test("settings and Плъгини: the same choice; nothing offers Real GPT or a ChatGPT plan", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=100&old=1");
  await openSettings(page, "model");
  const pane = page.locator('.pane[data-pane="model"]');
  await expect(pane.locator(".radio")).toHaveCount(6);
  await expect(pane.locator(".radio b")).toHaveText([ONYX, ...N8N]);
  await expect(pane.locator(".radio.on b")).toHaveText(ONYX);
  await pane.locator(".radio", { hasText: "Groq Qwen 3.8" }).click();
  await expect(pane.locator(".radio.on b")).toHaveText("Groq Qwen 3.8");
  for (const k of ["chatgpt", "usage", "browser"]) await expect(page.locator(`.modal .set-row[data-row="${k}"]`)).toHaveCount(0);
  for (const k of ["model", "personal", "voice", "notify", "helpc", "privacy", "safety"]) {
    await page.locator(`.modal .set-row[data-row="${k}"]`).click();
    expect(await page.locator(`.pane[data-pane="${k}"]`).innerText(), k).not.toMatch(/Real GPT|Real Claude|ChatGPT план/);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("model-btn")).toContainText("Groq Qwen 3.8");
  await page.getByTestId("side-plugins").click();
  await expect(page.locator('[data-plugin="chatgpt"]')).toHaveCount(0);
  await expect(page.locator('[data-conn="openai"]')).toContainText("OpenAI · ключ за снимки");
  await expect(page.locator('[data-conn="anthropic"]')).toHaveCount(0);
  expect(await page.locator(".page").innerText()).not.toMatch(/Real GPT|Real Claude|ChatGPT план/);
  await g.check();
});

test("Real Claude: „Свържи“ opens the key form (Max/Pro honesty), refuses a subscription token, then goes green with its models", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&rgui=1");
  await openModelMenu(page);
  const pop = page.locator(".pop.pop-lvl");
  await expect(pop.getByTestId("claude-connect")).toHaveText("Свържи");
  await expect(pop.getByTestId("dot-claude")).not.toHaveClass(/\bon\b/);
  await pop.getByTestId("acc-claude").click();
  const modal = page.locator(".modal");
  await expect(modal.locator(".mh h2")).toHaveText("Свържи Real Claude");
  await expect(modal.getByTestId("conn-ant-plan")).toContainText("Claude Pro/Max");
  await page.fill("#cn-ak", "sk-ant-oat01-SubscriptionTokenForE2eOnly000000");
  await page.getByTestId("conn-submit").click();
  await expect(modal.locator(".err")).toContainText("абонамента Claude Pro/Max");
  await page.fill("#cn-ak", "sk-ant-api03-GoodKeyForE2eOnly0000000000abcd");
  await page.getByTestId("conn-submit").click();
  await expect(page.locator(".modal")).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Тест Claude Opus");
  await openModelMenu(page);
  await expect(pop.getByTestId("dot-claude")).toHaveClass(/\bon\b/);
  await expect(pop.getByTestId("acc-claude")).toContainText("Свързан");
  await pop.getByTestId("acc-claude").click();
  await expect(pop.getByTestId("engine-note-claude")).toContainText("отделно от абонамента");
  await pop.getByRole("menuitem", { name: /Тест Claude Opus/ }).click();
  await expect(page.getByTestId("model-btn")).toContainText("Real Claude · Тест Claude Opus");
  await send(page, "Кратък въпрос");
  expect((await mockCalls(page)).chat.at(-1).model).toBe("ant:claude-test-opus");
  await g.check();
});

test("phone: the bar is Начало · Работа · Още; Работа switches to the work home, Дот is in „Още“", async ({ page }) => {
  const g = guard(page);
  await page.setViewportSize(PHONE);
  await login(page, "lat=150");
  await expect(page.locator(".top.ph .rb-dot")).toBeVisible();          // the gold dot of the artifact
  await page.getByTestId("tab-work").click();
  await expect(page.getByTestId("tab-work")).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".home h1")).toContainText("Върху какво ще работим");
  await page.getByTestId("tab-home").click();
  await expect(page.getByTestId("tab-home")).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".home h1")).toContainText("Здравей отново");
  await page.getByTestId("tab-more").click();
  await expect(page.getByTestId("more-dot")).toBeVisible();
  await page.getByTestId("more-dot").click();
  await expect(page.getByTestId("dot-setup")).toBeVisible();
  await noHorizontalScroll(page);
  await g.check();
});

test("phone: the model sheet shows the groups and Real GPT / Real Claude without horizontal scroll", async ({ page }) => {
  const g = guard(page);
  await page.setViewportSize(PHONE);
  await login(page, "lat=150&conn=all&rgui=1");
  await openModelMenu(page);
  const pop = page.locator(".pop.pop-lvl");
  await expect(pop.getByTestId("acc-realgpt")).toContainText("Свързан");
  await expect(pop.getByTestId("acc-claude")).toContainText("Свързан");
  await pop.getByTestId("acc-claude").click();
  await expect(pop.getByRole("menuitem", { name: /Тест Claude Haiku/ })).toBeVisible();
  await noHorizontalScroll(page);
  await g.check();
});
