// Renderer fixes of the 0.1.11 agent debugging round (mock build only, fictional data, no network).
// window.__tedMock.bridge lets a test replace ONE bridge method with the exact shape MAIN returns;
// window.__tedMock.agentEvent(ev) pushes an AgentEvent as MAIN would.
import { test, expect } from "@playwright/test";
import { guard, lastAnswer, login, mockCalls, openActivity, openSettings, send } from "./helpers.js";

const rgAnswer = (page) => page.locator('.msg.a[data-engine="realgpt"]').last();
const idle = (page) => expect(page.locator(".snd")).not.toHaveAttribute("aria-label", "Спри", { timeout: 15000 });
async function pickRgModel(page, name = "Тест GPT А") {
  await page.getByTestId("model-btn").click();
  await page.locator(".pop").getByRole("menuitem", { name: new RegExp(name) }).click();
  await expect(page.getByTestId("model-btn")).toContainText("Real GPT · " + name);
}
const order = (page) => page.evaluate(() => [...document.querySelectorAll(".thread .msg")].map((m) => (m.classList.contains("u") ? "U:" : "A:") + (m.querySelector(".bub, .ans") || m).innerText.replace(/\s+/g, " ").trim().slice(0, 40)));

test("„Нов проект“ after a timeout: the outcome is unknown – said so, and the list is reloaded (no duplicate by a second click)", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=50");
  await page.evaluate(() => {
    const b = window.__tedMock.bridge; const orig = b.cases.create;
    // The server created the case, the answer never arrived: what ted:cases.create returns then.
    b.cases.create = async (a) => { await orig(a); return { ok: false, error: "Сървърът не отговори навреме.", maybeExecuted: true }; };
  });
  await page.getByTestId("side-projects").click();
  await page.locator(".page-h").getByRole("button", { name: "Нов проект" }).click();
  await page.fill("#nc-t", "Двойник тест");
  await page.locator(".modal").getByRole("button", { name: "Създай проект" }).click();
  await expect(page.locator(".toast")).toHaveText("Не е ясно дали казусът е създаден: Сървърът не отговори навреме. Вижте в „Проекти“, преди да опитате отново.");
  await expect(page.getByTestId("project-item").filter({ hasText: "Двойник тест" })).toHaveCount(1);
  await g.check();
});

test("Памет → „Запомни“ after a timeout: „Не е ясно дали е запомнено“, not a plain failure", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=50");
  await page.evaluate(() => {
    window.__tedMock.bridge.memory.remember = async () => ({ ok: false, error: "Сървърът не отговори навреме.", maybeExecuted: true });
  });
  await openSettings(page, "memory");
  const pane = page.locator('.pane[data-pane="memory"]');
  await pane.locator("#mem-new").fill("Клиентът Тест предпочита огледи сутрин");
  await pane.getByRole("button", { name: "Запомни", exact: true }).click();
  await expect(page.locator(".toast")).toHaveText("Не е ясно дали е запомнено: Сървърът не отговори навреме. Потърсете го в „Памет“, преди да опитате отново.");
  await g.check();
});

test("„Проверка на връзката“ asks the server now ({fresh:true}); offline it says so and the pill stays „Няма връзка“", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=50");
  await expect(page.getByTestId("conn")).toContainText("Свързан");
  await page.evaluate(() => {
    const b = window.__tedMock.bridge; const first = b.api.models;
    window.__modelsArgs = [];
    let cached = null;
    // MAIN while offline after one good load: the 10-minute cache answers a plain call; a fresh call fails.
    b.api.models = async (opts) => {
      window.__modelsArgs.push(opts === undefined ? "undefined" : JSON.stringify(opts));
      if (!cached) cached = await first();
      if (opts && opts.fresh === true) return { ok: false, error: "Няма връзка със сървъра.", code: "network" };
      return JSON.parse(JSON.stringify(cached));
    };
    b.crm.read = async () => ({ ok: false, error: "Няма връзка със сървъра.", code: "network", maybeExecuted: false });
  });
  await page.getByTestId("side-plugins").click();
  await page.locator('.conn[data-plugin="cal"]').getByRole("button", { name: "Провери" }).click();
  await expect(page.getByTestId("conn")).toHaveText("Няма връзка");
  await page.locator('.conn[data-plugin="crm"]').getByRole("button", { name: "Проверка" }).click();
  await expect(page.locator(".toast")).toContainText("Няма връзка със сървъра");
  await expect(page.getByTestId("conn")).toHaveText("Няма връзка");
  await openSettings(page, "about");
  await page.locator('.pane[data-pane="about"]').getByRole("button", { name: "Провери" }).click();
  await expect(page.locator('.pane[data-pane="about"]')).toContainText("Няма връзка със сървъра.");
  await expect(page.getByTestId("conn")).toHaveText("Няма връзка");
  const args = await page.evaluate(() => window.__modelsArgs);
  expect(args.filter((a) => a === '{"fresh":true}')).toHaveLength(2);
  await g.check();
});

