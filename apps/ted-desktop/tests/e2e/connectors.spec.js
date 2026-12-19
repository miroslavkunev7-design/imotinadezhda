// Плъгини → „Конектори“ (CONTRACT §24.2) срещу мок моста (тестови данни, нищо не излиза в мрежата).
import { test, expect } from "@playwright/test";
import { guard, login, PHONE, noHorizontalScroll, shot } from "./helpers.js";

const TOKEN = "123456789:AAEfakeTokenForTestsOnly_abcdefghij";
async function openPlugins(page) {
  const vp = page.viewportSize();
  if (vp && vp.width <= 640) { await page.getByTestId("tab-more").click(); await page.getByText("Плъгини").first().click(); }
  else await page.getByTestId("side-plugins").click();
  const sec = page.getByTestId("connectors");
  await expect(sec.locator('[data-conn="email"]')).not.toHaveAttribute("data-status", "loading");
  return sec;
}
const card = (sec, id) => sec.locator(`[data-conn="${id}"]`);
const connCalls = (page) => page.evaluate(() => (window.__tedMock.calls.connectors || []).slice());

test("marketplace ConnectCard starts Notion OAuth without leaking tokens", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
  await openPlugins(page);
  await expect(page.getByTestId("marketplace-page")).toContainText("Notion");
  await page.getByTestId("marketplace-page").getByRole("button", { name: "Инсталирай" }).first().click();
  await expect(page.getByTestId("connect-card")).toBeVisible();
  await page.getByTestId("connect-card-start").click();
  await expect(page.getByTestId("connect-card-ready")).toContainText("PKCE: S256");
  await expect(page.getByTestId("connect-card-ready")).not.toContainText("access_token");
  await g.check();
});

test("connectors: real status on open only, the existing rows stay, nothing polls", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
  expect(await connCalls(page)).toEqual([]); // нищо преди отваряне на раздела
  const sec = await openPlugins(page);
  for (const p of ["crm", "chatgpt", "web", "mail", "cal"]) await expect(page.locator(`.conn[data-plugin="${p}"]`)).toBeVisible();
  await expect(page.getByTestId("marketplace-page")).toBeVisible();
  for (const id of ["email", "meta", "hooks", "telegram", "mcp", "sites"]) await expect(card(sec, id)).toBeVisible();
  for (const id of ["email", "meta", "telegram"]) await expect(card(sec, id).locator(".status")).toHaveText("Не е свързан");
  const opened = await connCalls(page);
  expect(opened.filter((a) => a === "list" || a === "sites.list")).toEqual(["list", "sites.list"]);
  expect(opened).toEqual(expect.arrayContaining(["marketplace", "skills"]));
  await page.waitForTimeout(1500);
  expect(await connCalls(page)).toEqual(opened); // без таймери
  await sec.getByTestId("conn-refresh").click();
  await expect.poll(async () => (await connCalls(page)).filter((a) => a === "list" || a === "sites.list")).toEqual(["list", "sites.list", "list", "sites.list"]);
  await g.check();
});

test("Telegram: private token form → connected → find chat → send", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
  const sec = await openPlugins(page);
  await sec.getByTestId("conn-tg-connect").click();
  const modal = page.locator(".modal");
  await expect(modal).toContainText("@BotFather");
  await expect(modal.locator("#cn-tt")).toHaveAttribute("type", "password");
  await modal.locator("#cn-tt").fill("not-a-token");
  await page.getByTestId("conn-submit").click();
  await expect(modal.locator(".err")).toContainText("BotFather");
  await modal.locator("#cn-tt").fill(TOKEN);
  await page.getByTestId("conn-submit").click();
  await expect(modal).toHaveCount(0);
  const tg = card(sec, "telegram");
  await expect(tg.locator(".status")).toHaveText("Свързан");
  await expect(tg).toContainText("@test_imoti_bot");
  await expect(tg).not.toContainText(TOKEN);
  await tg.getByTestId("conn-tg-find").click();
  await expect(tg.getByTestId("conn-out")).toContainText("Чат: Тестов Брокер");
  await tg.getByTestId("conn-tg-text").fill("Оглед утре в 10:00");
  await tg.getByTestId("conn-tg-send").click();
  await expect(tg.getByTestId("conn-out")).toContainText("Изпратено до Тестов Брокер");
  await tg.getByRole("button", { name: "Прекъсни" }).click();
  await page.getByTestId("conn-confirm").click();
  await expect(tg.locator(".status")).toHaveText("Не е свързан");
  await g.check();
});

test("n8n: https only, Тест and Пусни show the real status and answer", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
  const sec = await openPlugins(page);
  await sec.getByTestId("conn-hook-add").click();
  await page.fill("#cn-hn", "Нов клиент");
  await page.fill("#cn-hu", "http://n8n.example.test/webhook/abc");
  await page.getByTestId("conn-submit").click();
  await expect(page.locator(".modal .err")).toContainText("https://");
  await page.fill("#cn-hu", "https://n8n.example.test/webhook/0f9a1c2b3d4e5f60718293a4b5c6d7e8");
  await page.getByTestId("conn-submit").click();
  const hk = card(sec, "hooks");
  const item = hk.locator('[data-hook="Нов клиент"]');
  await expect(item).toContainText("n8n.example.test/webhook/…d7e8"); // адресът е маскиран
  await item.getByTestId("conn-hook-test").click();
  await expect(item.getByTestId("conn-out")).toContainText("HTTP 200");
  await expect(item.getByTestId("conn-out")).toContainText("Workflow was started");
  await item.getByTestId("conn-hook-run").click();
  await page.fill("#cn-rp", "{ не е json");
  await page.getByTestId("conn-submit").click();
  await expect(page.locator(".modal .err")).toContainText("JSON");
  await page.fill("#cn-rp", '{"client":"Тестов Клиент"}');
  await page.getByTestId("conn-submit").click();
  await expect(item.getByTestId("conn-out")).toContainText("Пуснато · HTTP 200");
  await g.check();
});

