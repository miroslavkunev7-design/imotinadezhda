// Fixes from the 0.1.3 review (FIXER): updates when „Автоматично…“ is off, focus after the first question, every chat
// in „Вижте всички…“, the Canvas belongs to one chat, Чат | Работа on pages, readable model name, the „+“ menu keeps
// its side, „Мислене“ raises a low effort, the light segmented control, the phone Плъгини rows, the Library link to
// the chat of an agent-made file, and small arrangement polish. Mock build only; every value is fictional.
import { test, expect } from "@playwright/test";
import { PHONE, guard, login, mockCalls, openModelMenu, openSettings, pickRgModel, send, shot } from "./helpers.js";

const AGENT = "lat=200&rg=1&consent=all&agent=1&rgStep=12&agentStep=60";
const rgAnswer = (page) => page.locator('.msg.a[data-engine="realgpt"]').last();
const finished = (a) => expect(a.locator(".macts")).toBeVisible({ timeout: 15000 });
async function openCanvasFromPlus(page) {
  await page.locator(".c-plus").click();
  await page.locator(".pop").getByRole("menuitem", { name: /^Още/ }).click();
  await page.locator(".pop").getByRole("menuitem", { name: /^Canvas/ }).click();
}

test("0.1.13 update panel: „Обнови“ shows the install with percent, a green tick and „Рестартирай“ in the same page", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&upd=available");
  const banner = page.getByTestId("upd-banner");
  await expect(banner).toContainText("Има нова версия 0.1.4-test.");
  await banner.getByTestId("upd-open").click();
  const panel = page.getByTestId("upd-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Изтегляне на новата версия");
  await expect(panel.getByTestId("upd-pct")).toHaveText(/^\d+ %$/);
  await expect(panel.getByTestId("upd-done")).toBeVisible();
  await expect(panel.getByTestId("upd-done")).toContainText("Новата версия е готова");
  await expect(panel.locator(".upd-steps li.us-done")).toHaveCount(4);
  await shot(page, "update-panel-ready.png");
  await panel.getByTestId("upd-restart").click();
  const calls = await mockCalls(page);
  expect(calls.updDownload).toBe(1);
  expect(calls.updInstall).toBe(1);
  await g.check();
});

test("updates in Settings: „Обнови“ opens the same panel; automatic download is off unless switched on", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&upd=available");
  await openSettings(page);
  const upd = page.getByTestId("updates");
  await expect(upd.getByTestId("upd-status")).toHaveText("Има нова версия 0.1.4-test. Натиснете „Обнови“.");
  await expect(upd.locator("#sw-upd-auto")).toHaveAttribute("aria-checked", "false");
  await upd.getByTestId("upd-download").click();
  await expect(page.getByTestId("upd-panel")).toBeVisible();
  await expect(page.getByTestId("upd-done")).toBeVisible();
  expect((await mockCalls(page)).updDownload).toBe(1);
  await g.check();
});

test("the first question from the Home keeps the keyboard in the composer", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=200");
  await page.locator("#composer").fill("Първи въпрос");
  await page.keyboard.press("Enter");
  await expect(page.locator(".msg.u")).toContainText("Първи въпрос");
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("composer");
  await page.keyboard.type("абв");
  await expect(page.locator("#composer")).toHaveValue("абв");
  await g.check();
});

test("„Вижте всички…“ lists every chat, newest first", async ({ page }) => {
  const g = guard(page);
  await page.setViewportSize({ width: 1366, height: 820 });
  await login(page, "lat=200&chats=33");
  const side = page.locator("aside.side");
  await expect(side.locator(".row", { hasText: /^Чат номер/ })).toHaveCount(20);
  await side.getByTestId("side-all").click();
  const rows = page.locator(".modal .sres .it");
  await expect(rows).toHaveCount(34); // „Нов чат“ + 33 chats
  await expect(rows.nth(1)).toContainText("Чат номер 33");
  await expect(rows.nth(32)).toContainText("Чат номер 2");
  await expect(rows.nth(33)).toContainText("Чат номер 1");
  await rows.nth(33).click();
  await expect(page.locator(".msg.u")).toContainText("Тестов въпрос 1");
  await g.check();
});

