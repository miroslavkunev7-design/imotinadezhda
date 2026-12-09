// @ts-check
// 0.2.0: „Светла“ тема на Windows / уеб (Настройки › Външен вид): Тъмна · бордо (по подразбиране), Светла, Като системата.
import { test, expect } from "@playwright/test";
import { guard, login, openSettings } from "./helpers.js";

const isLight = (page) => page.evaluate(() => document.documentElement.classList.contains("theme-light"));

test("theme: dark burgundy by default; Светла and Като системата switch the whole program", async ({ page }) => {
  const g = guard(page);
  await page.emulateMedia({ colorScheme: "light" });
  await login(page, "lat=200");
  expect(await isLight(page)).toBe(false);
  await openSettings(page);
  await page.locator('.modal .set-row[data-row="theme"]').click();
  await expect(page.getByTestId("theme-ted")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("theme-light").click();
  await expect(page.getByTestId("theme-light")).toHaveAttribute("aria-pressed", "true");
  expect(await isLight(page)).toBe(true);
  // the light look really applies: the sidebar is a light surface, not the burgundy glass
  const bg = await page.locator("aside.side").evaluate((el) => getComputedStyle(el).backgroundImage + " " + getComputedStyle(el).backgroundColor);
  expect(bg).toMatch(/255, 253, 248|254, 248, 238|251, 241, 222|fffdf8/i);
  await page.getByTestId("theme-system").click();
  expect(await isLight(page)).toBe(true); // the system says light
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => isLight(page)).toBe(false); // follows the system without a restart
  await page.getByTestId("theme-ted").click();
  await page.emulateMedia({ colorScheme: "light" });
  expect(await isLight(page)).toBe(false); // dark stays dark whatever the system says
  await g.check();
});