test("MCP по линк: connect, list tools, call one with JSON arguments", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
  const sec = await openPlugins(page);
  await sec.getByTestId("conn-mcp-add").click();
  await page.fill("#cn-cn", "Тестов сървър");
  await page.fill("#cn-cu", "https://mcp.example.test/mcp");
  await page.selectOption("#cn-ca", "bearer");
  await expect(page.locator("#cn-ct")).toHaveAttribute("type", "password");
  await page.fill("#cn-ct", "secret-1234");
  await page.getByTestId("conn-submit").click();
  const it = card(sec, "mcp").locator('[data-mcp="Тестов сървър"]');
  await expect(it).toContainText("2 инструмента");
  await expect(it).toContainText("Bearer ••••1234");
  await expect(it).not.toContainText("secret-1234");
  await it.getByTestId("conn-mcp-tools").click();
  await expect(it).toContainText("само четене");
  await it.getByTestId("conn-mcp-call").first().click();
  await page.fill("#cn-ma", '{"city":"Шумен"}');
  await page.getByTestId("conn-submit").click();
  await expect(page.locator(".modal [data-testid='conn-out']")).toContainText('Тестов резултат от „search_listings“ с {"city":"Шумен"}');
  await page.keyboard.press("Escape");
  await g.check();
});

test("Meta: user token → choose page → publish rules → posts with comments", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
  const sec = await openPlugins(page);
  await sec.getByTestId("conn-meta-connect").click();
  await expect(page.locator(".modal")).toContainText("pages_manage_posts");
  await page.fill("#cn-mt", "USER_TOKEN_xxxxxxxxxxxxxxxx");
  await page.getByTestId("conn-submit").click();
  await page.getByTestId("conn-meta-page").first().click();
  const meta = card(sec, "meta");
  await expect(meta.locator(".status")).toHaveText("Свързан");
  await expect(meta).toContainText("Instagram @test_imoti");
  await meta.getByTestId("conn-meta-publish").click();
  await page.fill("#cn-pt", "Тестова публикация");
  await page.selectOption("#cn-pg", "instagram");
  await page.getByTestId("conn-submit").click();
  await expect(page.locator(".modal .err")).toContainText("Instagram изисква снимка");
  await page.fill("#cn-pu", "https://example.test/snimka.jpg");
  await page.getByTestId("conn-submit").click();
  await expect(meta.getByTestId("conn-out")).toContainText("Публикувано в Instagram");
  await meta.getByTestId("conn-meta-posts").click();
  await expect(meta.getByTestId("conn-meta-postlist")).toContainText("Каква е квадратурата?");
  await g.check();
});

test("Моята поща: provider hint (Gmail app password) and save through /api/email's actions", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
  const sec = await openPlugins(page);
  await sec.getByTestId("conn-email-connect").click();
  await expect(page.getByTestId("conn-email-hint")).toContainText("Парола за приложение");
  await expect(page.locator("label[for='cn-mw']")).toHaveText("Парола за приложение");
  await page.selectOption("#cn-mp", "abv");
  await expect(page.getByTestId("conn-email-hint")).toContainText("ABV");
  await page.selectOption("#cn-mp", "gmail");
  await page.fill("#cn-me", "test.broker@example.test");
  await page.fill("#cn-mw", "abcd efgh ijkl mnop");
  await page.getByTestId("conn-submit").click();
  const em = card(sec, "email");
  await expect(em.locator(".status")).toHaveText("Свързан");
  await expect(em).toContainText("te•••@example.test");
  await em.getByTestId("conn-email-check").click();
  await expect(em.getByTestId("conn-out")).toContainText("тестово писмо е изпратено");
  expect(await connCalls(page)).toEqual(expect.arrayContaining(["email.providers", "email.get", "email.set", "email.test"]));
  await g.check();
});

test("Сайтове с вход: saved domains from the cloud browser, forget one", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&conn=all");
  const sec = await openPlugins(page);
  const sites = card(sec, "sites");
  await expect(sites.locator('[data-site="imot.bg"]')).toContainText("6 бисквитки");
  await sites.locator('[data-site="olx.bg"]').getByTestId("conn-site-forget").click();
  await page.getByTestId("conn-confirm").click();
  await expect(sites.locator('[data-site="olx.bg"]')).toHaveCount(0);
  await expect(sites.locator('[data-site="imot.bg"]')).toBeVisible();
  await sites.getByTestId("conn-site-add").click();
  await page.getByTestId("conn-site-url").fill("www.imot.bg");
  await page.getByRole("button", { name: "Отвори входа" }).click();
  const form = page.getByTestId("conn-site-login");
  await expect(form).toContainText("Вход в www.imot.bg");
  await expect(form.locator("input[type=password]")).toHaveCount(1);
  await g.check();
});

test("phone 400 px: the section fits, cards wrap, a connect form opens", async ({ page }) => {
  const g = guard(page);
  await page.setViewportSize(PHONE);
  await login(page, "lat=150&conn=all");
  const sec = await openPlugins(page);
  await sec.scrollIntoViewIfNeeded();
  await expect(card(sec, "telegram").locator(".status")).toHaveText("Свързан");
  await noHorizontalScroll(page);
  await shot(page, "connectors-phone.png");
  await card(sec, "hooks").getByTestId("conn-hook-add").click();
  await expect(page.locator(".modal")).toBeVisible();
  await noHorizontalScroll(page);
  await page.keyboard.press("Escape");
  await g.check();
});
