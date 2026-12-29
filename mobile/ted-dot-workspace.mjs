/* Dot Stages 2–4 workspace: history, memory, tasks, lists, rules, activity, proactivity. */
const TABS = [
  ["chat", "Чат"],
  ["memory", "Памет"],
  ["tasks", "Задачи"],
  ["lists", "Описи"],
  ["rules", "Правила"],
  ["activity", "Активност"],
  ["proactivity", "Проактивност"]
];
const LEVELS = [["off", "Изкл."], ["low", "Ниска"], ["balanced", "Балансирана"], ["high", "Висока"]];
const SCHEDULES = [["daily", "Ежедневно"], ["weekly", "Седмично"], ["interval", "На интервал"], ["cron", "Cron"]];
const RULE_KINDS = [["always", "Винаги"], ["never", "Никога"], ["condition", "Условие"]];

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function isUuid(v) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ""));
}
export function dotApiId(agent) {
  if (!agent) return "";
  const cands = [agent.uuid, agent.dot_uuid, agent.dot_id, agent.id, agent.agent_id];
  return String(cands.find(isUuid) || cands.find(Boolean) || "");
}
function rowsOf(j, keys) {
  if (!j || typeof j !== "object") return [];
  for (const k of keys) if (Array.isArray(j[k])) return j[k];
  if (Array.isArray(j.data)) return j.data;
  return [];
}
function textOf(m) {
  return String((m && (m.text || m.content || m.message || m.body || m.fact || m.title)) || "");
}
export function mapHistoryMessages(j) {
  return rowsOf(j, ["messages", "items", "history", "rows"]).map((m) => {
    const role = String((m && (m.role || m.author || m.sender)) || "").toLowerCase();
    const mine = role === "user" || role === "u" || role === "human";
    return {
      id: m.id || m.message_id || "",
      role: mine ? "u" : "a",
      text: textOf(m),
      at: Date.parse(m.created_at || m.at || m.timestamp) || Date.now()
    };
  }).filter((m) => m.text);
}

export function dotApi(token, method, path, payload, query) {
  return token().then((tk) => fetch("/api/assistant", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (tk || "") },
    body: JSON.stringify({ action: "dot_api", method, path, payload: payload || {}, query: query || {} })
  })).then(async (r) => {
    const j = await r.json().catch(() => ({ ok: false }));
    if (!j || typeof j !== "object") return {ok:false};
    if (!r.ok) j.ok = false;
    j._http = r.status;
    return j;
  }).catch(() => ({ ok: false, error: "Няма връзка с Onyx 7.3." }));
}

function sheetHtml(title, inner) {
  return '<div class="nda-dot-work" data-dot-work>' +
    '<header class="nda-dot-work-head"><b>' + esc(title) + "</b></header>" +
    '<div class="nda-dot-work-body">' + inner + "</div></div>";
}
function failed(root, result, replace = false) {
  if (result && result.ok !== false) return false;
  const message = result?.error || result?.detail;
  const note = document.createElement("p");
  note.className = "nda-dot-note";
  note.setAttribute("role","alert");
  note.textContent = typeof message === "string" && /[а-я]/i.test(message) ? message : "Връзката с DOT не успя. Проверете състоянието преди нов опит.";
  if (replace) root.replaceChildren(note);
  else { root.querySelector('[role="alert"]')?.remove(); root.prepend(note); }
  return true;
}
function empty(msg) { return '<p class="nda-dot-empty">' + esc(msg) + "</p>"; }
function btn(label, attr) { return '<button type="button" class="nda-dot-work-btn" ' + attr + ">" + esc(label) + "</button>"; }

export function workspaceTabsHtml(active) {
  return '<nav class="nda-dot-tabs" data-dot-tabs role="tablist">' + TABS.map(([id, label]) =>
    '<button type="button" role="tab" class="nda-dot-tab' + (id === active ? " on" : "") + '" data-dot-tab="' + id + '" aria-selected="' + (id === active ? "true" : "false") + '">' + label + "</button>"
  ).join("") + "</nav>";
}

