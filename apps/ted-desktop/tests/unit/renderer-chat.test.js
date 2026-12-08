// Pure conversation logic of the renderer (src/lib/chat.js): the typed-confirmation guard, the e-mail
// draft lifecycle and the "interrupted" answers. No DOM, no network.
import { describe, it, expect } from "vitest";
import {
  AFFIRM_BLOCK_TEXT, affirmGuard, answerChanged, cleanChats, unfinished, emailBlock, lastAssistant,
  rgHistory, safeFileName, serverHistory, UNANSWERED_NOTE,
} from "../../src/lib/chat.js";
import { AFFIRM, AFFIRM_START, DEF_SETTINGS, EFFORTS, HINTS, INTERRUPTED_TEXT, MODES, RG_NEW_ACCOUNT_CODES, effortName, modeOf } from "../../src/lib/consts.js";
import { LIMITS, chipOf, composeText, engineProblem, libItem } from "../../src/lib/files.js";

describe("safeFileName", () => {
  it("cuts by code points: an emoji on the 80-character boundary is dropped whole, never left as a lone surrogate", () => {
    const name = safeFileName("а".repeat(79) + "👋 и още", "md");
    expect(name.isWellFormed()).toBe(true);
    expect(name).toBe("а".repeat(79) + "👋.md");           // 80 code points kept
    expect(safeFileName("🏠".repeat(90), "md")).toBe("🏠".repeat(80) + ".md");
    expect(safeFileName('a/b\\c:d*e?f"g<h>i|j', "md")).toBe("a-b-c-d-e-f-g-h-i-j.md");
    expect(safeFileName("", "md")).toBe("чат.md");
  });
});

describe("Real GPT sign-in codes", () => {
  it("a sign-in timeout offers a fresh registration (a dead issued client id never calls back)", () => {
    expect(RG_NEW_ACCOUNT_CODES).toEqual(["registration", "account_mismatch", "oauth", "id_token", "signin_timeout"]);
  });
});

const T = 1_800_000_000_000;
const user = (id, text, extra = {}) => ({ id, role: "user", text, time: T, ...extra });
const ted = (id, text, extra = {}) => ({ id, role: "assistant", engine: "server", text, time: T, ...extra });
const card = (id, time = T, extra = {}) => ted(id, "Подготвих имейл. Да го изпратя ли?", { time, email: { draft_id: "2ddbabe3-6690-4901-883b-bc05b56c0a1a", to: "a@example.test", subject: "x", can_send: true }, ...extra });

describe("AFFIRM_START catches every reply that begins with a confirmation", () => {
  it("matches the strict server pattern and longer confirmations", () => {
    for (const t of ["да", "Да.", "ок", "окей", "изпрати", "Да, моля", "да, изпрати го веднага", "Да, прати го на Иван",
      "Давай!", "ОК, благодаря", "Потвърждавам.", "yes please", "Добре, изпрати го", "Разбира се", "„Да“", "да - прати"]) {
      expect(AFFIRM_START.test(t), t).toBe(true);
    }
    expect(AFFIRM.test("Да, моля")).toBe(false); // the server's anchored pattern misses it; the guard must not
  });

  it("does not match words that only start with the same letters or other requests", () => {
    for (const t of ["Дай ми справка", "Дали има нови клиенти?", "Окачи обявата", "Пратката пристигна ли?", "Изпратих го вчера",
      "Намери тристайни апартаменти", "Добрева се обади", "Покажи черновата"]) {
      expect(AFFIRM_START.test(t), t).toBe(false);
    }
  });
});

