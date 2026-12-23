// Shared helpers for the renderer tests (mock build only; see playwright.config.mjs).
import fs from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";

export const DESKTOP = { width: 1366, height: 860 };
export const PHONE = { width: 400, height: 860 };
export const SHOTS = process.env.TED_SHOTS_DIR || path.resolve("test-results/shots");

// Records page errors, console errors and CSP violations; check() fails the test if any occurred.
export function guard(page) {
  const problems = [];
  page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
  // Failed loads are reported by URL below (the browser's own /favicon.ico probe is not the app's).
  page.on("console", (m) => { if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) problems.push("console: " + m.text()); });
  page.on("response", (r) => { if (r.status() >= 400 && !/\/favicon\.ico$/.test(r.url())) problems.push("http " + r.status() + ": " + r.url()); });
  page.on("requestfailed", (r) => { if (!/\/favicon\.ico$/.test(r.url())) problems.push("requestfailed: " + r.url() + " " + (r.failure() || {}).errorText); });
  page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI));
  });
  return {
    problems,
    async check() {
      const csp = await page.evaluate(() => window.__csp || []).catch(() => []);
      expect([...problems, ...csp.map((c) => "csp: " + c)]).toEqual([]);
    },
  };
}

// „Real GPT“ не се предлага (lib/consts.js REAL_GPT). Тестовете на двигателя му (rg=…) го включват сами с rgui=1.
export async function open(page, query = "") {
  if (/(^|&)rg=/.test(query) && !/(^|&)rgui=/.test(query)) query += "&rgui=1";
  await page.goto("/" + (query ? "?" + query : ""));
  await expect(page.locator("#lg-id, .home, .thread").first()).toBeVisible();
}

export async function login(page, query = "lat=600") {
  await open(page, query);
  await page.fill("#lg-id", "sluzhitel@example.test");
  await page.fill("#lg-pw", "test");
  await page.click(".login-btn");
  await expect(page.locator(".home h1")).toContainText(/С какво да помогна|Здравей отново|Върху какво ще работим/);
}

// The phone layout (≤ 640 px; the class follows the viewport after a resize).
export const isPhone = (page) => { const vp = page.viewportSize(); return !!vp && vp.width <= 640; };

// 0.1.13.5: the model menu („pop-lvl“: Мислене/Сила, Избери модел). Desktop: the level button in the composer.
// Phone: the same button sits next to „+“ only while there is text; otherwise „Още“ → „Модел · …“.
export async function openModelMenu(page) {
  const btn = page.getByTestId("model-btn");
  if (isPhone(page) && (!(await btn.count()) || (await btn.getAttribute("aria-hidden")) === "true" || !(await btn.isVisible()))) {
    await page.getByTestId("tab-more").click();
    await page.getByTestId("more-model").click();
  } else await btn.click();
  await expect(page.locator(".pop.pop-lvl")).toBeVisible();
}

// Opens every closed group of the model menu (Агенти n8n; with rgui=1 also a connected Real GPT / Real Claude).
export async function expandModelGroups(page) {
  const closed = page.locator('.pop [data-acc] > .acc-h[aria-expanded="false"]');
  while (await closed.count()) await closed.first().click();
}

// Picks a model from the model menu (Real GPT models need ?rg=1) and waits until the composer shows it.
export async function pickModel(page, name, label = name) {
  await openModelMenu(page);
  const item = page.locator(".pop").getByRole("menuitem", { name: name instanceof RegExp ? name : new RegExp(name) });
  // models sit in groups that open in place (Агенти n8n ›; with rgui=1 Real GPT ›, Real Claude ›)
  if (!(await item.count())) await expandModelGroups(page);
  await item.click();
  await expect(page.locator(".pop.pop-lvl")).toHaveCount(0);
  // On a page without the composer (Проекти, a folder…) there is no level button to check.
  if (label && (await page.getByTestId("model-btn").count())) await expect(page.getByTestId("model-btn")).toContainText(label);
}
export const pickRgModel = (page, name = "Тест GPT А") => pickModel(page, name, "Real GPT · " + name);

