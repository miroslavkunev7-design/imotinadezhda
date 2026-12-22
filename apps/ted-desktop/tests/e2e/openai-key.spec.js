// Плъгини → Конектори → „OpenAI · ключ за снимки“: ключът е само за снимките (GPT Image), моделите му не се избират в чата
// (групата „Real GPT“ е само в тестовата версия с rgui=1) – срещу мок моста (тестови данни, нищо не излиза в мрежата; истинската проверка е в api/_openai.test.js).
import { test, expect } from "@playwright/test";
import { guard, login, PHONE, noHorizontalScroll, openModelMenu, send, lastAnswer, mockCalls } from "./helpers.js";

const KEY = "sk-proj-TestKeyForE2eOnly_0000000000wxyz";
async function openPlugins(page) {
  const vp = page.viewportSize();
  if (vp && vp.width <= 640) { await page.getByTestId("tab-more").click(); await page.getByText("Плъгини").first().click(); }
  else await page.getByTestId("side-plugins").click();
  const sec = page.getByTestId("connectors");
  await expect(sec.locator('[data-conn="openai"]')).not.toHaveAttribute("data-status", "loading");
  return sec;
}
const connCalls = (page) => page.evaluate(() => (window.__tedMock.calls.connectors || []).slice());
async function connect(page, sec, key) {
  await sec.getByTestId("conn-oai-connect").click();
  await page.fill("#cn-ok", key);
  await page.getByTestId("conn-submit").click();
}

test("OpenAI card: private key form with the how-to, honest errors, masked status, Провери", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
  const sec = await openPlugins(page);
  const oa = sec.locator('[data-conn="openai"]');
  await expect(oa).toContainText("OpenAI · ключ за снимки");
  await expect(oa.locator(".status")).toHaveText("Не е свързан");
  await oa.getByTestId("conn-oai-connect").click();
  const modal = page.locator(".modal");
  await expect(modal).toContainText("В чата отговаря Onyx 7.3 (лично наш) или избраният агент от n8n, не OpenAI.");
  await expect(modal.getByTestId("conn-oai-howto")).toContainText("Settings → Billing");
  await expect(modal.getByTestId("conn-oai-howto")).toContainText("platform.openai.com → API keys");
  await expect(modal.locator("#cn-ok")).toHaveAttribute("type", "password");
  await expect(modal.locator("#cn-ok")).toHaveAttribute("autocomplete", "new-password");
  // формат, невалиден ключ, неподдържана държава – честни текстове, нищо не се записва
  await page.fill("#cn-ok", "моят ключ");
  await page.getByTestId("conn-submit").click();
  await expect(modal.locator(".err")).toContainText("sk-proj-");
  await page.fill("#cn-ok", "sk-proj-BADkeyForE2eOnly_000000000000");
  await page.getByTestId("conn-submit").click();
  await expect(modal.locator(".err")).toContainText("OpenAI отказа ключа");
  await expect(modal.locator("#cn-ok")).toHaveValue(""); // полето се изчиства след всеки опит
  await page.fill("#cn-ok", "sk-proj-COUNTRYkeyForE2eOnly_0000000000");
  await page.getByTestId("conn-submit").click();
  await expect(modal.locator(".err")).toContainText("unsupported_country_region_territory");
  await page.fill("#cn-ok", KEY);
  await page.getByTestId("conn-submit").click();
  await expect(modal).toHaveCount(0);
  await expect(oa.locator(".status")).toHaveText("Свързан");
  await expect(oa).toContainText("sk-proj-••••wxyz · има кредити");
  await expect(oa.getByTestId("conn-oai-info")).toContainText("GPT-6.2 Sol");
  await expect(oa.getByTestId("conn-oai-info")).toContainText("gpt-image-2.6-flare");
  await expect(oa.getByTestId("conn-out")).toContainText("Снимките вече се правят с вашия ключ.");
  expect(await page.locator("body").innerText()).not.toContain("TestKeyForE2eOnly");
  await oa.getByTestId("conn-oai-check").click();
  await expect(oa.getByTestId("conn-out")).toContainText("Работи · Модели: GPT-6.2 Sol");
  expect(await connCalls(page)).toEqual(["marketplace", "core_connectors", "list", "sites.list", "skills", "oai.connect", "oai.connect", "oai.connect", "oai.connect", "list", "check", "list"]);
  await g.check();
});