export async function loadDotHistory(token, agent, beforeId) {
  const id = dotApiId(agent);
  if (!id) return { ok: false, messages: [] };
  const query = { limit: 50 };
  if (beforeId) query.before_id = beforeId;
  const j = await dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/history", {}, query);
  return {
    ok: j && j.ok !== false,
    messages: mapHistoryMessages(j),
    has_more: !!(j && (j.has_more === true || j.hasMore === true)),
    next_cursor: (j && (j.next_cursor || j.nextCursor || j.before_id)) || "",
    raw: j
  };
}

async function paintMemory(host, token, agent) {
  const id = dotApiId(agent);
  host.innerHTML = sheetHtml("Памет", '<p class="nda-dot-empty">Зареждане…</p>');
  const body = host.querySelector(".nda-dot-work-body");
  const [mem, statsHint] = await Promise.all([
    dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/memory"),
    Promise.resolve(null)
  ]);
  void statsHint;
  if (failed(body, mem, true)) return;
  const facts = rowsOf(mem, ["facts", "items", "memories", "memory"]);
  const stats = mem.stats || mem;
  body.innerHTML =
    '<div class="nda-dot-stats" data-mem-stats>' +
    "<span>Съобщения <b>" + esc(stats.total_messages ?? stats.messages ?? 0) + "</b></span>" +
    "<span>Факти <b>" + esc(stats.total_facts ?? facts.length) + "</b></span>" +
    "<span>Резюмета <b>" + esc(stats.total_summaries ?? stats.summaries ?? 0) + "</b></span></div>" +
    '<form class="nda-dot-form" data-mem-search><input name="q" placeholder="Търси в паметта и историята" aria-label="Търси в паметта"><button type="submit">Търси</button></form>' +
    '<form class="nda-dot-form nda-dot-form-col" data-mem-add>' +
    '<input name="fact" placeholder="Нов факт" aria-label="Нов факт" required>' +
    '<select name="category" aria-label="Категория"><option value="fact">Факт</option><option value="preference">Предпочитание</option><option value="decision">Решение</option><option value="person">Човек</option><option value="task_context">Задача</option></select>' +
    '<label class="nda-dot-check"><input type="checkbox" name="pinned"> Закачи</label>' +
    '<button type="submit">Добави факт</button></form>' +
    '<div data-mem-hits></div><div data-mem-list>' +
    (facts.map(factCard).join("") || empty("Няма записани факти.")) + "</div>";
  body.querySelector("[data-mem-add]").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (failed(body, await dotApi(token, "POST", "/api/dot/" + encodeURIComponent(id) + "/memory", {
      fact: f.fact.value, text: f.fact.value, content: f.fact.value,
      category: f.category.value || "fact", pinned: !!f.pinned.checked, pin: !!f.pinned.checked
    }))) return;
    paintMemory(host, token, agent);
  };
  body.querySelector("[data-mem-search]").onsubmit = async (e) => {
    e.preventDefault();
    const q = e.target.q.value.trim();
    const hits = body.querySelector("[data-mem-hits]");
    if (!q) { hits.innerHTML = ""; return; }
    const j = await dotApi(token, "POST", "/api/dot/" + encodeURIComponent(id) + "/memory/search", { query: q, q });
    if (failed(hits, j, true)) return;
    const rows = rowsOf(j, ["results", "hits", "items", "facts", "messages"]);
    hits.innerHTML = "<h3>Резултати</h3>" + (rows.map((r) => '<article class="nda-dot-card"><p>' + esc(textOf(r) || r.snippet || r.title) + "</p></article>").join("") || empty("Няма съвпадения."));
  };
  body.querySelector("[data-mem-list]").onclick = async (e) => {
    const card = e.target.closest("[data-fact-id]");
    if (!card) return;
    const fid = card.getAttribute("data-fact-id");
    if (e.target.closest("[data-pin]")) {
      const pinned = card.getAttribute("data-pinned") !== "1";
      if (failed(body, await dotApi(token, "PATCH", "/api/dot/" + encodeURIComponent(id) + "/memory/" + encodeURIComponent(fid), { pinned, pin: pinned }))) return;
      paintMemory(host, token, agent);
    } else if (e.target.closest("[data-edit]")) {
      const next = prompt("Редакция на факта", card.querySelector("p").textContent || "");
      if (next == null) return;
      if (failed(body, await dotApi(token, "PATCH", "/api/dot/" + encodeURIComponent(id) + "/memory/" + encodeURIComponent(fid), { fact: next, text: next, content: next }))) return;
      paintMemory(host, token, agent);
    } else if (e.target.closest("[data-del]")) {
      if (failed(body, await dotApi(token, "DELETE", "/api/dot/" + encodeURIComponent(id) + "/memory/" + encodeURIComponent(fid)))) return;
      paintMemory(host, token, agent);
    }
  };
}
function factCard(f) {
  const id = f.id || f.fact_id;
  const pinned = f.pinned === true || f.pin === true;
  return '<article class="nda-dot-card" data-fact-id="' + esc(id) + '" data-pinned="' + (pinned ? "1" : "0") + '">' +
    "<small>" + esc(f.category || "общо") + (pinned ? " · закачен" : "") + "</small>" +
    "<p>" + esc(textOf(f)) + "</p>" +
    '<div class="nda-dot-card-actions">' + btn(pinned ? "Откачи" : "Закачи", "data-pin") + btn("Редакция", "data-edit") + btn("Изтрий", "data-del") + "</div></article>";
}