test("history: a stopped instruction is sent again only MARKED, never as a fresh command", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=1500");
  await send(page, "Създай събитие: оглед на ТЕСТ-101 утре в 10:00");
  await expect(page.getByTestId("waiting")).toBeVisible();
  await page.locator(".stop-b").first().click();
  await expect(page.getByTestId("stop-note")).toBeVisible();
  await page.evaluate(() => {
    const b = window.__tedMock.bridge; const orig = b.api.chat;
    window.__sent = [];
    b.api.chat = async (a) => { window.__sent.push(a.messages.map((m) => [m.role, m.text])); return orig(a); };
  });
  await send(page, "Какво имам в календара утре?");
  await idle(page);
  const sent = await page.evaluate(() => window.__sent[0]);
  expect(sent).toEqual([
    ["user", "[Въпрос без отговор (спрян или грешка) – може вече да е изпълнен, не го изпълнявай отново]: Създай събитие: оглед на ТЕСТ-101 утре в 10:00"],
    ["user", "Какво имам в календара утре?"],
  ]);
  await g.check();
});

test("„Опитай отново“ on an earlier answer: the new answer stays under its own question", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=1500");
  await send(page, "Първи въпрос");
  await expect(page.getByTestId("waiting")).toBeVisible();
  await page.locator(".stop-b").first().click();
  await expect(page.getByTestId("stop-note")).toBeVisible();
  await send(page, "Втори въпрос");
  await idle(page);
  await page.getByTestId("stop-note").locator(".lnk").click();
  await page.getByTestId("confirm-ok").click();
  await idle(page);
  const o = await order(page);
  expect(o.map((x) => x.slice(0, 2))).toEqual(["U:", "A:", "U:", "A:"]);
  expect(o[0]).toContain("Първи въпрос");
  expect(o[2]).toContain("Втори въпрос");
  await g.check();
});

test("„Потвърди“ of a retry dialog while another question already runs: nothing second is started", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=2500");
  await send(page, "Въпрос А");
  await expect(page.getByTestId("waiting")).toBeVisible();
  await page.locator(".stop-b").first().click();
  await page.getByTestId("stop-note").locator(".lnk").click();
  await expect(page.getByTestId("confirm-ok")).toBeVisible();
  await page.keyboard.press("Control+Shift+Space");
  await page.fill("#quick-in", "Въпрос Б от бързия прозорец");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await mockCalls(page)).chat.length).toBe(2);
  await page.getByTestId("confirm-ok").click();
  await expect(page.locator(".toast")).toHaveText("Тед още отговаря – изчакайте или натиснете „Спри“.");
  await page.waitForTimeout(400);
  expect((await mockCalls(page)).chat.map((c) => c.last)).toEqual(["Въпрос А", "Въпрос Б от бързия прозорец"]);
  await idle(page);
  await g.check();
});

test("the quick window while Ted answers: the question and the window stay", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=2500");
  await send(page, "Първи въпрос");
  await expect(page.getByTestId("waiting")).toBeVisible();
  await page.keyboard.press("Control+Shift+Space");
  await page.fill("#quick-in", "Важен въпрос от бързия прозорец");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toHaveText("Тед още отговаря – изчакайте или натиснете „Спри“.");
  await expect(page.locator("#quick-in")).toHaveValue("Важен въпрос от бързия прозорец");
  await page.keyboard.press("Escape");
  await idle(page);
  expect((await mockCalls(page)).chat).toHaveLength(1);
  await g.check();
});

