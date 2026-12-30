/* DOT Task History sheet + Напредък timeline. Live data via /api/assistant action=dot_api. */
import { dotApi, dotApiId } from "/mobile/ted-dot-workspace.mjs?v=27chatgpt27-lg53";

const STATUS = {
  attention: { id: "attention", label: "Изисква внимание", cls: "attention" },
  progress: { id: "progress", label: "В процес", cls: "progress" },
  done: { id: "done", label: "Готово", cls: "done" },
  planned: { id: "planned", label: "Планирана", cls: "planned" }
};

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function rowsOf(j, keys) {
  if (!j || typeof j !== "object") return [];
  for (const k of keys) if (Array.isArray(j[k])) return j[k];
  if (Array.isArray(j.data)) return j.data;
  return [];
}
function textOf(row) {
  return String((row && (row.text || row.content || row.message || row.body || row.summary || row.title || row.result_text || row.output || row.result)) || "");
}
function atOf(row) {
  const raw = row && (row.updated_at || row.created_at || row.at || row.timestamp || row.ran_at || row.finished_at || row.started_at);
  const n = Date.parse(raw);
  return Number.isFinite(n) ? n : 0;
}
function stampList(at) {
  const d = new Date(at || Date.now());
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return dd + "." + mm + ", " + hh + ":" + mi;
}
function stampStep(at) {
  const d = new Date(at || Date.now());
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return dd + "." + mm + " · " + hh + ":" + mi;
}
function clip(s, n) {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}
function verdictMet(v) {
  if (v === true || v?.met === true) return true;
  if (v === false || v?.met === false) return false;
  return null;
}

export function classifyStatus(task, lastRun) {
  const run = lastRun || task?.latest_run || task?.last_run || task?.lastRun || {};
  const raw = String(run.status || task?.last_status || task?.status || task?.state || "").toLowerCase();
  const met = verdictMet(run.criteria_met ?? task?.criteria_met);
  if (task?.needs_attention === true || task?.attention === true) return STATUS.attention;
  if (/fail|error|cancel|attention|blocked|reject/.test(raw) || met === false) return STATUS.attention;
  if (/run|progress|queue|working|pending_run|started/.test(raw)) return STATUS.progress;
  if (/ok|succeed|done|complete|готов|finished/.test(raw) || met === true) return STATUS.done;
  if (task?.enabled === false) return STATUS.planned;
  if (!raw || /plan|sched|idle|wait|предстои|изкл/.test(raw)) return STATUS.planned;
  return STATUS.planned;
}

function iconFor(title, kind) {
  const t = String(title || "").toLowerCase();
  if (kind === "activity") return "◉";
  if (/къщ|имот|обяв|наем|продаж/.test(t)) return "⌂";
  if (/провер|отчет|преглед/.test(t)) return "▣";
  if (/видео|клип|филм/.test(t)) return "▶";
  return "◆";
}

function taskTitle(t) {
  return String(t.title || t.name || t.summary || "Задача");
}
function taskSummary(t, lastRun) {
  const run = lastRun || t.latest_run || t.last_run || {};
  return clip(run.result_text || run.error || run.output || run.result || t.last_result || t.summary || t.criteria || t.success_criteria || t.description || "", 88);
}

function sheetRoot(win) {
  let box = win.querySelector("[data-dot-tasksheet]");
  if (!box) {
    box = document.createElement("div");
    box.className = "nda-dot-tasksheet";
    box.setAttribute("data-dot-tasksheet", "1");
    box.setAttribute("data-ted-modal", "1");
    box.hidden = true;
    win.appendChild(box);
  }
  return box;
}

function closeSheet(win) {
  const box = win.querySelector("[data-dot-tasksheet]");
  if (box) box.hidden = true;
  win._dotTaskOpen = null;
}

function glassBtn(attr, label, glyph) {
  return '<button type="button" class="nda-dot-glass-btn nda-dot-task-glass" ' + attr + ' aria-label="' + esc(label) + '">' + glyph + "</button>";
}