async function paintTasks(host, token, agent) {
  const id = dotApiId(agent);
  host.innerHTML = sheetHtml("Задачи", '<p class="nda-dot-empty">Зареждане…</p>');
  const body = host.querySelector(".nda-dot-work-body");
  const j = await dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/tasks");
  if (failed(body, j, true)) return;
  const tasks = rowsOf(j, ["tasks", "items"]);
  body.innerHTML = btn("Нова задача", 'data-task-new') + '<div data-task-list>' + (tasks.map(taskCard).join("") || empty("Няма самостоятелни задачи.")) + "</div>";
  body.querySelector("[data-task-new]").onclick = () => openTaskModal(host, token, agent, null);
  body.querySelector("[data-task-list]").onclick = async (e) => {
    const card = e.target.closest("[data-task-id]");
    if (!card) return;
    const tid = card.getAttribute("data-task-id");
    const task = tasks.find((t) => String(t.id || t.task_id) === tid);
    if (e.target.closest("[data-run]")) {
      const out = card.querySelector("[data-run-out]");
      out.hidden = false;
      out.textContent = "Изпълнява се…";
      const button = e.target.closest("[data-run]");
      button.disabled = true;
      const run = await dotApi(token, "POST", "/api/dot/" + encodeURIComponent(id) + "/tasks/" + encodeURIComponent(tid) + "/run", {});
      button.disabled = false;
      if (failed(out, run, true)) return;
      const status = run.run?.status || run.status;
      if (status) card.querySelector(".nda-dot-badge").textContent = taskStatus(status);
      if (status === "running" || status === "queued") {
        out.textContent = "Задачата е приета. Проверете резултата в „История“.";
        return;
      }
      const verdict = run.run?.criteria_met ?? run.criteria_met;
      const met = verdict === true || verdict?.met === true;
      const output = run.output || run.result || run.text || (run.run && (run.run.result_text || run.run.error || run.run.output || run.run.result)) || run.error || "Няма потвърден резултат.";
      out.innerHTML = '<span class="nda-dot-badge ' + (met ? "ok" : "no") + '">' + (met ? "Критериите са изпълнени" : "Критериите не са изпълнени") + "</span><pre>" + esc(typeof output === "string" ? output : JSON.stringify(output, null, 2)) + "</pre>";
    } else if (e.target.closest("[data-edit]")) {
      openTaskModal(host, token, agent, task);
    } else if (e.target.closest("[data-del]")) {
      if (failed(body, await dotApi(token, "DELETE", "/api/dot/" + encodeURIComponent(id) + "/tasks/" + encodeURIComponent(tid)))) return;
      paintTasks(host, token, agent);
    } else if (e.target.closest("[data-runs]")) {
      const box = card.querySelector("[data-run-hist]");
      const runs = await dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/tasks/" + encodeURIComponent(tid) + "/runs");
      box.hidden = false;
      if (failed(box, runs, true)) return;
      const rows = rowsOf(runs, ["runs", "items", "history"]);
      box.innerHTML = rows.map(r => {
        const verdict = r.criteria_met?.met ?? r.criteria_met;
        const note = typeof verdict === "boolean" ? (verdict ? " · Критериите са изпълнени" : " · Критериите не са изпълнени") : "";
        return '<div class="nda-dot-run"><b>' + esc(taskStatus(r.status || r.state)) + "</b>" + note +
          "<pre>" + esc(r.result_text || r.error || r.output || r.result || r.text || "") + "</pre></div>";
      }).join("") || empty("Няма предишни изпълнения.");
    }
  };
}
function taskStatus(status) {
  return ({ok:"Готово", succeeded:"Изпълнена", running:"Изпълнява се", queued:"Изчаква", failed:"Неуспешна",
    cancelled:"Спряна", canceled:"Спряна"})[status] || status || "Няма данни";
}
function taskCard(t) {
  const id = t.id || t.task_id;
  const last = t.latest_run || t.last_run || t.lastRun || {};
  const status = last.status || t.last_status || (t.enabled === false ? "изкл." : "предстои");
  return '<article class="nda-dot-card" data-task-id="' + esc(id) + '">' +
    "<b>" + esc(t.title || t.name || "Задача") + "</b>" +
    "<small>" + esc(scheduleLabel(t)) + " · " + esc(t.enabled === false ? "изключена" : "включена") + "</small>" +
    "<p>" + esc(t.criteria || t.success_criteria || t.acceptance || "") + "</p>" +
    '<span class="nda-dot-badge">' + esc(taskStatus(status)) + "</span>" +
    '<div class="nda-dot-card-actions">' + btn("Изпълни сега", "data-run") + btn("История", "data-runs") + btn("Редакция", "data-edit") + btn("Изтрий", "data-del") + "</div>" +
    '<div data-run-out hidden></div><div data-run-hist hidden></div></article>';
}
function scheduleLabel(t) {
  const kind = t.schedule_type || t.schedule_kind || t.schedule || t.cadence || "daily";
  const hit = SCHEDULES.find((s) => s[0] === kind);
  const extra = t.schedule_expr || t.cron || t.interval || t.time || "";
  return (hit ? hit[1] : kind) + (extra ? " · " + extra : "") + " · Europe/Sofia";
}
function openTaskModal(host, token, agent, task) {
  let box = host.querySelector("[data-task-modal]");
  if (!box) {
    box = document.createElement("div");
    box.className = "nda-dot-modal";
    box.setAttribute("data-task-modal", "1");
    host.appendChild(box);
  }
  const t = task || {};
  box.hidden = false;
  box.innerHTML = '<form class="nda-dot-modal-card" data-task-form>' +
    "<h3>" + (task ? "Редакция на задача" : "Нова задача") + "</h3>" +
    '<label>Заглавие<input name="title" required value="' + esc(t.title || "") + '"></label>' +
    '<label>Критерии за изпълнение<textarea name="criteria" rows="3" required>' + esc(t.criteria || t.success_criteria || "") + "</textarea></label>" +
    '<label>График<select name="schedule">' + SCHEDULES.map(([v, l]) => '<option value="' + v + '"' + ((t.schedule_type || t.schedule_kind || t.schedule) === v ? " selected" : "") + ">" + l + "</option>").join("") + "</select></label>" +
    '<label>Час / интервал / Cron<input name="when" value="' + esc(t.schedule_expr || t.cron || t.interval || t.time || "09:00") + '"></label>' +
    '<label class="nda-dot-check"><input type="checkbox" name="enabled"' + (t.enabled === false ? "" : " checked") + "> Включена</label>" +
    '<p class="nda-dot-note">Часова зона: Europe/Sofia</p>' +
    '<button type="submit">Запази</button><button type="button" data-close>Затвори</button></form>';
  box.querySelector("[data-close]").onclick = () => { box.hidden = true; };
  const form = box.querySelector("[data-task-form]");
  form.schedule.onchange = () => {
    form.when.value = {daily:"09:00", weekly:"mon 09:00", interval:"every:1h", cron:"0 9 * * *"}[form.schedule.value];
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const payload = {
      title: f.elements.title.value.trim(), criteria: f.criteria.value.trim(),
      schedule_type: f.schedule.value, schedule_expr: f.when.value.trim(),
      timezone: t.timezone || "Europe/Sofia", enabled: !!f.enabled.checked
    };
    const path = "/api/dot/" + encodeURIComponent(dotApiId(agent)) + "/tasks";
    const submit = f.querySelector("[type=submit]");
    if (submit.disabled) return;
    submit.disabled = true;
    const saved = await dotApi(token, task ? "PATCH" : "POST", task ? path + "/" + encodeURIComponent(task.id || task.task_id) : path, payload);
    submit.disabled = false;
    if (failed(f, saved)) return;
    box.hidden = true;
    paintTasks(host, token, agent);
  };
}

