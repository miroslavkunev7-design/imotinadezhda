// Конекторите на Тед (§24.2): Моята поща, Meta (Facebook + Instagram), n8n автоматизации, Telegram бот, MCP по линк,
// OpenAI · ChatGPT Pro кредити (ключ на проект – моделите „Вашият ChatGPT Pro (API)“ и снимките с него),
// Anthropic · Real Claude (API ключ от console.anthropic.com – моделите „Real Claude“, живият списък на ключа),
// сайтове с вход (облачния браузър на Дот). Всичко минава през сайта със служебния вход в CRM:
//   /api/voice?fn=connectors (api/_connectors.js) · /api/email (Моята поща – същият път като в CRM).
// Ключове/пароли отиват само към сървъра (там се пазят криптирани) и никога не се връщат – отговорите са маскирани.
// Нищо не се повтаря и не се пуска само: всяко извикване е едно натискане на служителя.
import { SITE } from "./config.js";

const S = (max) => (v) => (typeof v === "string" ? v.slice(0, max) : undefined);
const id = S(40), name = S(80), url = S(2000), secret = S(4000), text = S(5000);
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const json = (max) => (v) => { if (v == null || v === "") return undefined; if (typeof v === "string") return v.length <= max ? v : null; if (isObj(v)) { const s = JSON.stringify(v); return s.length <= max ? v : null; } return null; };

// действие → позволените полета (всичко друго се изхвърля, преди да тръгне)
const SPEC = {
  "billing.usage": {}, "billing.checkout": {plan:S(8),requestId:id,confirmed:v=>v===true},
  "billing.portal": {requestId:id,confirmed:v=>v===true},
  "telegram.inbox": {}, "telegram.reply": {id,text,confirmed:v=>v===true},
  "telegram.dismiss": {id,confirmed:v=>v===true},
  "list": {},
  "check": { id: (v) => (["meta", "telegram", "mcp", "openai", "anthropic"].includes(v) ? v : undefined), item: id },
  "email.providers": {}, "email.get": {}, "email.delete": {},
  "email.set": { provider: S(20), email: S(160), password: secret, name, user: S(160), host: S(200), port: (v) => (Number.isFinite(Number(v)) ? Number(v) : undefined), secure: (v) => (typeof v === "boolean" ? v : undefined) },
  "email.test": { provider: S(20), email: S(160), password: secret, name, user: S(160), host: S(200), port: (v) => (Number.isFinite(Number(v)) ? Number(v) : undefined), secure: (v) => (typeof v === "boolean" ? v : undefined), test_to: S(160) },
  "meta.connect": { token: secret }, "meta.select": { page_id: id }, "meta.posts": { limit: (v) => (Number.isFinite(v) ? v : undefined) },
  "meta.publish": { message: text, photo_url: url, target: (v) => (["facebook", "instagram", "both"].includes(v) ? v : undefined) }, "meta.disconnect": {},
  "tg.connect": { token: S(200) }, "tg.find_chat": {}, "tg.send": { text: S(4096) }, "tg.disconnect": {},
  "hooks.add": { name: S(60), url }, "hooks.remove": { id }, "hooks.test": { id }, "hooks.run": { id, payload: json(50000) },
  "mcp.add": { name: S(60), url, token: secret, header_name: S(40), header_value: S(2000) }, "mcp.remove": { id }, "mcp.refresh": { id },
  "mcp.call": { id, tool: S(120), args: json(50000) },
  "oai.connect": { key: (v) => (typeof v === "string" ? (v.length <= 400 ? v : null) : undefined) }, "oai.disconnect": {}, // ключът не се реже: по-дълъг → отказ
  "ant.connect": { key: (v) => (typeof v === "string" ? (v.length <= 400 ? v : null) : undefined) }, "ant.disconnect": {},
  "sites.list": {}, "sites.forget": { domain: S(253) },
  "marketplace": {}, "skills": { id: S(80), q: S(200) },
  "connector_connect": { provider: S(40), id: S(80) }, "connector_health": { id: S(80) },
  "connector_uninstall": { id: S(80) }, "mcp_register": { provider:S(32),confirmed:v=>v===true ? true : undefined,name: S(60), url, token: secret },
  "skill_install": { id: S(80), name: S(80), description: S(240), skillMd: S(20000) },
  "rules": {}, "rules_save": { pattern: S(160), text: S(160), kind: S(12), decision: S(12), id: S(80) }, "rules_delete": { id: S(80) },
  "vault": {}, "vault_list": {}, "vault_put": { kind: S(12), label: S(80), value: secret, op_ref: S(200) }, "vault_get": { id: S(80) }, "vault_delete": { id: S(80) },
  "audit": {}, "draft_message": { channel: S(20), recipients: S(200), to: S(200), subject: S(200), body: text },
  "draft_send": { approvalId: S(80) }, "classify": { tool: S(120) }, "guard": { tool: S(120) },
  "approval_decide": { approvalId: S(80), decision: S(20) },
  "core_connectors": {}, "core_connectors_register": {},
  "connector_exec": { provider: S(40), op: S(40), connector_op: S(40), approvalId: S(80), args: json(50000) },
  "oauth_revoke": { provider: S(40) }, "oauth_start": { provider: S(40), id: S(80) },
};
const GATEWAY = new Set(["marketplace", "skills", "connector_connect", "connector_health", "connector_uninstall", "mcp_register", "skill_install",
  "rules", "rules_save", "rules_delete", "vault", "vault_list", "vault_put", "vault_get", "vault_delete", "audit", "draft_message", "draft_send", "classify", "guard", "approval_decide",
  "core_connectors", "core_connectors_register", "connector_exec", "oauth_revoke", "oauth_start"]);