test("a scheduled „prompt“ task due while Ted answers waits and starts right after the answer", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=1500&sched=1");
  await page.waitForTimeout(900); // the mock's own "missed at start" push
  await send(page, "Въпрос, който отнема време");
  await expect(page.getByTestId("waiting")).toBeVisible();
  await page.evaluate(() => window.__tedMock.fireDue("task-test-2", false));
  await expect(page.locator(".toast")).toHaveText("Планирано „Тестова седмична справка“ започва, щом Тед завърши текущия отговор.");
  await expect.poll(async () => (await mockCalls(page)).chat.map((c) => c.last), { timeout: 15000 }).toEqual(["Въпрос, който отнема време", "Направи тестова справка за седмицата"]);
  await expect(page.locator(".side .row", { hasText: "Планирано: Тестова седмична справка" })).toHaveCount(1);
  await idle(page);
  await g.check();
});

test("an inline edit left open on an older question closes when a new question is sent", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=200");
  await send(page, "Въпрос 1 справка");
  await idle(page);
  await page.locator(".msg.u .uacts button[aria-label='Редактирай']").click();
  await page.fill("#edit-q", "Въпрос 1 – поправен");
  await page.fill("#composer", "Въпрос 2 (важен) справка");
  await page.locator("#composer").press("Enter");
  await idle(page);
  await expect(page.getByTestId("edit-box")).toHaveCount(0);
  expect((await order(page)).map((x) => x.slice(0, 2))).toEqual(["U:", "A:", "U:", "A:"]);
  await g.check();
});

test("„+ → Проекти › <проект>“ inside a chat keeps the typed text and the attachment", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=200");
  await send(page, "Първи въпрос");
  await idle(page);
  await page.fill("#composer", "Събери офертите за клиента в този проект");
  await page.setInputFiles('[data-testid="files-in"]', { name: "oferta.txt", mimeType: "text/plain", buffer: Buffer.from("тест") });
  await expect(page.locator(".cfile")).toHaveCount(1);
  await page.locator(".c-plus").click();
  await page.locator(".pop").getByRole("menuitem", { name: /Проекти/ }).click();
  await page.locator(".pop").getByRole("menuitem", { name: /Тестов казус · продажба/ }).click();
  await expect(page.locator(".toast")).toHaveText("Нов чат в избрания казус.");
  await expect(page.locator("#composer")).toHaveValue("Събери офертите за клиента в този проект");
  await expect(page.locator(".cfile")).toHaveCount(1);
  await g.check();
});

test("the server's start_video: the card says nothing has started; „Направи видеото тук“ prepares that listing", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=50");
  await page.evaluate(() => {
    window.__tedMock.bridge.api.chat = async () => ({
      ok: true, text: "Подадох задачата за видео – готовото видео се появява в чата.", transcript: null,
      actions: [{ raw: "video.create", kind: "tool", tool: "video.create", label: "Видео", ok: true, mutating: false }],
      mode: null, model: null, modelName: null, fallback: null, email: null, listings: null,
      video: { mode: "walk", property: { id: "p-test-101", code: "ТЕСТ-101", title: "Тестов апартамент" } }, uiPanel: null, durationMs: 5,
    });
  });
  await send(page, "Направи видео на обява ТЕСТ-101");
  const card = lastAnswer(page).getByTestId("panel-card");
  await expect(card).toContainText("Видеото още не е започнало – тази програма не го пуска сама. „Направи видеото тук“ подготвя видеото на имот ТЕСТ-101; то започва едва след „Започни (платено)“.");
  await card.getByTestId("panel-here").click();
  await expect(page.locator("#vw-q")).toHaveValue("ТЕСТ-101");
  await expect.poll(async () => (await mockCalls(page)).videoPrepare).toEqual([expect.objectContaining({ code: "ТЕСТ-101" })]);
  expect((await mockCalls(page)).videoStart).toHaveLength(0); // the paid start still waits for the card
  await g.check();
});