async function paintLists(host, token, agent) {
  const id = dotApiId(agent);
  host.innerHTML = sheetHtml("Описи", '<p class="nda-dot-empty">Зареждане…</p>');
  const body = host.querySelector(".nda-dot-work-body");
  const j = await dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/lists");
  if (failed(body, j, true)) return;
  const lists = rowsOf(j, ["lists", "items"]);
  body.innerHTML = '<form class="nda-dot-form" data-list-add><input name="title" placeholder="Нов опис" required><button type="submit">Създай</button></form>' +
    '<div data-lists>' + (lists.map((l) => listCard(l)).join("") || empty("Няма описи.")) + "</div>";
  for (const list of lists) {
    const lid = list.id || list.list_id;
    const itemsJ = Array.isArray(list.items) ? { items: list.items } : await dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/lists/" + encodeURIComponent(lid) + "/items");
    const items = rowsOf(itemsJ, ["items", "entries"]);
    const card = body.querySelector('[data-list-id="' + CSS.escape(String(lid)) + '"] [data-items]');
    if (card) card.innerHTML = items.map(itemRow).join("") || empty("Празен опис.");
  }
  body.querySelector("[data-list-add]").onsubmit = async (e) => {
    e.preventDefault();
    if (failed(body, await dotApi(token, "POST", "/api/dot/" + encodeURIComponent(id) + "/lists", { title: e.target.elements.title.value }))) return;
    paintLists(host, token, agent);
  };
  body.querySelector("[data-lists]").onclick = async (e) => {
    const listEl = e.target.closest("[data-list-id]");
    if (!listEl) return;
    const lid = listEl.getAttribute("data-list-id");
    if (e.target.closest("[data-del-list]")) {
      if (failed(body, await dotApi(token, "DELETE", "/api/dot/" + encodeURIComponent(id) + "/lists/" + encodeURIComponent(lid)))) return;
      paintLists(host, token, agent);
      return;
    }
    const itemEl = e.target.closest("[data-item-id]");
    if (itemEl && e.target.matches("input[type=checkbox]")) {
      const iid = itemEl.getAttribute("data-item-id");
      const checked = itemEl.getAttribute("data-checked") !== "1";
      const input = e.target;
      input.disabled = true;
      if (failed(body, await dotApi(token, "PATCH", "/api/dot/" + encodeURIComponent(id) + "/lists/" + encodeURIComponent(lid) + "/items/" + encodeURIComponent(iid), { checked }))) {
        input.checked = !checked;
        input.disabled = false;
        return;
      }
      paintLists(host, token, agent);
    }
  };
  body.querySelectorAll("[data-item-add]").forEach((form) => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const lid = form.getAttribute("data-item-add");
      if (failed(body, await dotApi(token, "POST", "/api/dot/" + encodeURIComponent(id) + "/lists/" + encodeURIComponent(lid) + "/items", {
        title: form.elements.title.value, text: form.elements.title.value, priority: Number(form.priority.value), notes: form.notes.value
      }))) return;
      paintLists(host, token, agent);
    };
  });
}
function listCard(l) {
  const id = l.id || l.list_id;
  return '<article class="nda-dot-card" data-list-id="' + esc(id) + '"><header><b>' + esc(l.title || l.name || "Опис") + "</b>" + btn("Изтрий", "data-del-list") + "</header>" +
    '<div data-items></div>' +
    '<form class="nda-dot-form nda-dot-form-col" data-item-add="' + esc(id) + '">' +
    '<input name="title" placeholder="Нов ред" required>' +
    '<select name="priority"><option value="1">Обичаен</option><option value="2">Висок</option><option value="0">Нисък</option></select>' +
    '<input name="notes" placeholder="Бележка">' +
    '<button type="submit">Добави ред</button></form></article>';
}
function itemRow(it) {
  const id = it.id || it.item_id;
  const checked = it.checked === true || it.done === true || it.completed === true;
  return '<label class="nda-dot-item' + (checked ? " on" : "") + '" data-item-id="' + esc(id) + '" data-checked="' + (checked ? "1" : "0") + '" data-toggle>' +
    '<input type="checkbox"' + (checked ? " checked" : "") + "> <span>" + esc(it.title || it.text || it.name) + "</span>" +
    "<small>" + esc(it.priority || "") + (it.notes ? " · " + it.notes : "") + "</small></label>";
}

