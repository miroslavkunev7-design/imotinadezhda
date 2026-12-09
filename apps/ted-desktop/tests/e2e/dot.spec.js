// 0.1.13.4 – долната лента на телефона, Дот (като Dots на ChatGPT: име, външен вид, разговор, профил) и
// „Компютърът на Дот“ (облачният браузър през ted.cloud.call на mock моста).
import { test, expect } from "@playwright/test";
import path from "node:path";
import { PHONE, DESKTOP, SHOTS, guard, login, send } from "./helpers.js";

const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, "dot-" + name + ".png") });

test.describe("Дот на телефона", () => {
  test.use({ viewport: PHONE });

  test("лента → създаване → разговор → облачна задача → вход → профил → компютър", async ({ page }) => {
    const g = guard(page);
    await login(page);
    const bar = page.getByTestId("tabbar");
    await expect(bar).toBeVisible();
    await expect(page.getByTestId("tab-home")).toHaveAttribute("aria-current", "page");
    await shot(page, "1-tabbar");

    // „Още“: плочки и закачане
    await page.getByTestId("tab-more").click();
    await expect(page.getByTestId("more-sheet")).toBeVisible();
    await page.getByRole("button", { name: "Закачи Библиотека в лентата" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tab-library")).toBeVisible();

    // Дот още няма → настройка в 3 стъпки (0.2.1: Дот е в „Още“ – долната лента е Начало · Работа · Още като артефакта)
    await page.getByTestId("tab-more").click();
    await page.getByTestId("more-dot").click();
    await expect(page.getByTestId("dot-setup")).toBeVisible();
    await shot(page, "2-setup");
    await page.getByTestId("dsu-start").click();
    await page.getByTestId("dsu-name").fill("Надя");
    await page.getByTestId("ds-cat-hat").click();
    await page.getByTestId("ds-hat-hard").click();
    await page.getByTestId("ds-cat-color").click();
    await expect(page.locator(".ds-grid.colors .ds-opt")).toHaveCount(20);
    await shot(page, "3-look");
    await page.getByTestId("dsu-next").click();
    await page.getByTestId("dsu-create").click();

    // разговорът на Дот
    await expect(page.getByTestId("dotbar")).toBeVisible();
    await expect(page.getByTestId("dotbar")).toContainText("Надя");
    await expect(page.getByTestId("tab-more")).toHaveClass(/\bon\b/);
    await page.getByTestId("tab-more").click();
    await expect(page.getByTestId("more-dot")).toContainText("Надя");
    await page.keyboard.press("Escape");

    // задача за сайт → облачният браузър (2 стъпки и „готово“ в mock)
    await send(page, "Отвори imot.bg и намери тристаен в Шумен до 90000 евро");
    const card = page.getByTestId("cloud-card").last();
    await expect(card).toBeVisible();
    await expect(page.locator(".msg.a").last()).toContainText("Намерих 3 обяви", { timeout: 15000 });
    await expect(card).toContainText("стъпки в облачния браузър");
    await shot(page, "4-cloud-done");

    // сайт с вход → частна форма
    await send(page, "Направи вход в профила ми в imot.bg и провери обявите");
    await expect(page.getByTestId("cloud-login").last()).toBeVisible({ timeout: 15000 });
    await shot(page, "5-login");
    await page.getByRole("button", { name: "Не сега" }).last().click();

    // изпращане → одобрение
    await send(page, "Изпрати запитване до собственика на първата обява на imot.bg");
    await expect(page.getByTestId("cloud-approve").last()).toBeVisible({ timeout: 15000 });
    await page.getByTestId("cloud-approve").last().click();
    await expect(page.locator(".msg.a").last()).toContainText("Намерих 3 обяви", { timeout: 15000 });

    // компютърът на Дот
    await page.getByTestId("dotbar-computer").click();
    await expect(page.getByTestId("cloud-computer")).toBeVisible();
    await page.getByTestId("cloud-takeover-pc").click();
    await expect(page.getByTestId("cloud-return-pc")).toBeVisible();
    await shot(page, "6-computer");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("cloud-computer")).toHaveCount(0);

    // профилът: Активност · Персонализирай · Външен вид
    await page.getByTestId("dotbar-profile").click();
    await expect(page.getByTestId("dot-page")).toBeVisible();
    await expect(page.locator(".dot-row").first()).toBeVisible();
    await shot(page, "7-profile");
    await page.getByTestId("dot-tab-custom").click();
    await page.getByTestId("dot-rule-text").fill("Отговори на запитване от клиент");
    await page.getByRole("button", { name: "Добави правило" }).click();
    await expect(page.locator(".dot-custom")).toContainText("Отговори на запитване от клиент");
    await shot(page, "8-custom");
    await page.getByTestId("dot-tab-look").click();
    await expect(page.getByTestId("dot-style")).toBeVisible();
    await page.getByTestId("dot-random").click();
    await page.getByTestId("dot-message").click();
    await expect(page.getByTestId("dotbar")).toBeVisible();
    await g.check();
  });
});

test.describe("Дот на компютъра", () => {
  test.use({ viewport: DESKTOP });
  test("„Дот“ в страничната лента, без долна лента", async ({ page }) => {
    const g = guard(page);
    await login(page);
    await expect(page.getByTestId("tabbar")).toHaveCount(0);
    await page.getByTestId("side-dot").click();
    await expect(page.getByTestId("dot-setup")).toBeVisible();
    await g.check();
  });
});