async function loadBundle(token, agent) {
  const id = dotApiId(agent);
  if (!id) return { ok: false, error: "Липсва идентификатор на DOT.", items: [] };
  const [tasksJ, activityJ, historyJ] = await Promise.all([
    dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/tasks"),
    dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/activity"),
    dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/history", {}, { limit: 50 })
  ]);
  const tasks = rowsOf(tasksJ, ["tasks", "items"]);
  const activity = rowsOf(activityJ, ["activity", "items", "events", "feed"]);
  const history = rowsOf(historyJ, ["messages", "items", "history", "rows"]);
  const runsByTask = {};
  await Promise.all(tasks.slice(0, 16).map(async (task) => {
    const tid = String(task.id || task.task_id || "");
    if (!tid) return;
    const runsJ = await dotApi(token, "GET", "/api/dot/" + encodeURIComponent(id) + "/tasks/" + encodeURIComponent(tid) + "/runs");
    runsByTask[tid] = rowsOf(runsJ, ["runs", "items", "history"]);
  }));
  const items = [];
  tasks.forEach((task) => {
    const tid = String(task.id || task.task_id || "");
    const runs = (runsByTask[tid] || []).slice().sort((a, b) => atOf(b) - atOf(a));
    const last = runs[0] || task.latest_run || task.last_run || {};
    const status = classifyStatus(task, last);
    const at = atOf(last) || atOf(task) || Date.now();
    items.push({
      kind: "task",
      id: tid,
      title: taskTitle(task),
      status,
      at,
      summary: taskSummary(task, last),
      task,
      runs,
      icon: iconFor(taskTitle(task), "task")
    });
  });
  activity.forEach((ev) => {
    const title = ev.title || ev.summary || textOf(ev) || "Активност";
    const status = classifyStatus(ev, ev);
    items.push({
      kind: "activity",
      id: "act-" + String(ev.id || ev.event_id || title + atOf(ev)),
      title: clip(title, 80),
      status: ev.read === false || ev.unread === true ? STATUS.attention : status,
      at: atOf(ev) || Date.now(),
      summary: clip(ev.summary || textOf(ev), 88),
      event: ev,
      runs: [],
      icon: iconFor(title, "activity")
    });
  });
  history.slice(0, 24).forEach((msg) => {
    const text = textOf(msg);
    if (!text) return;
    const role = String(msg.role || msg.author || msg.sender || "").toLowerCase();
    const mine = role === "user" || role === "u" || role === "human";
    items.push({
      kind: "history",
      id: "hist-" + String(msg.id || msg.message_id || clip(text, 24) + atOf(msg)),
      title: clip(text, 80),
      status: mine ? STATUS.progress : STATUS.done,
      at: atOf(msg) || Date.now(),
      summary: clip(text, 88),
      message: msg,
      runs: [],
      icon: mine ? "↩" : "◉"
    });
  });
  items.sort((a, b) => (b.at || 0) - (a.at || 0));
  const failed = [tasksJ, activityJ, historyJ].find((j) => j && j.ok === false);
  return {
    ok: !failed || items.length > 0,
    error: failed && !items.length ? (failed.error || "Връзката с DOT не успя.") : "",
    items,
    history,
    activity,
    tasks
  };
}

function rowHtml(item) {
  const st = item.status || STATUS.planned;
  const line = stampList(item.at) + (item.summary ? ": " + item.summary : "");
  return '<button type="button" class="nda-dot-task-row" data-task-open="' + esc(item.id) + '" data-kind="' + esc(item.kind) + '">' +
    '<span class="nda-dot-task-copy">' +
    "<b>" + esc(item.title) + "</b>" +
    '<em class="nda-dot-task-status ' + st.cls + '">' + esc(st.label) + "</em>" +
    "<small>" + esc(line) + "</small></span>" +
    '<span class="nda-dot-task-ico" aria-hidden="true">' + esc(item.icon) + "</span></button>";
}

function paintMenu(host, actions) {
  let menu = host.querySelector("[data-task-menu]");
  if (!menu) {
    menu = document.createElement("div");
    menu.className = "nda-dot-task-menu";
    menu.setAttribute("data-task-menu", "1");
    host.appendChild(menu);
  }
  menu.hidden = false;
  menu.innerHTML = actions.map((a) => '<button type="button" data-menu-act="' + esc(a.id) + '">' + esc(a.label) + "</button>").join("");
  return menu;
}

function hideMenu(host) {
  const menu = host.querySelector("[data-task-menu]");
  if (menu) menu.hidden = true;
}

async function createTask(token, agent, title, criteria) {
  return dotApi(token, "POST", "/api/dot/" + encodeURIComponent(dotApiId(agent)) + "/tasks", {
    title,
    criteria: criteria || title,
    schedule_type: "daily",
    schedule_expr: "09:00",
    timezone: "Europe/Sofia",
    enabled: true
  });
}