async function paintRules(host, token, agent) {
  const id = dotApiId(agent);
  host.innerHTML = sheetHtml("Инструкции и Правила", '<p class="nda-dot-empty">Зареждане…</p>');
  const body = host.querySelector(".nda-dot-work-body");
  const [ins, rulesJ] = await Promise.all([
    dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/instructions"),
    dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/rules")
  ]);
  if (failed(body, ins, true)) return;
  const text = ins.instructions_text ?? (ins.instructions || ins.text || ins.content || ins.prompt || "");
  if (failed(body, rulesJ, true)) return;
  const rules = rowsOf(rulesJ, ["rules", "items"]);
  body.innerHTML =
    '<form class="nda-dot-form nda-dot-form-col" data-ins-form><label>Инструкции<textarea name="instructions" rows="5">' + esc(text) + "</textarea></label><button type=\"submit\">Запази инструкциите</button></form>" +
    '<form class="nda-dot-form nda-dot-form-col" data-rule-add>' +
    '<select name="kind">' + RULE_KINDS.map(([v, l]) => '<option value="' + v + '">' + l + "</option>").join("") + "</select>" +
    '<input name="text" placeholder="Правило" required>' +
    '<input name="condition" placeholder="Условие (по избор)">' +
    '<input name="priority" type="number" min="1" max="99" value="1">' +
    '<label class="nda-dot-check"><input type="checkbox" name="enabled" checked> Включено</label>' +
    '<button type="submit">Добави правило</button></form>' +
    '<div data-rule-list>' + (rules.map(ruleCard).join("") || empty("Няма правила.")) + "</div>";
  body.querySelector("[data-ins-form]").onsubmit = async (e) => {
    e.preventDefault();
    if (failed(body, await dotApi(token, "PUT", "/api/dot/" + encodeURIComponent(id) + "/instructions", { instructions_text: e.target.instructions.value, language:ins.language || "bg", tone:ins.tone || "" }))) return;
    paintRules(host, token, agent);
  };
  body.querySelector("[data-rule-add]").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (failed(body, await dotApi(token, "POST", "/api/dot/" + encodeURIComponent(id) + "/rules", {
      rule_type: f.kind.value, rule_text: (f.kind.value === "condition" && f.condition.value ? "Ако " + f.condition.value + ": " : "") + f.text.value,
      priority: Number(f.priority.value) || 1, enabled: !!f.enabled.checked
    }))) return;
    paintRules(host, token, agent);
  };
  body.querySelector("[data-rule-list]").onclick = async (e) => {
    const card = e.target.closest("[data-rule-id]");
    if (!card) return;
    const rid = card.getAttribute("data-rule-id");
    if (e.target.closest("[data-toggle]")) {
      const enabled = card.getAttribute("data-enabled") !== "1";
      if (failed(body, await dotApi(token, "PATCH", "/api/dot/" + encodeURIComponent(id) + "/rules/" + encodeURIComponent(rid), { enabled }))) return;
      paintRules(host, token, agent);
    } else if (e.target.closest("[data-del]")) {
      if (failed(body, await dotApi(token, "DELETE", "/api/dot/" + encodeURIComponent(id) + "/rules/" + encodeURIComponent(rid)))) return;
      paintRules(host, token, agent);
    }
  };
}
function ruleCard(r) {
  const id = r.id || r.rule_id;
  const kind = RULE_KINDS.find((k) => k[0] === (r.rule_type || r.kind || r.type)) || RULE_KINDS[0];
  const enabled = r.enabled !== false;
  return '<article class="nda-dot-card" data-rule-id="' + esc(id) + '" data-enabled="' + (enabled ? "1" : "0") + '">' +
    "<small>" + esc(kind[1]) + " · приоритет " + esc(r.priority || 1) + (enabled ? "" : " · изкл.") + "</small>" +
    "<p>" + esc(r.rule_text || r.text || r.rule || r.content) + "</p>" +
    (r.condition ? "<small>" + esc(r.condition) + "</small>" : "") +
    '<div class="nda-dot-card-actions">' + btn(enabled ? "Изключи" : "Включи", "data-toggle") + btn("Изтрий", "data-del") + "</div></article>";
}

