// Renderer fixes of the 0.1.11 agent debugging round (pure logic; the UI flows are in tests/e2e/fixes-ui.spec.js).
import { describe, it, expect } from "vitest";
import { UNANSWERED_NOTE, answeredCleanly, cleanChats, rgHistory, serverHistory } from "../../src/lib/chat.js";
import { INTERRUPTED_TEXT, SESSION_CUT_TEXT } from "../../src/lib/consts.js";
import { AGENT_INIT, agentReduce, fmtDur, limitText, stepTime } from "../../src/lib/agent.js";
import { speechText } from "../../src/lib/format.js";
import { decodeText } from "../../src/lib/files.js";
import { chunksOf } from "../../src/lib/voice.js";

const T = 1_800_000_000_000;
const user = (id, text, extra = {}) => ({ id, role: "user", text, time: T, ...extra });
const srv = (id, text, extra = {}) => ({ id, role: "assistant", engine: "server", text, time: T, ...extra });
const rg = (id, text, extra = {}) => ({ id, role: "assistant", engine: "realgpt", text, time: T, ...extra });

describe("history: an unanswered instruction is never re-sent as a fresh command", () => {
  const create = "Създай събитие: оглед на ТЕСТ-101 утре в 10:00";
  const cases = {
    stopped: srv("a1", "", { stopped: true, retry: "u1" }),
    timeout: srv("a1", "", { retry: "u1", error: { text: "Сървърът не отговори навреме.", code: "timeout", maybeExecuted: true } }),
    "HTTP 502": srv("a1", "", { retry: "u1", error: { text: "Сървърът върна грешка (HTTP 502).", code: "http", maybeExecuted: true } }),
    interrupted: srv("m_int_u1", "", { interrupted: true, retry: "u1", error: { text: INTERRUPTED_TEXT, code: "interrupted", maybeExecuted: true } }),
  };
  for (const [name, answer] of Object.entries(cases)) {
    it("server engine – " + name + ": the question goes marked, never as a bare user turn", () => {
      const out = serverHistory([user("u1", create), answer, user("u2", "Какво имам в календара утре?"), srv("a2", "Нищо.")]);
      expect(out[0]).toEqual({ role: "user", text: UNANSWERED_NOTE + create });
      expect(out.slice(1)).toEqual([{ role: "user", text: "Какво имам в календара утре?" }, { role: "assistant", text: "Нищо." }]);
    });
  }
  it("a question with a clean answer goes unchanged", () => {
    expect(serverHistory([user("u1", "Здрасти"), srv("a1", "Здравейте!")])).toEqual([{ role: "user", text: "Здрасти" }, { role: "assistant", text: "Здравейте!" }]);
    expect(answeredCleanly(srv("a", "x"))).toBe(true);
    expect(answeredCleanly(srv("a", ""))).toBe(false);
    expect(answeredCleanly(null)).toBe(false);
  });
  it("Real GPT: a stopped agent answer (steps may have run) marks its question; a later clean exchange is unchanged", () => {
    const prior = [
      user("u1", "Запиши клиента Иван", { files: [{ id: "c1", name: "a.pdf", kind: "pdf", fileId: "file-1" }] }),
      rg("a1", "", { stopped: true, agentOn: true, retry: "u1" }),
      user("u2", "Здрасти"), rg("a2", "Здравейте!"),
    ];
    expect(rgHistory(prior)).toEqual([
      { role: "user", text: UNANSWERED_NOTE + "Запиши клиента Иван", files: ["file-1"] },
      { role: "user", text: "Здрасти" }, { role: "assistant", text: "Здравейте!" },
    ]);
  });
});

