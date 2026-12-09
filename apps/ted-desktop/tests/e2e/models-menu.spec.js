// 0.2.1 – менюто с модели по групи и телефонът като артефакта: „Ollama (Лама) ›“, „Тед (n8n) ›“, „Real GPT“ и
// „Real Claude“ със „Свържи“ и зелена точка; долната лента Начало · Работа · Още. Срещу мок моста (тестови данни).
import { test, expect } from "@playwright/test";
import { guard, login, PHONE, noHorizontalScroll, openModelMenu, send, lastAnswer, mockCalls } from "./helpers.js";

test("families open in place: all Ollama models in one „Ollama (Лама)“ group", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&ollama=1");
  await openModelMenu(page);
  const pop = page.locator(".pop.pop-lvl");
  const acc = pop.getByTestId("acc-f-ollama");
  await expect(acc).toContainText("Ollama (Лама)");
  await expect(acc).toContainText("3 модела");
  await expect(acc).toHaveAttribute("aria-expanded", "false");
  await expect(pop.getByRole("menuitem", { name: /Тестова Лама А/ })).toHaveCount(0);
  await acc.click();
  await expect(acc).toHaveAttribute("aria-expanded", "true");
  await expect(pop.getByRole("menuitem", { name: /Тестова Лама А/ })).toBeVisible();
  await pop.getByRole("menuitem", { name: /Тестова Лама Б/ }).click();
  await expect(page.getByTestId("model-btn")).toContainText("Тестова Лама Б");
  // reopened: the group with the chosen model is open and says which one is chosen
  await openModelMenu(page);
  await expect(pop.getByTestId("acc-f-ollama")).toHaveAttribute("aria-expanded", "true");
  await expect(pop.getByTestId("acc-f-ollama")).toContainText("избран: Тестова Лама Б");
  await g.check();
});

test("Тед (n8n): its models are in one group; the chat is sent with the n8n model and the chat id as session", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
  await openModelMenu(page);
  const pop = page.locator(".pop.pop-lvl");
  await pop.getByTestId("acc-n8n").click();
  await expect(pop.getByTestId("engine-note-n8n")).toContainText("агентът на Тед в n8n");
  await pop.getByRole("menuitem", { name: /Groq GPT-OSS 120B/ }).click();
  await expect(page.getByTestId("model-btn")).toContainText("Тед (n8n) · Groq GPT-OSS 120B");
  await send(page, "Здравей");
  await expect(lastAnswer(page).getByTestId("model-chip")).toContainText("Тед (n8n) · Groq GPT-OSS 120B");
  const last = (await mockCalls(page)).chat.at(-1);
  expect(last.model).toBe("n8n:groq");
  expect(typeof last.session).toBe("string");
  expect(last.session.length).toBeGreaterThan(3);
  // other models never send a session (nothing new goes to the server for them)
  await openModelMenu(page);
  await pop.getByRole("menuitem", { name: /По подразбиране/ }).click();
  await send(page, "Още един въпрос");
  expect((await mockCalls(page)).chat.at(-1).session).toBeUndefined();
  await g.check();
});

test("Real Claude: „Свържи“ opens the key form (Max/Pro honesty), refuses a subscription token, then goes green with its models", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150");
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
  await login(page, "lat=150&ollama=1&conn=all");
  await openModelMenu(page);
  const pop = page.locator(".pop.pop-lvl");
  await expect(pop.getByTestId("acc-realgpt")).toContainText("Свързан");
  await expect(pop.getByTestId("acc-claude")).toContainText("Свързан");
  await pop.getByTestId("acc-claude").click();
  await expect(pop.getByRole("menuitem", { name: /Тест Claude Haiku/ })).toBeVisible();
  await noHorizontalScroll(page);
  await g.check();
});