async function paintActivity(host, token, agent, all) {
  host.innerHTML = sheetHtml(all ? "Активност на всички DOT" : "Активност", '<p class="nda-dot-empty">Зареждане…</p>');
  const body = host.querySelector(".nda-dot-work-body");
  const path = all ? "/api/dot/activity/all" : "/api/dot/" + encodeURIComponent(dotApiId(agent)) + "/activity";
  const j = await dotApi(token, "GET", path);
  if (failed(body, j, true)) return;
  const rows = rowsOf(j, ["activity", "items", "events", "feed"]);
  const unread = Number(j.unread || j.unread_count || rows.filter((r) => r.read !== true && !r.read_at && r.unread !== false).length) || 0;
  body.innerHTML = '<div class="nda-dot-stats"><span>Непрочетени <b data-unread>' + unread + "</b></span></div>" +
    (all ? "" : btn("Отбележи като прочетени", "data-mark-read")) +
    '<div data-feed>' + (rows.map(activityCard).join("") || empty("Няма активност.")) + "</div>";
  const mark = body.querySelector("[data-mark-read]");
  if (mark) mark.onclick = async () => {
    if (failed(body, await dotApi(token, "POST", "/api/dot/" + encodeURIComponent(dotApiId(agent)) + "/activity/mark-read", {}))) return;
    paintActivity(host, token, agent, all);
  };
}
function activityCard(r) {
  return '<article class="nda-dot-card' + (r.read === true || r.read_at || r.unread === false ? "" : " unread") + '"><small>' + esc(r.dot_name || r.agent_name || r.event_type || r.kind || r.type || "събитие") + "</small><p>" + esc([r.title, r.summary].filter(Boolean).join(" · ") || textOf(r)) + "</p></article>";
}