test("the Canvas belongs to its chat: not shown or sent in another chat, back with its chat", async ({ page }) => {
  const g = guard(page);
  await login(page, AGENT);
  await pickRgModel(page);
  await openCanvasFromPlus(page);
  await expect(page.getByTestId("canvas-pill")).toContainText("Canvas: Нов документ"); // the composer says it goes along
  await page.fill("#cv-txt", "Чернова на договор");
  await send(page, "Напиши договор за наем в Canvas");
  await finished(rgAnswer(page));
  expect((await mockCalls(page)).rgSend.at(-1).canvas).toBeTruthy();
  const first = page.locator("aside.side .row", { hasText: "Напиши договор за наем" });

  await page.getByTestId("side-new").click();
  await expect(page.getByTestId("canvas")).toHaveCount(0);
  await expect(page.getByTestId("canvas-pill")).toHaveCount(0);
  await send(page, "Друг въпрос без документ");
  await rgAnswer(page).getByTestId("approval-card").getByRole("button", { name: "Откажи" }).click();
  await finished(rgAnswer(page));
  expect((await mockCalls(page)).rgSend.at(-1).canvas).toBeUndefined(); // nothing of the other chat's Canvas went along

  await first.click();
  await expect(page.getByTestId("canvas")).toBeVisible();
  await expect(page.locator("#cv-ver option")).toContainText(["ChatGPT: първа чернова"]);
  await expect(page.locator("#cv-ver option")).toContainText(["ваша незапазена редакция"]);
  // Removing the tag closes the Canvas: nothing goes with the next question.
  await page.getByTestId("canvas-pill").getByRole("button", { name: "Затвори Canvas" }).click();
  await expect(page.getByTestId("canvas")).toHaveCount(0);
  await g.check();
});

test("Чат | Работа on a page opens that mode's start screen; arrow keys move between the tabs", async ({ page }) => {
  const g = guard(page);
  await page.setViewportSize({ width: 1366, height: 820 });
  await login(page, "lat=200&lib=1");
  await page.locator("aside.side").getByTestId("side-library").click();
  await expect(page.getByTestId("library-page")).toBeVisible();
  const toggle = page.getByTestId("mode-toggle");
  await toggle.getByRole("tab", { name: "Работа" }).click();
  await expect(page.getByTestId("library-page")).toHaveCount(0);
  await expect(page.locator(".home h1")).toHaveText("Върху какво ще работим?");
  const chat = toggle.getByRole("tab", { name: "Чат" });
  await expect(chat).toHaveAttribute("aria-controls", "main-area");
  // The new start screen puts the keyboard into the composer 30 ms later (App.jsx focusComposer) – let it land first.
  await expect.poll(() => page.evaluate(() => (document.activeElement && document.activeElement.id) || "")).toBe("composer");
  await chat.focus();
  // document.activeElement, not toBeFocused(): with parallel CI workers the page itself may not have window focus,
  // which Playwright reports as "inactive" although the right tab holds the focus.
  const active = () => page.evaluate(() => (document.activeElement && document.activeElement.id) || "");
  await page.keyboard.press("ArrowRight"); // from „Чат“ (not selected) the next tab is „Работа“
  await expect.poll(active).toBe("mode-tab-work");
  await page.keyboard.press("ArrowLeft");
  await expect(chat).toHaveAttribute("aria-selected", "true");
  await expect.poll(active).toBe(await chat.getAttribute("id"));
  await expect(page.locator(".home h1")).toContainText(/С какво да помогна|Здравей отново/);
  await g.check();
});

test("the Real GPT model stays readable at 1024 px; the „+“ menu never covers the top bar and keeps its side", async ({ page }) => {
  const g = guard(page);
  await page.setViewportSize({ width: 1024, height: 760 });
  await login(page, AGENT);
  await pickRgModel(page);
  const btn = page.getByTestId("model-btn");
  // 0.1.13.5: the composer's level button „Real GPT · модел · мислене ▾“; its title names the engine.
  await expect(btn).toContainText("Real GPT · Тест GPT А");
  await expect(btn).toHaveAttribute("title", /^Real GPT – /);
  const span = btn.locator("span").first();
  expect(await span.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true); // not cut with „…“

  const topBottom = (await page.locator(".shell .top").boundingBox()).y + (await page.locator(".shell .top").boundingBox()).height;
  await page.locator(".c-plus").click();
  const pop = page.locator(".pop");
  // The menu is first rendered off-screen (-9999) to measure itself, then placed: wait for the placement.
  const placed = async () => { let b = null; await expect.poll(async () => { b = await pop.boundingBox(); return b ? b.y : -1; }, { timeout: 5000 }).toBeGreaterThanOrEqual(0); return b; };
  const root = await placed();
  expect(root.y).toBeGreaterThanOrEqual(topBottom);
  const plus = await page.locator(".c-plus").boundingBox();
  // The side by the bottom edge: a tall „below“ menu is pushed up to fit (its top may be above „+“), its bottom never is.
  const isBelow = (b) => b.y + b.height > plus.y + plus.height;
  const below = isBelow(root);
  for (const name of [/^Добави от Библиотеката/, /^Работи в проект/]) {
    await pop.getByRole("menuitem", { name }).click();
    const box = await placed();
    expect(box.y).toBeGreaterThanOrEqual(topBottom);
    expect(isBelow(box)).toBe(below); // the same side as the first level
    await pop.getByRole("menuitem", { name: /^Назад/ }).click();
  }
  await g.check();
});