function promptNewTask() {
  const title = prompt("Заглавие на новата задача");
  if (title == null) return null;
  const clean = String(title).trim();
  if (!clean) return null;
  const criteria = prompt("Критерии за изпълнение", clean) || clean;
  return { title: clean, criteria: String(criteria).trim() || clean };
}

function timelineSteps(item, extraNotes) {
  const steps = [];
  const started = atOf(item.task || item.event || item.message) || item.at;
  const startTitle = item.kind === "history"
    ? (String((item.message && (item.message.role || item.message.author)) || "").toLowerCase() === "user" ? "Съобщението е изпратено" : "DOT отговори")
    : item.kind === "activity" ? "Активността е записана" : "Задачата е стартирана";
  steps.push({ done: true, title: startTitle, at: started, detail: item.kind === "task" ? "" : (item.summary || "") });
  const runs = (item.runs || []).slice().sort((a, b) => atOf(a) - atOf(b));
  runs.forEach((run, i) => {
    const st = classifyStatus(item.task || {}, run);
    steps.push({
      done: st.id === "done",
      title: st.label + (run.criteria_met != null ? (verdictMet(run.criteria_met) ? " · критериите са изпълнени" : " · критериите не са изпълнени") : ""),
      at: atOf(run) || started,
      detail: textOf(run),
      mid: i < runs.length - 1
    });
  });
  (extraNotes || []).forEach((n) => {
    steps.push({ done: n.role !== "u", title: n.role === "u" ? "Вашият отговор" : "Отговор от DOT", at: n.at, detail: n.text });
  });
  if (item.kind === "activity" && item.event) {
    steps.push({ done: true, title: item.event.event_type || item.event.kind || "Активност", at: item.at, detail: textOf(item.event) });
  }
  if (item.kind === "history" && item.message) {
    steps.push({ done: true, title: "Съдържание", at: item.at, detail: textOf(item.message) });
  }
  return steps;
}

function paintTimeline(host, item, notes, expanded, openSteps) {
  const steps = timelineSteps(item, notes);
  const first = steps[0];
  const rest = steps.slice(1);
  const visible = expanded ? rest : [];
  const opened = openSteps || {};
  const stepBtn = (step, idx, showDetail) =>
    '<button type="button" class="nda-dot-tl-hit" data-tl-step="' + idx + '"><b>' + esc(step.title) + "</b><time>" + esc(stampStep(step.at)) + "</time>" +
    (showDetail && step.detail ? "<p>" + esc(step.detail) + "</p>" : "") + "</button>";
  let html = '<section class="nda-dot-progress"><h3>Напредък</h3><ol class="nda-dot-timeline">';
  html += '<li class="nda-dot-tl-item done"><i aria-hidden="true"></i>' + stepBtn(first, 0, !!opened[0] || !!first.detail) + "</li>";
  if (!expanded && rest.length) {
    html += '<li class="nda-dot-tl-item more"><i aria-hidden="true"></i><button type="button" data-tl-more>Вижте повече</button></li>';
  }
  visible.forEach((step, i) => {
    const idx = i + 1;
    html += '<li class="nda-dot-tl-item' + (step.done ? " done" : "") + '"><i aria-hidden="true"></i>' +
      stepBtn(step, idx, expanded || !!opened[idx]) + "</li>";
  });
  if (expanded && rest.length) {
    html += '<li class="nda-dot-tl-item more"><i aria-hidden="true"></i><button type="button" data-tl-less>Скрийте подробностите</button></li>';
  }
  html += "</ol></section>";
  const box = host.querySelector("[data-progress]");
  if (box) box.innerHTML = html;
}