async function paintProactivity(host, token, agent) {
  const id = dotApiId(agent);
  host.innerHTML = sheetHtml("Проактивност", '<p class="nda-dot-empty">Зареждане…</p>');
  const body = host.querySelector(".nda-dot-work-body");
  const response = await dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/proactivity");
  if (failed(body, response, true)) return;
  const j = response.prefs || response;
  const level = j.proactivity_level || j.level || j.proactivity || "balanced";
  const quiet = j.quiet_hours || {};
  body.innerHTML = '<form class="nda-dot-form nda-dot-form-col" data-pro-form>' +
    '<label>Ниво<select name="level">' + LEVELS.map(([v, l]) => '<option value="' + v + '"' + (level === v ? " selected" : "") + ">" + l + "</option>").join("") + "</select></label>" +
    '<label>Тихи часове от<input name="quiet_start" type="time" value="' + esc(j.quiet_hours_start || quiet.start || j.quiet_start || "22:00") + '"></label>' +
    '<label>до<input name="quiet_end" type="time" value="' + esc(j.quiet_hours_end || quiet.end || j.quiet_end || "08:00") + '"></label>' +
    '<p class="nda-dot-note">Europe/Sofia</p>' +
    '<label class="nda-dot-check"><input type="checkbox" name="alert_tasks"' + ((j.allow_task_alerts ?? j.alert_tasks) === false ? "" : " checked") + "> Известия за задачи</label>" +
    '<label class="nda-dot-check"><input type="checkbox" name="alert_handoffs"' + ((j.allow_handoff_alerts ?? j.alert_handoffs) === false ? "" : " checked") + "> Известия за предавания</label>" +
    '<label class="nda-dot-check"><input type="checkbox" name="alert_suggestions"' + ((j.allow_suggestions ?? j.alert_suggestions) === false ? "" : " checked") + "> Известия за предложения</label>" +
    '<label>Дневен лимит<input name="daily_cap" type="number" min="0" max="50" value="' + esc(j.daily_cap ?? j.cap ?? 5) + '"></label>' +
    '<button type="submit">Запази</button></form>' +
    btn("Провери сега", "data-pro-check") +
    '<div data-pro-out></div>';
  body.querySelector("[data-pro-form]").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (failed(body, await dotApi(token, "PUT", "/api/dot/" + encodeURIComponent(id) + "/proactivity", {
      proactivity_level: f.level.value,
      quiet_hours_start: f.quiet_start.value, quiet_hours_end: f.quiet_end.value, timezone: j.timezone || "Europe/Sofia",
      allow_task_alerts: !!f.alert_tasks.checked, allow_handoff_alerts: !!f.alert_handoffs.checked, allow_suggestions: !!f.alert_suggestions.checked,
      daily_cap: Number(f.daily_cap.value) || 0
    }))) return;
    paintProactivity(host, token, agent);
  };
  body.querySelector("[data-pro-check]").onclick = async () => {
    const out = body.querySelector("[data-pro-out]");
    out.textContent = "Проверка…";
    const r = await dotApi(token, "POST", "/api/dot/" + encodeURIComponent(id) + "/proactivity/check", {});
    if (failed(out, r, true)) return;
    out.innerHTML = '<article class="nda-dot-card"><p>' + esc(r.summary || r.text || r.message || "Проверката завърши.") + "</p></article>";
  };
}