describe("affirmGuard", () => {
  it("a bare yes under a sendable card goes to the native confirmation of that card", () => {
    const prior = [user("u1", "прати имейл"), card("a1")];
    expect(affirmGuard({ text: "да", prior, at: T + 1000 })).toEqual({ kind: "confirm", id: "a1" });
  });

  it("a longer confirmation or one with attachments is answered locally, never sent", () => {
    const prior = [user("u1", "прати имейл"), card("a1")];
    for (const text of ["Да, моля", "да, изпрати го веднага", "Да, прати го на Иван", "ок, благодаря"]) {
      expect(affirmGuard({ text, prior, at: T + 1000 })).toEqual({ kind: "block", text: AFFIRM_BLOCK_TEXT });
    }
    expect(affirmGuard({ text: "да", hasFiles: true, prior, at: T + 1000 })).toEqual({ kind: "block", text: AFFIRM_BLOCK_TEXT });
  });

  it("blocks after a send question without a card", () => {
    const prior = [user("u1", "x"), ted("a1", "Да го изпратя ли?")];
    expect(affirmGuard({ text: "да", prior })).toEqual({ kind: "block", text: AFFIRM_BLOCK_TEXT });
    expect(affirmGuard({ text: "Да, моля", prior })).toEqual({ kind: "block", text: AFFIRM_BLOCK_TEXT });
  });

  it("a legacy card without a draft ID is reported, not confirmed", () => {
    const preview = card("a1");
    delete preview.email.draft_id;
    const g = affirmGuard({ text: "да", prior: [user("u1", "x"), preview], at: T + 1 });
    expect(g.kind).toBe("block");
    expect(g.text).toMatch(/Черновата няма валиден номер/);
  });

  it("outside a case and outside an e-mail context the reply goes to the server", () => {
    const prior = [user("u1", "x"), ted("a1", "Да добавя ли бележка към клиента?")];
    expect(affirmGuard({ text: "да", prior })).toBeNull();
    expect(affirmGuard({ text: "Да, моля", prior })).toBeNull();
    expect(affirmGuard({ text: "Намери имоти", prior: [user("u1", "x"), card("a1")] })).toBeNull();
  });

  it("checks the same last assistant message the server will see (errors and streaming skipped)", () => {
    const failed = ted("a2", "частичен отговор", { error: { text: "x", code: "http" } });
    const prior = [user("u1", "x"), ted("a1", "Да го изпратя ли?"), user("u2", "y"), failed];
    expect(lastAssistant(prior).id).toBe("a1");
    expect(serverHistory(prior).filter((m) => m.role === "assistant").slice(-1)[0].text).toBe("Да го изпратя ли?");
    expect(affirmGuard({ text: "да", prior })).toEqual({ kind: "block", text: AFFIRM_BLOCK_TEXT });
    expect(lastAssistant([user("u1", "x"), ted("a1", "", { streaming: true })])).toBeNull();
  });

  it("Real GPT: only a bare yes under a card is intercepted", () => {
    const prior = [user("u1", "x"), card("a1")];
    expect(affirmGuard({ text: "да", prior, at: T + 1, realgpt: true })).toEqual({ kind: "confirm", id: "a1" });
    expect(affirmGuard({ text: "Да, обясни", prior, realgpt: true })).toBeNull();
    expect(affirmGuard({ text: "да", prior: [user("u1", "x"), ted("a1", "Въпрос?")], realgpt: true })).toBeNull();
  });
});

describe("e-mail draft lifecycle", () => {
  it("blocks sent, uncertain and expired drafts", () => {
    expect(emailBlock(card("a1"), T + 1)).toBeNull();
    expect(emailBlock(card("a1", T, { emailState: "sent" }), T + 1)).toMatch(/вече е изпратен/);
    expect(emailBlock(card("a1", T, { emailState: "unknown" }), T + 1)).toMatch(/Не е ясно/);
    expect(emailBlock(card("a1"), T + 6 * 3600000 + 1)).toMatch(/по-стара от 6 часа/);
  });
});