async function paintHistory(win, token, ctx, agent, hooks) {
  const box = sheetRoot(win);
  box.hidden = false;
  win._dotTaskOpen = { screen: 1, agent };
  box.innerHTML = '<div class="nda-dot-tasksheet-scrim" data-sheet-scrim></div>' +
    '<div class="nda-dot-tasksheet-card" role="dialog" aria-modal="true" aria-label="Хронология на задачите">' +
    '<header class="nda-dot-tasksheet-top">' +
    glassBtn('data-sheet-close', "Затвори", "×") +
    '<div class="nda-dot-tasksheet-hero">' +
    '<div class="nda-dot-tasksheet-avatar" data-sheet-avatar>' + (hooks.avatarHtml ? hooks.avatarHtml(agent, 128) : "") +
    '<button type="button" class="nda-dot-task-edit" data-sheet-edit aria-label="Редактирай DOT">✎</button></div>' +
    "<strong>" + esc(agent.name || "DOT") + "</strong></div>" +
    glassBtn('data-sheet-more', "Още", "•••") +
    "</header>" +
    '<p class="nda-dot-tasksheet-kicker">Хронология на задачите</p>' +
    '<div class="nda-dot-tasksheet-body" data-sheet-body><p class="nda-dot-empty">Зареждане…</p></div>' +
    '<div class="nda-dot-task-menu" data-task-menu hidden></div></div>';
  const body = box.querySelector("[data-sheet-body]");
  const bundle = await loadBundle(token, agent);
  win._dotTaskBundle = bundle;
  if (!bundle.items.length) {
    body.innerHTML = '<div class="nda-dot-task-empty"><p>' + esc(bundle.error || "Все още няма задачи за този DOT") + "</p>" +
      '<button type="button" class="nda-dot-task-start" data-new-task>Започни нова задача</button></div>';
  } else {
    body.innerHTML = bundle.items.map(rowHtml).join("");
  }
  const refresh = () => paintHistory(win, token, ctx, agent, hooks);
  win._dotTimelineRefresh = () => {
    if (win._dotTaskOpen?.screen === 2 && win._dotTaskOpen.item) paintDetail(win, token, ctx, agent, hooks, win._dotTaskOpen.item);
    else if (win._dotTaskOpen?.screen === 1) refresh();
  };
  box.querySelector("[data-sheet-close]").onclick = () => closeSheet(win);
  box.querySelector("[data-sheet-scrim]").onclick = () => closeSheet(win);
  box.querySelector("[data-sheet-edit]").onclick = () => { closeSheet(win); hooks.openSettings?.(); };
  box.querySelector("[data-sheet-more]").onclick = (e) => {
    e.stopPropagation();
    const menu = paintMenu(box.querySelector(".nda-dot-tasksheet-card"), [
      { id: "edit", label: "Редактирай DOT" },
      { id: "new", label: "Нова задача" },
      { id: "refresh", label: "Обнови" },
      { id: "delete", label: "Изтрий DOT" }
    ]);
    menu.onclick = async (ev) => {
      const act = ev.target.closest("[data-menu-act]")?.getAttribute("data-menu-act");
      hideMenu(box.querySelector(".nda-dot-tasksheet-card"));
      if (act === "edit") { closeSheet(win); hooks.openSettings?.(); }
      if (act === "refresh") refresh();
      if (act === "delete") { closeSheet(win); hooks.deleteDot?.(); }
      if (act === "new") {
        const spec = promptNewTask();
        if (!spec) return;
        const saved = await createTask(token, agent, spec.title, spec.criteria);
        if (!saved || saved.ok === false) { body.innerHTML = '<p class="nda-dot-empty">' + esc(saved?.error || "Задачата не е записана.") + "</p>"; return; }
        refresh();
      }
    };
  };
  body.onclick = async (e) => {
    if (e.target.closest("[data-new-task]")) {
      const spec = promptNewTask();
      if (!spec) return;
      const saved = await createTask(token, agent, spec.title, spec.criteria);
      if (!saved || saved.ok === false) { body.innerHTML = '<p class="nda-dot-empty">' + esc(saved?.error || "Задачата не е записана.") + "</p>"; return; }
      refresh();
      return;
    }
    const row = e.target.closest("[data-task-open]");
    if (!row) return;
    const item = (win._dotTaskBundle?.items || []).find((it) => it.id === row.getAttribute("data-task-open"));
    if (item) paintDetail(win, token, ctx, agent, hooks, item);
  };
}

