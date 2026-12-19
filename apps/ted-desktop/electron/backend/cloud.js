// „Компютърът на Дот“ – облачният браузър на сайта (/api/voice?fn=browser, api/_cloud-browser.js).
// Сървърът връща снимка на екрана и криптирана сесия (бисквитките на сайтовете); тук сесията само се пази и се връща обратно –
// не се чете и не се показва. Никога не се повтаря автоматично (всяка стъпка на агента харчи AI квота и може да е запис).
import { SITE } from "./config.js";

const STAGE09_ACTIONS = ["subagent_spawn", "subagent_fanout", "subagent_status", "subagent_list", "subagent_cancel", "subagent_stop_all", "coding_run", "coding_status", "teammate_upsert", "teammate_list", "room_create", "room_list", "room_message", "room_messages", "room_inbox", "room_drain"];
const STAGE10_ACTIONS = ["routine_list", "routine_create", "routine_get", "routine_update", "routine_pause", "routine_resume", "routine_delete", "routine_runs", "routine_tick", "watcher_list", "watcher_create", "watcher_update", "watcher_pause", "watcher_resume", "watcher_delete", "watcher_events", "watcher_eval", "quiet_hours_get", "quiet_hours_set", "briefing_get", "routine_notify_list"];
const STAGE11_ACTIONS = ["channel_list", "channel_threads", "channel_messages", "channel_send", "channel_tasks", "push_notify", "sms_send", "widget_crm"];
const STAGE12_ACTIONS = ["voice_session", "voice_interrupt", "voice_tool", "voice_status", "phone_call", "phone_list", "meeting_join", "meeting_leave", "meeting_list", "meeting_transcript", "memo_save", "memo_list"];
const STAGE13_ACTIONS = ["page_create", "page_get", "page_list", "page_update", "page_comment", "page_mention", "page_share", "page_versions", "page_sync", "canvas_create", "canvas_get", "canvas_list", "page_slot_set", "set_page_data", "card_search", "card_get", "card_list", "card_select", "card_compare", "card_chart", "card_form", "card_submit", "card_cart", "card_purchase", "card_book", "card_orders"];
const STAGE14_ACTIONS = ["device_register", "device_list", "device_pair", "device_heartbeat", "device_poll", "device_command", "device_execute", "device_result", "mobile_register", "mobile_grant", "mobile_read", "mobile_write", "mobile_push", "mobile_token", "mobile_shortcut", "mobile_caps", "onboarding_save", "onboarding_get"];
export const CLOUD_ACTIONS = ["status", "look", "agent", "signin", "goto", "click", "type", "key", "scroll", "back", "wait", "reset", "sandbox_status", "sandbox_wake", "sandbox_sleep", "sandbox_shell", "sandbox_fs", "sandbox_fs_read", "sandbox_fs_write", "sandbox_screenshot", "desktop_ensure", "browser_open", "browser_goto", "browser_look", "takeover_start", "takeover_handback", "sandbox_stream"].concat(STAGE09_ACTIONS, STAGE10_ACTIONS, STAGE11_ACTIONS, STAGE12_ACTIONS, STAGE13_ACTIONS, STAGE14_ACTIONS);
const COMPUTER_ACTIONS = new Set(["sandbox_status", "sandbox_wake", "sandbox_sleep", "sandbox_shell", "sandbox_fs", "sandbox_fs_read", "sandbox_fs_write", "sandbox_screenshot", "desktop_ensure", "browser_open", "browser_goto", "browser_look", "takeover_start", "takeover_handback", "sandbox_stream"].concat(STAGE09_ACTIONS, STAGE10_ACTIONS, STAGE11_ACTIONS, STAGE12_ACTIONS, STAGE13_ACTIONS, STAGE14_ACTIONS));
const AGENT_RE = /^[a-zA-Z0-9_-]{1,40}$/;
const KEYS = ["Enter", "Tab", "Backspace", "Escape", "ArrowDown", "ArrowUp", "PageDown", "PageUp"];
const fail = (code, error, status) => ({ ok: false, error, code, ...(status ? { status } : {}) });
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : undefined);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/* само познатите полета, с граници – нищо друго не стига до сървъра */
export function cleanCloudArgs(a) {
  if (!a || typeof a !== "object" || !CLOUD_ACTIONS.includes(a.action)) return null;
  const o = { action: a.action, device: a.device === "desktop" ? "desktop" : "phone" };
  if (a.action === "agent") {
    o.goal = str(a.goal, 2000); if (!o.goal || !o.goal.trim()) return null;
    o.behavior = str(a.behavior, 1500); o.url = str(a.url, 2000);
    if (Array.isArray(a.history)) o.history = a.history.slice(-30).map((s) => ({ action: str(s && s.action, 20), i: num(s && s.i), url: str(s && s.url, 500), text: str(s && s.text, 200), say: str(s && s.say, 300) }));
    if (a.approved && typeof a.approved === "object") o.approved = { action: "click", i: num(a.approved.i), x: num(a.approved.x), y: num(a.approved.y), say: str(a.approved.say, 200) };
  }
  if (a.action === "goto") { o.url = str(a.url, 2000); if (!o.url) return null; }
  if (a.action === "click") { o.i = num(a.i); o.x = num(a.x); o.y = num(a.y); if (o.i == null && (o.x == null || o.y == null)) return null; }
  if (a.action === "type") { o.text = str(a.text, 4000); if (o.text == null) return null; o.i = num(a.i); o.enter = !!a.enter; o.clear = a.clear === false ? false : undefined; }
  if (a.action === "key") { if (!KEYS.includes(a.key)) return null; o.key = a.key; }
  if (a.action === "scroll") o.dy = Math.max(-4000, Math.min(4000, num(a.dy) || 600));
  if (a.action === "wait") o.ms = Math.min(5000, num(a.ms) || 1500);
  if (a.action === "signin") {
    if (!Array.isArray(a.fields) || !a.fields.length) return null;
    o.fields = a.fields.slice(0, 6).map((f) => ({ i: num(f && f.i), value: str(f && f.value, 500) || "" })).filter((f) => f.i != null);
    o.submit = num(a.submit);
  }
  if (STAGE09_ACTIONS.includes(a.action)) {
    ["id", "kind", "prompt", "query", "repo", "branch", "base", "title", "body", "text", "message", "bot_name", "name", "role", "persona", "wake_policy", "roomId", "room_id", "from", "to", "to_teammate", "teammateId", "taskId", "approvalId", "pushApprovalId", "prApprovalId", "testCommand"].forEach((k) => {
      if (a[k] != null) o[k] = typeof a[k] === "string" ? str(a[k], 4000) : a[k];
    });
    if (a.priority != null) o.priority = a.priority === true || a.priority === "true" || a.priority === 1;
    if (a.queued != null) o.queued = a.queued === true || a.queued === "true" || a.queued === 1 || a.queued === "1";
    if (a.hop != null) o.hop = num(Number(a.hop));
    if (a.issue != null) o.issue = num(Number(a.issue));
    if (Array.isArray(a.jobs)) o.jobs = a.jobs.slice(0, 8);
    if (Array.isArray(a.members)) o.members = a.members.slice(0, 20);
    if (Array.isArray(a.edits)) o.edits = a.edits.slice(0, 40);
    if (a.budget && typeof a.budget === "object") o.budget = a.budget;
  }
  if (STAGE10_ACTIONS.includes(a.action)) {
    ["id", "cron", "timezone", "timing", "prompt", "title", "kind", "source", "text", "start", "end", "now", "status", "routine_id", "routineId", "watcher_id", "watcherId"].forEach((k) => {
      if (a[k] != null) o[k] = typeof a[k] === "string" ? str(a[k], 4000) : a[k];
    });
    if (a.enabled != null) o.enabled = !!a.enabled;
    if (a.earlyMinutes != null) o.earlyMinutes = num(Number(a.earlyMinutes));
    if (a.lateMinutes != null) o.lateMinutes = num(Number(a.lateMinutes));
    if (a.early_minutes != null) o.early_minutes = num(Number(a.early_minutes));
    if (a.late_minutes != null) o.late_minutes = num(Number(a.late_minutes));
    if (a.token_budget != null) o.token_budget = num(Number(a.token_budget));
    if (a.tokenBudget != null) o.tokenBudget = num(Number(a.tokenBudget));
    if (a.cost_budget != null) o.cost_budget = num(Number(a.cost_budget));
    if (a.costBudget != null) o.costBudget = num(Number(a.costBudget));
    if (a.cooldown_ms != null) o.cooldown_ms = num(Number(a.cooldown_ms));
    if (a.max_per_hour != null) o.max_per_hour = num(Number(a.max_per_hour));
    if (a.priority_threshold != null) o.priority_threshold = num(Number(a.priority_threshold));
    if (a.filter && typeof a.filter === "object") o.filter = a.filter;
    if (a.quiet_hours && typeof a.quiet_hours === "object") o.quiet_hours = a.quiet_hours;
    if (a.quietHours && typeof a.quietHours === "object") o.quietHours = a.quietHours;
    if (a.target && typeof a.target === "object") o.target = a.target;
    if (a.input && typeof a.input === "object") o.input = a.input;
    if (a.critical_override != null) o.critical_override = !!a.critical_override;
  }
  if (STAGE11_ACTIONS.includes(a.action)) {
    ["id", "kind", "text", "body", "to", "channel", "subject", "thread_id", "threadId", "thread_key", "thread_ts", "approvalId", "approval_id", "title", "transport", "url"].forEach((k) => {
      if (a[k] != null) o[k] = typeof a[k] === "string" ? str(a[k], 4000) : a[k];
    });
    if (a.now != null) o.now = str(String(a.now), 40);
  }
  if (STAGE12_ACTIONS.includes(a.action)) {
    ["id", "session_id", "sessionId", "to", "purpose", "join_url", "joinUrl", "platform", "meeting_id", "mime", "approvalId", "approval_id", "name", "tool", "model", "voice"].forEach((k) => {
      if (a[k] != null) o[k] = typeof a[k] === "string" ? str(a[k], 4000) : a[k];
    });
    if (typeof a.data === "string") o.data = a.data.slice(0, 3_800_000);
    if (a.arguments && typeof a.arguments === "object") o.arguments = a.arguments;
    if (a.args && typeof a.args === "object") o.args = a.args;
  }
  if (STAGE13_ACTIONS.includes(a.action)) {
    ["id", "page_id", "pageId", "canvas_id", "canvasId", "card_id", "cardId", "block_id", "blockId", "title", "kind", "text", "markdown", "html", "body", "instruction", "role", "slot", "query", "q", "from", "to", "origin", "destination", "offer_id", "offerId", "approvalId", "approval_id", "grantee_user_id"].forEach((k) => {
      if (a[k] != null) o[k] = typeof a[k] === "string" ? str(a[k], 8000) : a[k];
    });
    if (a.value !== undefined) o.value = a.value;
    if (a.amount != null) o.amount = num(Number(a.amount));
    if (a.update && typeof a.update === "object") o.update = a.update;
    if (Array.isArray(a.blocks)) o.blocks = a.blocks.slice(0, 80);
    if (Array.isArray(a.rows)) o.rows = a.rows.slice(0, 40);
    if (Array.isArray(a.series)) o.series = a.series.slice(0, 40);
    if (a.answers && typeof a.answers === "object") o.answers = a.answers;
  }
  if (STAGE14_ACTIONS.includes(a.action)) {
    ["id", "device_id", "deviceId", "command_id", "commandId", "kind", "name", "platform", "capability", "phrase", "timezone", "pairing_code", "approvalId", "approval_id", "local_action", "command_action", "op", "path", "app", "token"].forEach((k) => {
      if (a[k] != null) o[k] = typeof a[k] === "string" ? str(a[k], 4000) : a[k];
    });
    if (a.command != null) o.command = str(a.command, 4000);
    if (a.granted != null) o.granted = !!a.granted;
    if (Array.isArray(a.goals)) o.goals = a.goals.slice(0, 20);
    if (Array.isArray(a.connectors)) o.connectors = a.connectors.slice(0, 20);
    if (Array.isArray(a.boundaries)) o.boundaries = a.boundaries.slice(0, 20);
    if (Array.isArray(a.capabilities)) o.capabilities = a.capabilities.slice(0, 20);
    if (a.args && typeof a.args === "object") o.args = a.args;
    if (a.patch && typeof a.patch === "object") o.patch = a.patch;
    if (a.meta && typeof a.meta === "object") o.meta = a.meta;
  }
  if (COMPUTER_ACTIONS.has(a.action)) {
    if (a.command != null) o.command = str(a.command, 4000);
    if (a.path != null) o.path = str(a.path, 500);
    if (a.content != null) o.content = str(a.content, 200000);
    if (a.op != null) o.op = str(a.op, 20);
    if (a.url != null) o.url = str(a.url, 2000);
    if (a.token != null) o.token = str(a.token, 4000);
    if (a.approvalId != null || a.approval_id != null) o.approvalId = str(a.approvalId || a.approval_id, 80);
    if (a.agentId != null || a.agent_id != null) {
      const id = str(a.agentId || a.agent_id, 40);
      if (!id || !AGENT_RE.test(id)) return null;
      o.agentId = id;
    }
  }
  return o;
}