describe("interrupted requests", () => {
  it("a saved pending question becomes an interrupted answer with the may-have-run warning and a retry", () => {
    const [c] = cleanChats([{ id: "c1", title: "Чат", messages: [user("u1", "запиши оглед", { pending: true })] }]);
    expect(c.messages).toHaveLength(2);
    expect(c.messages[0]).toEqual(user("u1", "запиши оглед"));
    expect(c.messages[1]).toMatchObject({
      role: "assistant", engine: "server", retry: "u1", interrupted: true,
      error: { text: INTERRUPTED_TEXT, code: "interrupted", maybeExecuted: true },
    });
    expect(INTERRUPTED_TEXT).toBe("Прекъснато при затваряне – възможно е действия да са изпълнени.");
    // The interrupted answer is not part of the history sent to the server, and its question goes MARKED (never again
    // as a fresh instruction that the model could run a second time – 0.1.11 finding).
    expect(serverHistory(c.messages)).toEqual([{ role: "user", text: UNANSWERED_NOTE + "запиши оглед" }]);
  });

  it("answered questions and streaming leftovers are handled as before", () => {
    const [c] = cleanChats([{ id: "c1", messages: [user("u1", "x"), ted("a1", "ok"), ted("a2", "ча", { streaming: true })] }]);
    expect(c.messages.map((m) => m.id)).toEqual(["u1", "a1", "a2"]);
    expect(c.messages[2]).toMatchObject({ streaming: false, stopped: true });
  });
});

// 0.1.3 shell (docs/CONTRACT.md §8.2, §15): Чат | Работа, effort names, hints, attachments per engine, regenerate/edit checks.
describe("0.1.3 layout constants", () => {
  it("Чат | Работа with the ChatGPT greetings and placeholders", () => {
    expect(MODES.map((m) => [m.id, m.name])).toEqual([["chat", "Чат"], ["work", "Работа"]]);
    expect(modeOf("work").hello).toBe("Върху какво ще работим?");
    expect(modeOf("chat").ph).toBe("Попитайте каквото и да е");
    expect(modeOf("work").ph).toBe("Направете каквото и да е");
    expect(modeOf("x").id).toBe("chat");
  });
  it("effort: Стандартно sends nothing, Мигновено = none, values accepted by MAIN", () => {
    expect(EFFORTS.map((e) => e.id)).toEqual(["none", "low", "medium", "high", "xhigh"]);
    expect(effortName("")).toBe("Стандартно");
    expect(effortName("none")).toBe("Мигновено");
    expect(effortName("xhigh")).toBe("Много високо");
  });
  it("hints of the „+“ menu are the contract words, each with a visible server prefix", () => {
    expect(HINTS.map((h) => h.id)).toEqual(["image", "thinking", "research", "search"]);
    for (const h of HINTS) expect(h.prefix).toMatch(/: $/);
  });
  it("new settings keys have safe defaults; the consent is never a setting", () => {
    expect(DEF_SETTINGS).toMatchObject({ mode: "chat", nick: "", instructions: "", browse: { enabled: true, robots: true, blocked: [] }, notify: { scheduled: true, updates: true }, theme: "ted", accent: "ted" });
    expect(Object.keys(DEF_SETTINGS).some((k) => /consent|updates/i.test(k))).toBe(false);
  });
});