export const CONNECTOR_ACTIONS = Object.keys(SPEC);
// действия, които правят нещо навън: ако връзката прекъсне след изпращане, не е ясно дали са изпълнени
const OUTWARD = new Set(["billing.portal", "billing.checkout", "telegram.reply", "email.test", "meta.publish", "tg.send", "hooks.test", "hooks.run", "mcp.call"]);
const REQUIRED = { "meta.connect": ["token"], "meta.select": ["page_id"], "tg.connect": ["token"], "tg.send": ["text"], "hooks.add": ["name", "url"], "hooks.remove": ["id"], "hooks.test": ["id"], "hooks.run": ["id"], "mcp.add": ["url"], "mcp.remove": ["id"], "mcp.refresh": ["id"], "mcp.call": ["id", "tool"], "oai.connect": ["key"], "ant.connect": ["key"], "sites.forget": ["domain"], "email.set": ["provider", "email"], "email.test": ["provider", "email"], "check": ["id"] };

export function cleanConnectorArgs(a) {
  if (!isObj(a) || !Object.prototype.hasOwnProperty.call(SPEC, a.action)) return null;
  const o = { action: a.action };
  for (const [k, f] of Object.entries(SPEC[a.action])) {
    const v = f(a[k]);
    if (v === null) return null; // твърде голямо / грешен вид
    if (v !== undefined) o[k] = v;
  }
  for (const k of REQUIRED[a.action] || []) if (o[k] === undefined || o[k] === "") return null;
  return o;
}

const fail = (code, error, extra) => ({ ok: false, error, code, ...(extra || {}) });

export function createConnectors({ session, cloud }) {
  const signedIn = () => { const s = session.state(); return !!(s && s.status === "signedIn"); };

  async function post(path, body, timeoutMs, outward) {
    let res;
    try {
      res = await session.authed({ url: SITE + path, method: "POST", json: body, timeoutMs });
    } catch (e) {
      if (e.code === "auth") return fail("auth", "Сесията е изтекла – влезте отново.");
      if (outward && e.sent !== false) return fail(e.code === "timeout" ? "timeout" : "network", "Връзката прекъсна, преди сървърът да отговори – не е ясно дали действието е изпълнено. Проверете, преди да опитате пак.", { maybeExecuted: true });
      if (e.code === "timeout") return fail("timeout", "Сървърът не отговори навреме – опитайте пак.");
      return fail("network", "Няма връзка със сървъра.");
    }
    const j = res.json && typeof res.json === "object" ? res.json : {};
    if (res.status === 401) return fail("auth", (typeof j.error === "string" && j.error) || "Влезте отново.");
    if (j.ok === true) { const { ok: _ok, ...rest } = j; return { ok: true, ...rest }; }
    return fail(res.ok ? "rejected" : "http", (typeof j.error === "string" && j.error) || "Сървърът върна грешка (HTTP " + res.status + ").", res.ok ? {} : { status: res.status });
  }

  async function call(args) {
    const a = cleanConnectorArgs(args);
    if (!a) return fail("invalid", "Невалидно действие за конекторите.");
    if (!signedIn()) return fail("auth", "Влезте в Тед, за да ползвате конекторите.");
    const outward = OUTWARD.has(a.action);
    if (a.action.startsWith("email.")) {
      // Моята поща: същите действия като в CRM (/api/email) – „test“ праща истинско тестово писмо
      const { action, ...rest } = a;
      return post("/api/email", { action: action.slice(6), ...rest }, action === "email.test" || action === "email.set" ? 60000 : 20000, outward);
    }
    if (a.action === "sites.list") return cloud && cloud.sites ? cloud.sites() : fail("unavailable", "Облачният браузър не е наличен.");
    if (a.action === "sites.forget") return cloud && cloud.forget ? cloud.forget(a.domain) : fail("unavailable", "Облачният браузър не е наличен.");
    if (/^(billing|telegram)\./.test(a.action)) return post("/api/voice?fn=billing", a, 30000, outward);
    if (GATEWAY.has(a.action)) return post("/api/tools?action=" + encodeURIComponent(a.action), a, 20000, false);
    const slow = /^(hooks\.(test|run)|mcp\.|meta\.(connect|publish|posts)|(oai|ant)\.connect|check)/.test(a.action);
    return post("/api/voice?fn=connectors", a, slow ? 40000 : 20000, outward);
  }
  return { call };
}