export function createCloud({ session, store }) {
  // store: { get(uid) -> blob|null, set(uid, blob|null) } – web: localStorage; програмата: в паметта на MAIN
  const mem = new Map();
  const st = store || { get: (u) => mem.get(u) || null, set: (u, v) => (v ? mem.set(u, v) : mem.delete(u)) };
  const uid = () => { const s = session.state(); return s && s.status === "signedIn" ? s.user.id : ""; };

  async function call(args) {
    const a = cleanCloudArgs(args);
    if (!a) return fail("invalid", "Невалидно действие за облачния браузър.");
    const user = uid();
    if (!user) return fail("auth", "Влезте в Тед, за да ползвате облачния браузър.");
    if (a.action !== "reset") { const blob = st.get(user); if (blob) a.session = blob; }
    let res;
    try {
      const computer = COMPUTER_ACTIONS.has(a.action);
      res = await session.authed({ url: SITE + (computer ? "/api/tools?action=" + encodeURIComponent(a.action) : "/api/voice?fn=browser"), method: "POST", json: a, timeoutMs: a.action === "agent" ? 70000 : 45000 });
    } catch (e) {
      if (e.code === "auth") return fail("auth", "Сесията е изтекла – влезте отново.");
      if (e.code === "timeout") return fail("timeout", "Облачният браузър не отговори навреме – опитайте пак.");
      return fail("network", "Няма връзка със сървъра.");
    }
    const j = res.json || {};
    if (!res.ok) return fail(res.status === 401 ? "auth" : "http", (typeof j.error === "string" && j.error) || "Облачният браузър върна грешка (HTTP " + res.status + ").", res.status);
    if (a.action === "reset") st.set(user, null);
    else if (typeof j.session === "string" && j.session.startsWith("v1.")) st.set(user, j.session);
    const { session: _drop, ...rest } = j;
    const shotOk = (s) => typeof s === "string" && (s.startsWith("data:image/jpeg;base64,") || s.startsWith("data:image/png;base64,"));
    if (typeof rest.shot === "string" && !shotOk(rest.shot)) delete rest.shot;
    if (rest.view && typeof rest.view.shot === "string" && !shotOk(rest.view.shot)) delete rest.view.shot;
    return { ok: true, ...rest };
  }

  /* „Сайтове с вход“ (§24.2): сървърът разчита пазената сесия и връща само домейните (без бисквитките) */
  async function connectorsPost(json) {
    try {
      const res = await session.authed({ url: SITE + "/api/voice?fn=connectors", method: "POST", json, timeoutMs: 20000 });
      const j = res.json || {};
      return res.ok && j.ok ? { ok: true, j } : fail(res.status === 401 ? "auth" : "http", (typeof j.error === "string" && j.error) || "Сървърът върна грешка (HTTP " + res.status + ").", res.ok ? undefined : res.status);
    } catch (e) {
      return e.code === "auth" ? fail("auth", "Сесията е изтекла – влезте отново.") : fail(e.code === "timeout" ? "timeout" : "network", "Няма връзка със сървъра.");
    }
  }
  async function sites() {
    const user = uid();
    if (!user) return fail("auth", "Влезте в Тед.");
    const blob = st.get(user);
    if (!blob) return { ok: true, sites: [], url: "" };
    const r = await connectorsPost({ action: "sites.list", session: blob });
    return r.ok ? { ok: true, sites: Array.isArray(r.j.sites) ? r.j.sites : [], url: typeof r.j.url === "string" ? r.j.url : "" } : r;
  }
  async function forget(domain) {
    const user = uid();
    if (!user) return fail("auth", "Влезте в Тед.");
    const blob = st.get(user);
    if (!blob) return { ok: true, sites: [] };
    const r = await connectorsPost({ action: "sites.forget", session: blob, domain: String(domain || "").slice(0, 253) });
    if (!r.ok) return r;
    // отвореният на сървъра раздел още държи старите бисквитки – затваря се, за да не ги запише обратно
    try { await session.authed({ url: SITE + "/api/voice?fn=browser", method: "POST", json: { action: "reset" }, timeoutMs: 15000 }); } catch { /* следващото отваряне пак ползва новата сесия */ }
    if (typeof r.j.session === "string" && r.j.session.startsWith("v1.")) st.set(user, r.j.session);
    return { ok: true, sites: Array.isArray(r.j.sites) ? r.j.sites : [], forgot: r.j.forgot };
  }
  return { call, sites, forget };
}