async function paintDetail(win, token, ctx, agent, hooks, item) {
  const box = sheetRoot(win);
  box.hidden = false;
  win._dotTaskOpen = { screen: 2, agent, item };
  const notesKey = agent.id + ":" + item.id;
  win._dotTaskNotes ||= {};
  const notes = win._dotTaskNotes[notesKey] || [];
  const st = item.status || STATUS.planned;
  const summary = item.task
    ? (item.runs?.[0] && textOf(item.runs[0])) || item.task.criteria || item.summary || item.title
    : (item.summary || textOf(item.event) || textOf(item.message) || item.title);
  box.innerHTML = '<div class="nda-dot-tasksheet-scrim" data-sheet-scrim></div>' +
    '<div class="nda-dot-tasksheet-card nda-dot-task-detail" role="dialog" aria-modal="true" aria-label="' + esc(item.title) + '">' +
    '<header class="nda-dot-tasksheet-top">' +
    glassBtn("data-sheet-back", "Назад", "‹") +
    '<span class="nda-dot-task-ico lg" aria-hidden="true">' + esc(item.icon) + "</span>" +
    glassBtn("data-sheet-more", "Още", "•••") +
    "</header>" +
    '<div class="nda-dot-task-detail-head">' +
    "<h2>" + esc(item.title) + "</h2>" +
    '<em class="nda-dot-task-status ' + st.cls + '">' + esc(st.label) + "</em>" +
    "<p>" + esc(summary) + "</p></div>" +
    '<div class="nda-dot-tasksheet-body" data-progress></div>' +
    '<form class="nda-dot-task-reply" data-task-reply>' +
    '<button type="button" class="nda-dot-task-plus" data-reply-plus aria-label="Още">+</button>' +
    '<input name="reply" maxlength="4000" placeholder="Отговор до ' + esc(agent.name || "DOT") + '..." aria-label="Отговор до ' + esc(agent.name || "DOT") + '" autocomplete="off">' +
    '<button type="button" class="nda-dot-task-mic" data-reply-mic aria-label="Гласово съобщение"><img src="/mobile/assets/dot/composer-mic-icon.png" alt=""></button>' +
    '<button type="submit" class="nda-dot-task-send" data-reply-send aria-label="Изпрати">↑</button></form>' +
    '<div class="nda-dot-task-menu" data-task-menu hidden></div></div>';
  let expanded = notes.length > 0;
  const openSteps = win._dotTaskOpenSteps?.[notesKey] || {};
  paintTimeline(box, item, notes, expanded, openSteps);
  const refreshDetail = async () => {
    if (item.kind === "task" && item.id) {
      const runsJ = await dotApi(token, "GET", "/api/dot/" + encodeURIComponent(dotApiId(agent)) + "/tasks/" + encodeURIComponent(item.id) + "/runs");
      item.runs = rowsOf(runsJ, ["runs", "items", "history"]).slice().sort((a, b) => atOf(b) - atOf(a));
      const last = item.runs[0] || {};
      item.status = classifyStatus(item.task || {}, last);
      item.summary = taskSummary(item.task || {}, last);
    } else {
      const bundle = await loadBundle(token, agent);
      win._dotTaskBundle = bundle;
      const fresh = (bundle.items || []).find((it) => it.id === item.id);
      if (fresh) Object.assign(item, fresh);
    }
    paintDetail(win, token, ctx, agent, hooks, item);
  };
  win._dotTimelineRefresh = refreshDetail;
  box.querySelector("[data-sheet-back]").onclick = () => paintHistory(win, token, ctx, agent, hooks);
  box.querySelector("[data-sheet-scrim]").onclick = () => closeSheet(win);
  box.querySelector("[data-sheet-more]").onclick = (e) => {
    e.stopPropagation();
    const menu = paintMenu(box.querySelector(".nda-dot-tasksheet-card"), [
      { id: "run", label: "Изпълни сега" },
      { id: "refresh", label: "Обнови" },
      { id: "edit", label: "Редактирай DOT" }
    ]);
    menu.onclick = async (ev) => {
      const act = ev.target.closest("[data-menu-act]")?.getAttribute("data-menu-act");
      hideMenu(box.querySelector(".nda-dot-tasksheet-card"));
      if (act === "edit") { closeSheet(win); hooks.openSettings?.(); }
      if (act === "refresh") refreshDetail();
      if (act === "run" && item.kind === "task") {
        await dotApi(token, "POST", "/api/dot/" + encodeURIComponent(dotApiId(agent)) + "/tasks/" + encodeURIComponent(item.id) + "/run", {});
        refreshDetail();
      }
    };
  };
  box.querySelector("[data-progress]").onclick = (e) => {
    const liveNotes = win._dotTaskNotes[notesKey] || [];
    if (e.target.closest("[data-tl-more]")) { expanded = true; paintTimeline(box, item, liveNotes, true, win._dotTaskOpenSteps?.[notesKey] || {}); }
    if (e.target.closest("[data-tl-less]")) { expanded = false; paintTimeline(box, item, liveNotes, false, win._dotTaskOpenSteps?.[notesKey] || {}); }
    const step = e.target.closest("[data-tl-step]");
    if (step) {
      const idx = step.getAttribute("data-tl-step");
      win._dotTaskOpenSteps ||= {};
      const map = win._dotTaskOpenSteps[notesKey] ||= {};
      map[idx] = !map[idx];
      paintTimeline(box, item, liveNotes, expanded, map);
    }
  };
  const form = box.querySelector("[data-task-reply]");
  const input = form.reply;
  const sendNow = async () => {
    const text = String(input.value || "").trim();
    if (!text || form.dataset.busy) return;
    form.dataset.busy = "1";
    input.value = "";
    const at = Date.now();
    const list = win._dotTaskNotes[notesKey] ||= [];
    list.push({ role: "u", text, at });
    paintTimeline(box, item, list, true, win._dotTaskOpenSteps?.[notesKey] || {});
    const result = await hooks.sendReply?.(text, item);
    delete form.dataset.busy;
    if (!result || result.ok === false) {
      list.push({ role: "a", text: result?.error || "Няма потвърден отговор.", at: Date.now() });
    } else {
      list.push({ role: "a", text: result.text || result.reply || "", at: Date.now() });
    }
    paintTimeline(box, item, list, true, win._dotTaskOpenSteps?.[notesKey] || {});
    if (item.kind === "task" && item.id) {
      const runsJ = await dotApi(token, "GET", "/api/dot/" + encodeURIComponent(dotApiId(agent)) + "/tasks/" + encodeURIComponent(item.id) + "/runs");
      item.runs = rowsOf(runsJ, ["runs", "items", "history"]).slice().sort((a, b) => atOf(b) - atOf(a));
      paintTimeline(box, item, list, true, win._dotTaskOpenSteps?.[notesKey] || {});
    }
  };
  form.onsubmit = (e) => { e.preventDefault(); sendNow(); };
  form.querySelector("[data-reply-plus]").onclick = () => input.focus();
  form.querySelector("[data-reply-mic]").onclick = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { input.focus(); return; }
    const rec = new SR();
    rec.lang = "bg-BG";
    rec.onresult = (ev) => { input.value = ev.results[0][0].transcript; };
    try { rec.start(); } catch (err) { input.focus(); }
  };
}