describe("the session ended while Ted was working", () => {
  it("the question / answer that was running says „Сесията приключи…“; others keep „…при затваряне“", () => {
    const saved = [{ id: "c1", messages: [
      user("u1", "Запиши оглед", { pending: true }),
      user("u2", "друго", { pending: true }),
      rg("a9", "", { interrupted: true, agentOn: true, error: { text: INTERRUPTED_TEXT, code: "interrupted", maybeExecuted: true } }),
    ] }];
    const [c] = cleanChats(saved, { sessionCut: new Set(["u1", "a9"]) });
    const texts = c.messages.filter((m) => m.error).map((m) => [m.id, m.error.text]);
    expect(texts).toEqual([["m_int_u1", SESSION_CUT_TEXT], ["m_int_u2", INTERRUPTED_TEXT], ["a9", SESSION_CUT_TEXT]]);
    expect(SESSION_CUT_TEXT).toBe("Сесията приключи, докато Тед работеше – отговорът не е получен. Възможно е действия да са изпълнени.");
    // Without the marker (a restart) everything stays as before.
    expect(cleanChats(saved)[0].messages.filter((m) => m.error).every((m) => m.error.text === INTERRUPTED_TEXT)).toBe(true);
  });
});

describe("step times use one rounding (the activity line's)", () => {
  const at = (ms) => ({ startedAt: new Date(T).toISOString(), endedAt: new Date(T + ms).toISOString() });
  it("59.6 s → „1 мин“, 119.6 s → „2 мин“, 179.7 s → „3 мин“ – never „60 с“ / „1 мин 60 с“", () => {
    expect(stepTime(at(59600))).toBe("1 мин");
    expect(stepTime(at(119600))).toBe("2 мин");
    expect(stepTime(at(179700))).toBe("3 мин");
    for (const ms of [400, 3400, 59600, 65000, 119600]) expect(stepTime(at(ms))).toBe(fmtDur(ms));
  });
});

describe("the limit note", () => {
  it("the work-time cap says minutes; rounds / calls use Bulgarian numbers", () => {
    expect(limitText({ rounds: 1, calls: 1, minutes: 6 })).toBe("Търсенето спря на лимита за време (6 минути работа). Натиснете „Продължи“ или напишете „продължи“, за да продължа.");
    expect(limitText({ rounds: 1, calls: 1 })).toBe("Търсенето спря на лимита: 1 кръг / 1 извикване. Натиснете „Продължи“ или напишете „продължи“, за да продължа.");
    expect(limitText({ rounds: 8, calls: 40 })).toContain("8 кръга / 40 извиквания");
  });
  it("the limit event keeps minutes", () => {
    const s = agentReduce(AGENT_INIT, { type: "limit", requestId: "r1", rounds: 2, calls: 3, minutes: 30 });
    expect(s.r1.limited).toEqual({ rounds: 2, calls: 3, minutes: 30 });
  });
});

describe("„Чуй“ never reads web addresses aloud", () => {
  it("bare URLs go, the titles of „Източници:“ stay", () => {
    const answer = "Средната цена е 1200 €/м².\n\nИзточници:\n• Имоти Шумен – цени 2026 – https://www.imot.bg/pcgi/imot.cgi?act=3&slink=abc123&f1=1\n• НСИ – https://www.nsi.bg/bg/content/1\n• https://example.bg/x";
    const said = speechText(answer);
    expect(said).not.toMatch(/https?:|www\.|imot\.cgi/);
    expect(said).toContain("Имоти Шумен – цени 2026");
    expect(said).toContain("НСИ");
    expect(said).toContain("Средната цена е 1200 €/м².");
    expect(chunksOf(said).join(" ")).not.toMatch(/slink|\.bg\//);
  });
});

describe("text attachments saved in Windows-1251", () => {
  // Windows-1251: А–я are 0xC0–0xFF in order.
  const cp1251 = (s) => Uint8Array.from([...s].map((ch) => { const c = ch.charCodeAt(0); return c >= 0x410 && c <= 0x44f ? c - 0x410 + 0xc0 : c; }));
  it("a Bulgarian Excel CSV is decoded, a UTF-8 file stays UTF-8, a BOM is dropped", () => {
    expect(decodeText(cp1251("Име;Телефон;Град\nИван;0888;Шумен"))).toBe("Име;Телефон;Град\nИван;0888;Шумен");
    expect(decodeText(new TextEncoder().encode("Име;Град"))).toBe("Име;Град");
    expect(decodeText(new TextEncoder().encode("﻿Име"))).toBe("Име");
  });
});