describe("attachments per engine", () => {
  const img = { id: "f1", kind: "image", name: "a.jpg", mime: "image/jpeg", data: "QUJD", size: 3 };
  const pdf = { id: "f2", kind: "pdf", name: "b.pdf", mime: "application/pdf", data: "QUJD", size: 3 };
  const doc = { id: "f3", kind: "doc", name: "c.docx", mime: "x", data: "QUJD", size: 3, text: "Текст от Word" };
  const docNo = { ...doc, id: "f4", text: null };
  const other = { id: "f5", kind: "other", name: "d.zip", mime: "application/zip", data: "QUJD", size: 3 };
  const lib = libItem({ id: "lib-1", name: "e.pdf", kind: "pdf", size: 9 });
  it("Тед (сървър): images/PDF as files, Word as local text; other files and library ids are refused with a reason", () => {
    expect(engineProblem("server", [img, pdf, doc], false)).toBeNull();
    expect(engineProblem("server", [other], false)).toMatch(/„d.zip“ не може да се изпрати към Тед \(сървър\)/);
    expect(engineProblem("server", [docNo], false)).toMatch(/c.docx/);
    expect(engineProblem("server", [lib], false)).toMatch(/e.pdf/);
    expect(engineProblem("server", [img, img, img, pdf], false)).toMatch(/до 3/);
  });
  it("Real GPT: without the tools only images and text; with them any file up to 10", () => {
    expect(engineProblem("realgpt", [img, doc], false)).toBeNull();
    expect(engineProblem("realgpt", [pdf], false)).toMatch(/Настройки → Безопасност/);
    expect(engineProblem("realgpt", [pdf, other, lib], true)).toBeNull();
    expect(engineProblem("realgpt", Array.from({ length: LIMITS.rgFiles + 1 }, (_, i) => ({ ...other, id: "o" + i })), true)).toMatch(/10 файла/);
  });
  it("Word text is inlined for the server (8000 limit) and left out when Real GPT reads the file itself", () => {
    expect(composeText("Обобщи", [doc], LIMITS.serverText).text).toBe("Обобщи\n\n[Прикачен файл „c.docx“ – съдържание:]\nТекст от Word");
    expect(composeText("Обобщи", [doc], 0, false).text).toBe("Обобщи");
    const long = composeText("x", [{ ...doc, text: "а".repeat(9000) }], LIMITS.serverText);
    expect(long.cut).toBe(true);
    expect(long.text.length).toBeLessThanOrEqual(LIMITS.serverText);
  });
  it("history chips keep the store id, never the bytes", () => {
    expect(chipOf({ ...lib, data: "QUJD" })).toEqual({ id: lib.id, name: "e.pdf", size: 9, kind: "lib", fileId: "lib-1" });
    expect(chipOf(img)).not.toHaveProperty("data");
  });
});

describe("Real GPT history and answer changes", () => {
  it("earlier Real GPT questions keep their file ids (≤ 10), server answers stay out", () => {
    const prior = [
      user("u1", "преведи", { files: [{ id: "c1", name: "a.pdf", kind: "pdf", fileId: "file-1" }, { id: "c2", name: "b", kind: "ref" }] }),
      { id: "a1", role: "assistant", engine: "realgpt", text: "Готово", time: T },
      user("u2", "справка"), ted("a2", "CRM данни"),
    ];
    expect(rgHistory(prior)).toEqual([{ role: "user", text: "преведи", files: ["file-1"] }, { role: "assistant", text: "Готово" }]);
  });
  it("regenerate/edit ask first only after a real CRM change", () => {
    expect(answerChanged(ted("a", "x", { actions: [{ ok: true, mutating: false }] }))).toBe(false);
    expect(answerChanged(ted("a", "x", { actions: [{ ok: true, mutating: true }] }))).toBe(true);
    expect(answerChanged(ted("a", "x", { actions: [{ ok: false, mutating: true }] }))).toBe(false);
    expect(answerChanged({ id: "a", role: "assistant", engine: "realgpt", agent: { steps: [{ id: "s", status: "ok", mutating: true }] } })).toBe(true);
    expect(answerChanged({ id: "a", role: "assistant", engine: "realgpt", agent: { steps: [{ id: "s", status: "denied", mutating: true }, { id: "t", status: "ok" }] } })).toBe(false);
    expect(answerChanged(user("u", "x"))).toBe(false);
  });
});

describe("an agent answer cut by a restart", () => {
  it("with Ted's tools it is reported as interrupted (actions may have run); without them as stopped", () => {
    const run = { id: "a1", role: "assistant", engine: "realgpt", text: "част", streaming: true, retry: "u1", time: T, agentOn: true };
    const [c] = cleanChats([{ id: "c1", messages: [user("u1", "запиши"), run] }]);
    expect(c.messages[1]).toMatchObject({ streaming: false, interrupted: true, retry: "u1", error: { text: INTERRUPTED_TEXT, code: "interrupted", maybeExecuted: true } });
    expect(answerChanged(c.messages[1])).toBe(false);
    expect(unfinished({ ...run, agentOn: undefined })).toMatchObject({ streaming: false, stopped: true });
  });
});