// Чат | Работа. Desktop: the centred toggle in the top bar. Phone: „Още“ → the mode tile (it also opens a new chat).
export async function setMode(page, mode) {
  const name = mode === "work" ? "Работа" : "Чат";
  if (isPhone(page)) {
    await page.getByTestId("tab-more").click();
    const tile = page.getByTestId("more-mode");
    if ((await tile.innerText()).trim() === name) await tile.click();
    else await page.getByTestId("more-sheet").getByRole("button", { name: "Затвори" }).click();
  } else await page.getByTestId("mode-toggle").getByRole("tab", { name }).click();
}

// Settings open from the account menu (avatar at the bottom of the sidebar / phone drawer), like in ChatGPT.
// `row` = the data-pane key of a settings row (e.g. "model"); without it the list (desktop: with „Общи“) is shown.
export async function openSettings(page, row) {
  const vp = page.viewportSize();
  if (vp && vp.width <= 640) { // phone layout (the class follows the viewport after a resize)
    await expect(page.locator(".shell.phone")).toHaveCount(1);
    await page.locator(".top.ph").getByRole("button", { name: "Меню" }).click();
  }
  await page.getByTestId("me-btn").click();
  await page.locator(".pop").getByRole("menuitem", { name: "Настройки" }).click();
  await expect(page.locator(".modal .set-list")).toBeVisible();
  if (row) {
    await page.locator(`.modal .set-row[data-row="${row}"]`).click();
    await expect(page.locator(`.pane[data-pane="${row}"]`)).toBeVisible();
  }
}

// The one-time Real GPT question about Ted's tools (a mock without it never asks). Answers it when it appears.
export async function answerConsent(page, choice = "Само текст") {
  const btn = page.locator(".modal").getByRole("button", { name: choice, exact: true });
  await page.locator('.msg.a[data-engine="realgpt"]').last().or(btn).first().waitFor({ timeout: 5000 }).catch(() => {});
  if (await btn.isVisible()) await btn.click();
}

export async function send(page, text) {
  await page.fill("#composer", text);
  await page.keyboard.press("Enter");
}

// 0.1.5: the activity of an answer is ONE collapsed line like in ChatGPT; a click shows every step with its status.
export async function openActivity(scope) {
  const line = scope.getByTestId("activity-line").first();
  await expect(line).toBeVisible();
  await expect(line).toBeEnabled();
  if ((await line.getAttribute("aria-expanded")) !== "true") await line.click();
  await expect(scope.getByTestId("activity-body").first()).toBeVisible();
}

// The newest assistant message (server engine) once it has arrived.
export const lastAnswer = (page) => page.locator('.msg.a[data-engine="server"]').last();

export const mockCalls = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__tedMock.calls)));

export async function shot(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(450); // let entry animations settle
  await page.screenshot({ path: path.join(SHOTS, name) });
}

// No horizontal overflow anywhere in the visible layout.
export async function noHorizontalScroll(page) {
  const r = await page.evaluate(() => {
    const vw = window.innerWidth;
    const over = [];
    // Anything the user could scroll sideways (overflow hidden/clip cannot be scrolled by the user).
    for (const el of [document.documentElement, document.body, ...document.querySelectorAll(".shell *")]) {
      const ox = getComputedStyle(el).overflowX;
      const scrollable = el === document.documentElement || el === document.body || ox === "auto" || ox === "scroll";
      if (!scrollable || el.closest(".rail, .sugcards, .home-chips, .cfiles, .mdt, .cb, .tabs, .side:not(.open)")) continue;
      if (el.scrollWidth > el.clientWidth + 1) over.push("scroll " + (String(el.className) || el.tagName) + " " + el.scrollWidth + ">" + el.clientWidth);
    }
    for (const el of document.querySelectorAll(".shell *")) {
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      if (el.closest(".side:not(.open)") || el.closest(".rail") || el.closest(".sugcards") || el.closest(".home-chips") || el.closest(".cfiles") || el.closest(".mdt") || el.closest(".pop") || el.closest(".tabs")) continue;
      if (b.right > vw + 1) over.push((el.className && String(el.className)) || el.tagName);
    }
    return { vw, docW: document.documentElement.scrollWidth, over: over.slice(0, 10) };
  });
  expect(r.over).toEqual([]);
  expect(r.docW).toBeLessThanOrEqual(r.vw);
}