test("a reply that prepared AND sent its own e-mail: that new card is the sent one, not an older card", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=200");
  await send(page, "Подготви имейл до клиента");
  await expect(page.getByTestId("email-card")).toHaveCount(1);
  await idle(page);
  await page.evaluate(() => {
    const b = window.__tedMock.bridge; const orig = b.api.chat;
    b.api.chat = async (a) => {
      const r = await orig({ ...a, messages: [{ role: "user", text: "имейл" }] });
      return { ...r, text: "Изпратих новия имейл.", actions: [...(r.actions || []), { raw: "email.send", kind: "tool", tool: "email.send", label: "Изпращане на имейл", ok: true, mutating: true }] };
    };
  });
  await send(page, "Напиши нов имейл и го изпрати");
  await expect(page.getByTestId("email-card")).toHaveCount(2);
  const [older, newer] = [page.getByTestId("email-card").first(), page.getByTestId("email-card").last()];
  await expect(newer).toContainText("Изпратено.");
  await expect(newer.getByRole("button", { name: /Да, изпрати/ })).toHaveCount(0);
  await expect(older).not.toContainText("Изпратено.");
  await g.check();
});

test("Real GPT: „Продължи“ goes to the engine that was cut off, even after switching the model", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&rg=1&consent=all&agentFail=limit&rgStep=12&agentStep=60");
  await pickRgModel(page);
  await send(page, "Рови всички сайтове за обяви");
  const a = rgAnswer(page);
  await expect(a.getByTestId("limit-note")).toContainText("8 кръга / 40 извиквания");
  await idle(page);
  await page.getByTestId("model-btn").click();
  await page.locator(".pop").getByRole("menuitem", { name: /По подразбиране/ }).click();
  await a.locator(".macts").getByRole("button", { name: "Продължи" }).click();
  await expect.poll(async () => (await mockCalls(page)).rgSend.length).toBe(2);
  const c = await mockCalls(page);
  expect(c.rgSend[1]).toMatchObject({ last: "Продължи" });
  expect(c.chat).toHaveLength(0);
  await idle(page);
  await g.check();
});

test("Real GPT error „auth“ (it says „Опитайте отново“) has its „Опитай отново“ button", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&rg=1&consent=text&rgStep=12");
  await pickRgModel(page);
  await page.evaluate(() => {
    window.__tedMock.bridge.realgpt.send = async () => ({ ok: false, code: "auth", error: "ChatGPT не прие входа за тази заявка. Опитайте отново; ако се повтаря, прекъснете връзката и влезте пак." });
  });
  await send(page, "Здравей");
  const banner = rgAnswer(page).getByTestId("error-banner");
  await expect(banner).toContainText("ChatGPT не прие входа");
  await expect(banner.getByRole("button", { name: "Опитай отново" })).toBeVisible();
  await g.check();
});

test("„Спри“ while Real GPT still stores the attachments: nothing is sent to ChatGPT", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&rg=1&consent=all&agent=1&rgStep=12&addDelay=1500");
  await pickRgModel(page);
  await page.setInputFiles('[data-testid="files-in"]', { name: "договор.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 тест") });
  await expect(page.locator(".cfile")).toHaveCount(1);
  await send(page, "Какво пише в договора?");
  await expect(page.locator(".snd")).toHaveAttribute("aria-label", "Спри");
  await page.waitForTimeout(300);
  await page.locator(".snd").click();
  await expect(rgAnswer(page).getByTestId("stop-note")).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(400);
  expect((await mockCalls(page)).rgSend).toHaveLength(0);
  await g.check();
});

test("„Само текст“ on a tools refusal with a PDF: the PDF is left out (named), the text answer arrives", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&rg=1&consent=all&agentFail=tools_unsupported&rgStep=12");
  await pickRgModel(page);
  await page.setInputFiles('[data-testid="files-in"]', { name: "договор.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 тест") });
  await expect(page.locator(".cfile")).toHaveCount(1);
  await send(page, "Какво пише в договора?");
  await rgAnswer(page).getByTestId("tools-unsupported").getByRole("button", { name: "Само текст" }).click();
  await expect(page.locator(".toast")).toHaveText("Без инструментите на Тед не се изпраща: „договор.pdf“.");
  await expect(rgAnswer(page).locator(".foot-tags")).toContainText("без инструменти");
  const c = await mockCalls(page);
  expect(c.rgSend.map((x) => ({ textOnly: !!x.textOnly, files: x.files.length }))).toEqual([{ textOnly: false, files: 1 }, { textOnly: true, files: 0 }]);
  await g.check();
});