test("„Мислене“ raises an explicit „Мигновено“ effort to high for that question", async ({ page }) => {
  const g = guard(page);
  await login(page, AGENT);
  await pickRgModel(page);
  // 0.1.13.5: the effort is in the model menu (slider; „Разширени ›“ lists every level); „Мислене“ is under „+“ › „Още ›“.
  await openModelMenu(page);
  await page.locator(".pop").getByRole("menuitem", { name: /^Разширени/ }).click();
  await page.locator(".pop").getByRole("menuitem", { name: /Мигновено/ }).click();
  await expect(page.getByTestId("model-btn")).toContainText("· Мигновено");
  await page.locator(".c-plus").click();
  await page.locator(".pop").getByRole("menuitem", { name: /^Още/ }).click();
  await page.locator(".pop").getByRole("menuitem", { name: /^Мислене/ }).click();
  await expect(page.getByTestId("hint-thinking")).toBeVisible();
  await send(page, "Сравни два тестови имота");
  await rgAnswer(page).getByTestId("approval-card").getByRole("button", { name: "Откажи" }).click();
  await finished(rgAnswer(page));
  expect((await mockCalls(page)).rgSend.at(-1)).toMatchObject({ effort: "high", hints: ["thinking"] });
  await send(page, "Още един въпрос");
  await rgAnswer(page).getByTestId("approval-card").getByRole("button", { name: "Откажи" }).click();
  await finished(rgAnswer(page));
  expect((await mockCalls(page)).rgSend.at(-1).effort).toBe("none"); // without the hint the chosen effort stays
  await g.check();
});

test("light sheets: the unselected „Въпрос към Тед“ is readable; phone Плъгини rows do not squeeze the text", async ({ page }) => {
  const g = guard(page);
  await page.setViewportSize({ width: 1366, height: 820 });
  await login(page, "lat=200&sched=1");
  await page.locator("aside.side").getByTestId("side-scheduled").click();
  await page.getByRole("button", { name: /Нова задача/ }).click();
  const off = page.locator(".sched-form .seg button", { hasText: "Въпрос към Тед" });
  const color = await off.evaluate((el) => getComputedStyle(el).color);
  expect(color).toBe("rgb(59, 15, 29)"); // --ink (premium.css, palette 0.2: #3b0f1d), not the cream text of the dark bar

  await page.setViewportSize(PHONE);
  // 0.1.13.5: on the phone the pages open from the „Още“ tab of the bottom bar.
  await page.getByTestId("tab-more").click();
  await page.getByTestId("more-plugins").click();
  const crm = page.locator('.conn[data-plugin="crm"] .tx b');
  const lh = await crm.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || 20);
  expect((await crm.boundingBox()).height).toBeLessThan(lh * 1.6); // one line, not „CRM / „Имоти / Надежда““
  await g.check();
});

test("an agent-made file in Библиотека opens its chat", async ({ page }) => {
  const g = guard(page);
  await login(page, AGENT);
  await pickRgModel(page);
  await send(page, "Намери имоти и запиши оглед");
  const a = rgAnswer(page);
  await a.getByTestId("approval-card").getByRole("button", { name: "Откажи" }).click();
  await finished(a);
  await page.locator("aside.side").getByTestId("side-library").click();
  const item = page.locator(".lib-it", { hasText: "Тестова справка.docx" });
  await expect(item).toBeVisible();
  await item.getByRole("button", { name: "Отвори чата" }).click();
  await expect(page.locator(".msg.u").first()).toContainText("Намери имоти и запиши оглед");
  await g.check();
});

test("arrangement polish: disclaimer under the chips, Модел with the app settings, phone drawer foot, no repeated title", async ({ page }) => {
  const g = guard(page);
  await page.setViewportSize({ width: 1366, height: 820 });
  await login(page, "lat=200");
  const chips = await page.getByTestId("home-chips").boundingBox();
  const disc = await page.locator(".home .home-disc .disc").boundingBox();
  expect(disc.y).toBeGreaterThan(chips.y + chips.height - 1);
  await openSettings(page);
  const appGroup = page.locator('.set-grp[aria-label="Настройки на приложението"]');
  await expect(appGroup.locator('.set-row[data-row="model"]')).toBeVisible();
  await expect(page.locator('.set-grp[aria-label="Акаунт"] .set-row[data-row="model"]')).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.setViewportSize(PHONE);
  await page.locator(".burger").first().click();
  // 0.1.13.5 (the artifact): no logo header in the drawer – the gold „Нов“ and the search/settings pill at the bottom.
  await expect(page.locator(".ph-drawer .drawer-foot").getByTestId("drawer-new")).toBeVisible();
  await expect(page.locator(".ph-drawer .drawer-foot").getByTestId("side-search")).toBeVisible();
  await page.locator(".ph-drawer").getByTestId("me-btn").click();
  await page.locator(".pop").getByRole("menuitem", { name: /^Настройки/ }).click();
  await page.locator('.set-row[data-row="general"]').click();
  await expect(page.locator(".modal .set-ph .pane > h3").first()).toBeHidden();
  await g.check();
});
