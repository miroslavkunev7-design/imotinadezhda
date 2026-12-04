// Voice fixes of the 0.1.11 agent debugging round: Chromium's fake microphone, mock build only, no network.
import { test, expect } from "@playwright/test";
import { guard, login, mockCalls, open, send } from "./helpers.js";

test.use({
  permissions: ["microphone"],
  launchOptions: {
    executablePath: process.env.PW_CHROMIUM || undefined,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  },
});

async function speakInVoiceMode(page, said) {
  await page.evaluate((t) => { window.__tedMock.bridge.voice.transcribe = async () => ({ ok: true, text: t }); }, said);
  await page.getByRole("button", { name: "Гласов режим" }).click();
  const okVoice = page.locator(".modal").getByRole("button", { name: "Да, ползвай гласа" });
  if (await okVoice.isVisible().catch(() => false)) await okVoice.click();
  const voice = page.getByRole("dialog", { name: "Гласов режим" });
  await voice.getByRole("button", { name: "Микрофон" }).click();
  await expect(voice.locator(".vl")).toContainText("Слушам");
  await page.waitForTimeout(900);
  await voice.getByRole("button", { name: "Микрофон" }).click();
  return voice;
}
async function pickRgModel(page, name = "Тест GPT А") {
  await page.getByTestId("model-btn").click();
  await page.locator(".pop").getByRole("menuitem", { name: new RegExp(name) }).click();
  await expect(page.getByTestId("model-btn")).toContainText("Real GPT · " + name);
}

test("voice mode: a failed answer (HTTP 502, may have run) is shown in the overlay, which covers the thread", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=200");
  const voice = await speakInVoiceMode(page, "Запиши оглед, сървърна грешка");
  await expect(voice.locator(".vq")).toContainText("сървърна грешка");
  const alert = voice.getByRole("alert");
  await expect(alert).toContainText("Сървърът върна грешка (HTTP 502).", { timeout: 15000 });
  await expect(alert).toContainText("Възможно е действието вече да е изпълнено на сървъра. Проверете в CRM, преди да опитате отново.");
  await g.check();
});

test("voice mode with Real GPT and no tools choice yet: the overlay closes so the choice is not covered", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=200&rg=1&rgStep=12");
  await pickRgModel(page);
  await speakInVoiceMode(page, "Тестов гласов въпрос");
  await expect(page.getByTestId("consent-modal")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Гласов режим" })).toHaveCount(0);
  await expect(page.locator(".toast")).toHaveText("Изберете дали Real GPT да ползва инструментите на Тед.");
  await g.check();
});

test("voice mode: an approval card closes the overlay, so the card can be answered", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=200&rg=1&consent=all&agent=1&rgStep=20&agentStep=80");
  await pickRgModel(page);
  await speakInVoiceMode(page, "Намери имоти и запиши оглед");
  await expect(page.getByTestId("approval-card")).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole("dialog", { name: "Гласов режим" })).toHaveCount(0);
  await expect(page.locator(".toast")).toHaveText("Гласовият режим е затворен – Тед чака вашето решение в чата.");
  await page.getByTestId("approval-card").getByRole("button", { name: "Откажи" }).click();
  await g.check();
});

test("dictation with „Изпращай гласовия въпрос веднага“ while Ted answers: the text waits in the composer", async ({ page }) => {
  const g = guard(page);
  await open(page, "lat=3000");
  await page.evaluate(() => window.__tedMock.bridge.store.setSettings({ dictSend: true }));
  await page.fill("#lg-id", "sluzhitel@example.test");
  await page.fill("#lg-pw", "test");
  await page.click(".login-btn");
  await send(page, "Първи въпрос");
  await expect(page.getByTestId("waiting")).toBeVisible();
  await page.getByRole("button", { name: "Диктовка" }).click();
  await expect(page.locator(".recbar")).toContainText("Записвам");
  await page.waitForTimeout(900);
  await page.getByRole("button", { name: "Спри диктовката" }).click();
  await expect(page.locator("#composer")).toHaveValue("Тестова диктовка");
  expect((await mockCalls(page)).chat).toHaveLength(1);
  await g.check();
});