test("a temporary chat dropped by „Нов чат“ while its answer runs: the run is stopped, the composer is free", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=200&rg=1&consent=all&agent=1&rgStep=20&agentStep=120");
  await pickRgModel(page);
  await page.getByRole("button", { name: /Временен/ }).first().click();
  await send(page, "Временен въпрос: намери имоти");
  await expect(page.getByTestId("approval-card")).toBeVisible({ timeout: 20000 });
  await page.getByTestId("side-new").click();
  await idle(page);
  await send(page, "Нов въпрос");
  await expect.poll(async () => (await mockCalls(page)).rgSend.length).toBe(2);
  await g.check();
});

test("an approval that expired (MAIN's „decided“) loses its buttons; the step says why, not „отказано“", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=200&rg=1&consent=all&agent=1&rgStep=20&agentStep=120");
  await pickRgModel(page);
  await page.evaluate(() => { window.__aps = []; window.__tedMock.bridge.realgpt.onEvent((ev) => { if (ev.type === "approval") window.__aps.push(ev); }); });
  await send(page, "Намери имоти и запиши оглед");
  const a = rgAnswer(page);
  await expect(a.getByTestId("approval-card")).toBeVisible({ timeout: 20000 });
  // MAIN: the card was left 10 minutes → {type:"decided", reason:"timeout"} and the step „няма отговор 10 минути“.
  await page.evaluate(() => {
    const ev = window.__aps[window.__aps.length - 1];
    window.__tedMock.agentEvent({ type: "decided", requestId: ev.requestId, approvalId: ev.approval.id, reason: "timeout" });
    window.__tedMock.agentEvent({ type: "step", requestId: ev.requestId, step: { id: "s-expired", kind: "crm", label: "CRM: календар.ново събитие (2)", status: "denied", detail: "няма отговор 10 минути", mutating: true } });
  });
  await expect(a.getByTestId("approval-card")).toHaveCount(0);
  await openActivity(a);
  const row = a.locator('li[data-status="denied"]').last();
  await expect(row).toContainText("няма отговор 10 минути");
  await expect(row).not.toContainText("отказано");
  await page.locator(".snd").click();
  await idle(page);
  await g.check();
});

test("a Real GPT answer cut by the end of the session keeps its steps and says the session ended", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=200&rg=1&consent=all&agent=1&rgStep=600&agentStep=150");
  await pickRgModel(page);
  await send(page, "Намери имоти и запиши оглед");
  await expect(page.getByTestId("approval-card")).toBeVisible({ timeout: 20000 });
  await page.getByTestId("approval-card").getByRole("button", { name: "Разреши", exact: true }).click();
  await page.waitForTimeout(900); // the chats are saved every 500 ms
  await page.evaluate(() => window.__tedMock.expire());
  await page.fill("#lg-id", "sluzhitel@example.test");
  await page.fill("#lg-pw", "test");
  await page.click(".login-btn");
  await page.locator(".side .row", { hasText: "Намери имоти" }).getByRole("button").first().click();
  const a = rgAnswer(page);
  await expect(a.getByTestId("error-banner")).toContainText("Сесията приключи, докато Тед работеше – отговорът не е получен. Възможно е действия да са изпълнени.");
  await expect(a.getByTestId("activity-line")).toBeVisible();
  await expect(a.getByTestId("activity-text")).toContainText("изпълни 2 действия в CRM");
  await g.check();
});

test("the work-time cap of MAIN: the note says minutes (from the `limit` event), not „1 кръга / 1 извиквания“", async ({ page }) => {
  const g = guard(page);
  await login(page, "lat=150&rg=1&consent=all&rgStep=12");
  await pickRgModel(page);
  await page.evaluate(() => {
    window.__tedMock.bridge.realgpt.send = async (a) => {
      window.__tedMock.agentEvent({ type: "limit", requestId: a.requestId, rounds: 1, calls: 1, minutes: 6 });
      await new Promise((r) => setTimeout(r, 50));
      return { ok: true, text: "Спрях тук.", model: "test", steps: [], files: [], limited: { rounds: 1, calls: 1 } }; // as MAIN's IPC passes it
    };
  });
  await send(page, "Рови дълго");
  await expect(rgAnswer(page).getByTestId("limit-note")).toHaveText("Търсенето спря на лимита за време (6 минути работа). Натиснете „Продължи“ или напишете „продължи“, за да продължа.");
  await g.check();
});