export function openDotTaskHistory(win, token, ctx, agent, hooks) {
  if (!win || !agent) return;
  paintHistory(win, token, ctx, agent, hooks || {});
}

export function bindDotTaskHistory(win, token, ctx, agent, hooks) {
  if (!win || !agent) return;
  const open = (e) => {
    e.preventDefault();
    e.stopPropagation();
    openDotTaskHistory(win, token, ctx, agent, hooks);
  };
  win.querySelectorAll("[data-dot-avatar], [data-dot-namepill], .nda-dot-chat .nda-dot-title").forEach((el) => {
    el.setAttribute("data-dot-history-trigger", "1");
    el.onclick = open;
  });
  const title = win.querySelector(".nda-dot-chat .nda-dot-title");
  if (title) {
    title.classList.add("nda-dot-namepill");
    title.setAttribute("data-dot-namepill", "1");
    title.setAttribute("role", "button");
    title.tabIndex = 0;
    title.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") open(e); };
  }
  if (!win._dotHistoryHeaderBound) {
    win._dotHistoryHeaderBound = true;
    win.querySelector(".nda-h")?.addEventListener("click", (e) => {
      if (!win.classList.contains("nda-dot-open") || !win._activeDot) return;
      if (e.target.closest(".nda-ico, .nda-x, [data-gpt-menu], [data-gpt-more-btn], .nda-h-tools, .nda-skill, .nda-dot-tasksheet")) return;
      if (!e.target.closest(".nda-av, .nda-t")) return;
      e.preventDefault();
      const live = win._activeDot;
      openDotTaskHistory(win, win._dotToken || token, win._gptCtx || ctx, live, win._dotTimelineHooks || hooks);
    });
  }
  win._dotTimelineHooks = hooks;
  if (!win._dotTaskEscBound) {
    win._dotTaskEscBound = true;
    win.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const sheet = win.querySelector("[data-dot-tasksheet]");
      if (!sheet || sheet.hidden) return;
      e.preventDefault();
      if (win._dotTaskOpen?.screen === 2) {
        paintHistory(win, win._dotToken || token, win._gptCtx || ctx, win._activeDot, win._dotTimelineHooks || hooks);
      } else closeSheet(win);
    });
  }
}

export function refreshDotTaskHistory(win) {
  if (typeof win?._dotTimelineRefresh === "function" && win.querySelector("[data-dot-tasksheet]:not([hidden])")) {
    win._dotTimelineRefresh();
  }
}