export async function showWorkspaceTab(win, token, agent, tab) {
  const page = win.querySelector(".nda-dot-sapphire");
  if (!page) return;
  page.querySelectorAll("[data-dot-tab]").forEach((b) => {
    const on = b.getAttribute("data-dot-tab") === tab;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  const chatBits = page.querySelectorAll("[data-dot-panel], [data-dot-composer], [data-dot-more]");
  // Detach the prior tab. A delayed write or refresh must never repaint a newer tab.
  page.querySelector("[data-dot-workspace]")?.remove();
  const host = document.createElement("div");
  host.className = "nda-dot-workspace";
  host.setAttribute("data-dot-workspace", "1");
  page.insertBefore(host, page.querySelector("[data-dot-composer]"));
  const chat = tab === "chat";
  chatBits.forEach((el) => { el.hidden = !chat; });
  host.hidden = chat;
  if (chat) return;
  if (tab === "memory") return paintMemory(host, token, agent);
  if (tab === "tasks") return paintTasks(host, token, agent);
  if (tab === "lists") return paintLists(host, token, agent);
  if (tab === "rules") return paintRules(host, token, agent);
  if (tab === "activity") return paintActivity(host, token, agent, false);
  if (tab === "proactivity") return paintProactivity(host, token, agent);
}

export function bindWorkspaceTabs(win, token, agent) {
  const nav = win.querySelector("[data-dot-tabs]");
  if (!nav || nav._bound) return;
  nav._bound = true;
  // Dismissing a phone keyboard can move the tabs between pointerdown and up.
  nav.addEventListener("pointerdown", e => {
    const button = e.target.closest("[data-dot-tab]");
    if (button && e.isPrimary && e.button === 0 && button.hasPointerCapture?.(e.pointerId) === false && e.isTrusted)
      button.setPointerCapture(e.pointerId);
  });
  nav.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dot-tab]");
    if (!b) return;
    showWorkspaceTab(win, token, agent, b.getAttribute("data-dot-tab"));
    const navRect = nav.getBoundingClientRect();
    const tabRect = b.getBoundingClientRect();
    if (tabRect.left < navRect.left + 8 || tabRect.right > navRect.right - 8) {
      b.scrollIntoView({ inline: "nearest", block: "nearest" });
    }
    const page = win.querySelector(".nda-page");
    if (page) page.scrollLeft = 0;
    win.scrollLeft = 0;
  });
}

export async function refreshHubActivityBadge(win, token) {
  const j = await dotApi(token, "GET", "/api/dot/activity/all");
  const rows = rowsOf(j, ["activity", "items", "events", "feed"]);
  const unread = Number(j.unread || j.unread_count || rows.filter((r) => r.read !== true && !r.read_at && r.unread !== false).length) || 0;
  win._dotUnread = unread;
  const badge = win.querySelector("[data-dot-unread]");
  if (badge) {
    badge.hidden = !unread;
    badge.textContent = unread > 99 ? "99+" : String(unread);
  }
  return unread;
}

export async function showHubActivity(win, token) {
  const page = win.querySelector(".nda-page") || win;
  let host = page.querySelector("[data-hub-activity]");
  if (!host) {
    host = document.createElement("div");
    host.className = "nda-dot-workspace nda-dot-hub-activity";
    host.setAttribute("data-hub-activity", "1");
    page.appendChild(host);
  }
  host.hidden = false;
  await paintActivity(host, token, null, true);
}