test("a connected key adds nothing to the model menu", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
  const sec = await openPlugins(page);
  await connect(page, sec, KEY);
  await expect(sec.locator('[data-conn="openai"] .status')).toHaveText("Свързан");
  await page.getByTestId("side-new").click();
  await openModelMenu(page);
  const pop = page.locator(".pop.pop-lvl");
  await expect(pop.getByRole("menuitem", { name: /Groq Qwen 3\.8/ })).toBeVisible();
  expect(await pop.innerText()).not.toMatch(/GPT-6|Real GPT/);
  await g.check();
});

test("rgui=1, the model menu: Real GPT turns green after connecting the key and opens its models; the chat goes with oai:gpt-6.2-sol", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&rgui=1");
  await openModelMenu(page);
  await expect(page.getByTestId("realgpt-connect")).toHaveText("Свържи");
  await expect(page.getByTestId("dot-realgpt")).not.toHaveClass(/\bon\b/);
  await page.keyboard.press("Escape");
  const sec = await openPlugins(page);
  await connect(page, sec, KEY);
  await expect(sec.locator('[data-conn="openai"] .status')).toHaveText("Свързан");
  await page.getByTestId("side-new").click();
  await openModelMenu(page);
  const pop = page.locator(".pop.pop-lvl");
  await expect(pop.getByTestId("dot-realgpt")).toHaveClass(/\bon\b/);
  await expect(pop.getByTestId("acc-realgpt")).toContainText("Свързан");
  await pop.getByTestId("acc-realgpt").click();
  await expect(pop.getByTestId("engine-note-own")).toContainText("без пренасочване");
  await expect(pop.getByRole("menuitem", { name: /GPT-6\.2 Astra/ })).toBeVisible();
  await pop.getByRole("menuitem", { name: /GPT-6\.2 Sol/ }).click();
  await expect(pop).toHaveCount(0);
  await send(page, "Здравей, кажи нещо кратко");
  await expect(lastAnswer(page)).toContainText("Тестов отговор");
  await expect(lastAnswer(page).getByTestId("model-chip")).toContainText("GPT-6.2 Sol");
  const calls = await mockCalls(page);
  expect(calls.chat.at(-1).model).toBe("oai:gpt-6.2-sol");
  await g.check();
});

test("credits used up: the card says so; Прекъсни deletes the key and the group (rgui=1) leaves the menu", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&rgui=1");
  const sec = await openPlugins(page);
  await connect(page, sec, "sk-proj-EMPTYkeyForE2eOnly_00000000000");
  const oa = sec.locator('[data-conn="openai"]');
  await expect(oa).toContainText("кредитите за месеца свършиха");
  await expect(oa.getByTestId("conn-oai-info")).toContainText("credit_balance_exhausted");
  await expect(oa.getByTestId("conn-out")).toHaveClass(/bad/);
  await page.getByTestId("side-new").click();
  await openModelMenu(page);
  await expect(page.getByTestId("dot-realgpt")).toHaveClass(/\bon\b/);
  await page.keyboard.press("Escape");
  const sec2 = await openPlugins(page);
  const oa2 = sec2.locator('[data-conn="openai"]');
  await oa2.getByTestId("conn-oai-disconnect").click();
  await page.getByTestId("conn-confirm").click();
  await expect(oa2.locator(".status")).toHaveText("Не е свързан");
  await expect(oa2.getByTestId("conn-out")).toContainText("ключът е изтрит от сървъра");
  await page.getByTestId("side-new").click();
  await openModelMenu(page);
  await expect(page.locator(".pop.pop-lvl").getByRole("menuitem", { name: /Onyx 7\.3/ })).toBeVisible();
  await expect(page.getByTestId("realgpt-connect")).toBeVisible();
  await g.check();
});

test("phone 400 px: the card and its form fit without horizontal scroll", async ({ page }) => {
  const g = guard(page);
  await page.setViewportSize(PHONE);
  await login(page, "lat=150&conn=all");
  const sec = await openPlugins(page);
  const oa = sec.locator('[data-conn="openai"]');
  await oa.scrollIntoViewIfNeeded();
  await expect(oa.locator(".status")).toHaveText("Свързан");
  await expect(oa.getByTestId("conn-oai-info")).toContainText("GPT-6 Luna");
  await noHorizontalScroll(page);
  await oa.getByTestId("conn-oai-change").click();
  await expect(page.locator(".modal")).toContainText("Смени OpenAI ключа");
  await noHorizontalScroll(page);
  await page.keyboard.press("Escape");
  await g.check();
});
