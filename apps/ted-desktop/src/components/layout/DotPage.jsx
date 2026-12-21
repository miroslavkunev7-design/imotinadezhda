import React, { useEffect, useState } from "react";
import Icon from "../Icon.jsx";
import { Emo } from "../ColorIcon.jsx";
import { ted } from "../../bridge.js";
import { fmtDate } from "../../lib/format.js";
import DotChar from "../dot/DotChar.jsx";
import DotStyle from "../dot/DotStyle.jsx";
import RulesSettings from "./RulesSettings.jsx";

// 0.1.13.4 – профилът на Дот, по learn.chatgpt.com/docs/dots: Активност (работи по · чака вас · готово), Планирани,
// Персонализирай (Поведение „Как {име} изпълнява задачите“, Правила с 4-те избора, Памет, Плъгини, Компютър) и
// Външен вид. Пауза спира текущата основна задача и проактивните задачи; Изтрий премахва Дот (чатовете остават).
export const RULE_KINDS = [
  ["auto", "Действа без да пита"],
  ["say", "Действа, когато кажете"],
  ["ask", "Пита преди действие"],
  ["you", "Предава на вас"],
];
export const DOT_LEAD = (dot) => {
  const d = dot || {};
  const nm = d.name || "Дот";
  const rules = (Array.isArray(d.rules) ? d.rules : []).filter((r) => r && r.text).map((r) => "– " + r.text + ": " + ((RULE_KINDS.find((k) => k[0] === r.kind) || RULE_KINDS[2])[1]).toLowerCase()).join("\n");
  return "[Ти си „" + nm + "“ – постоянният агент (Дот) на Тед. Свърши задачата докрай сам, стъпка по стъпка, с инструментите на CRM и интернет; " +
    "записи, изпращания, плащания и изтривания – само с одобрение. Накрая дай кратък отчет: какво направи, какво намери, какво чака решение.]\n" +
    (d.behavior ? "[Как " + nm + " изпълнява задачите (зададено от служителя): " + String(d.behavior).slice(0, 1500) + "]\n" : "") +
    (rules ? "[Правила за действия:\n" + rules.slice(0, 1500) + "]\n" : "") + "Задача: ";
};

const PRESETS = [
  { key: "morning", title: "Дот: сутрешен преглед", repeat: "daily", h: 8, m: 30, sub: "Всеки ден в 8:30",
    text: "Направи ми сутрешен преглед: огледите и срещите днес от календара в CRM, новите запитвания и клиенти от вчера, и кои три неща да свърша първо." },
  { key: "inbox", title: "Дот: нови запитвания", repeat: "weekdays", h: 13, m: 0, sub: "В делнични дни в 13:00",
    text: "Провери новите запитвания и съобщения от днес в CRM и ми кажи на кои трябва да отговоря и какво да предложа." },
  { key: "weekly", title: "Дот: седмичен отчет", repeat: "weekly", h: 9, m: 0, sub: "Всяка седмица, понеделник 9:00", monday: true,
    text: "Направи седмичен отчет: нови имоти, нови клиенти, проведени огледи и сделки за последните 7 дни, и какво остава отворено." },
  { key: "market", title: "Дот: нови обяви от собственици", repeat: "daily", h: 10, m: 0, sub: "Всеки ден в 10:00",
    text: "Потърси нови обяви от собственици в Шумен, Варна и Бургас от последните 24 часа и ми дай списък с цена, място, телефон и линк." },
];
const firstAt = (p) => {
  const d = new Date(); d.setSeconds(0, 0); d.setHours(p.h, p.m);
  if (p.monday) { while (d.getDay() !== 1 || d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); }
  else if (p.repeat === "weekdays") { while (d.getTime() <= Date.now() || d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); }
  else if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
  return d.toISOString();
};
const plain = (t) => String(t || "").replace(/```[\s\S]*?```/g, " ").replace(/[#*_>`|[\]()-]+/g, " ").replace(/\s+/g, " ").trim();
const call = async (fn) => { try { return await fn(); } catch { return { ok: false, error: "Вътрешна грешка." }; } };

/* задачите на Дот: облачните задачи и отговорите в разговора му + отделните нишки (dot:true) */
export function dotItems(chats, busy) {
  const out = [];
  for (const c of chats || []) {
    if (!c.dot || c.archived) continue;
    const msgs = c.messages || [];
    msgs.forEach((m, i) => {
      if (m.role !== "assistant" || m.local) return;
      const q = [...msgs.slice(0, i)].reverse().find((x) => x.role === "user");
      const title = String((q && q.text) || c.title || "Задача").replace(/^Дот · /, "").slice(0, 90);
      let k = "done";
      const cs = m.cloud && m.cloud.status;
      if (m.streaming || cs === "running") k = "work";
      else if (cs === "confirm" || cs === "login" || cs === "user" || cs === "paused") k = "need";
      else if (m.error || cs === "error") k = "err";
      else if (m.stopped || cs === "denied") k = "stop";
      if (busy && busy.chatId === c.id && i === msgs.length - 1 && k === "done" && !m.text) k = "work";
      out.push({ id: m.id, chatId: c.id, title, k, at: m.time || c.updatedAt || 0, cloud: !!m.cloud, snip: plain(m.text).slice(0, 120) });
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

/* 0.1.13.5 – „CRM“: истински данни от CRM базата на агенцията (само четене, по заявка – когато отворите раздела или
   натиснете „Обнови“; никакви таймери). Всеки ред има „Възложи на {име}“ – задачата отива в разговора с Дот, а той
   работи с инструментите на CRM на сървъра на Тед (записи – само с одобрение). */
const todayISO = (add = 0) => { const d = new Date(); d.setDate(d.getDate() + add); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const money = (n) => (typeof n === "number" && isFinite(n) ? Math.round(n).toLocaleString("bg-BG") + " €" : "—");
const arr = (x, k) => (Array.isArray(x) ? x : x && Array.isArray(x[k]) ? x[k] : []);
async function crmRead(tool, input) {
  const r = await call(() => ted.crm.read(tool, input || {}));
  return r && r.ok ? { ok: true, data: r.result } : { ok: false, error: (r && r.error) || "CRM не отговори." };
}
export function DotCrm({ nm, onAssign }) {
  const [st, setSt] = useState({ status: "loading" });
  async function load() {
    setSt((x) => ({ ...x, status: "loading" }));
    const [sum, cal, inq] = await Promise.all([
      crmRead("reports.summary", {}),
      crmRead("calendar.list", { from: todayISO(0), to: todayISO(7) }),
      crmRead("inquiries.list", {}),
    ]);
    setSt({ status: "ok", sum, cal, inq });
  }
  useEffect(() => { load(); }, []);
  const as = (text) => onAssign(text);
  const Assign = ({ text, label }) => <button className="b dot-assign" onClick={() => as(text)} title={"Възложи на " + nm}><Icon n="sparkle" />{label || "Възложи на " + nm}</button>;
  const Err = ({ r }) => <div className="dot-empty err-t">Не се зареди: {r.error} <button className="lnk" onClick={load}>Опитай отново</button></div>;
  if (st.status === "loading" && !st.sum) return <div className="dot-crm" data-testid="dot-crm"><div className="dot-empty"><i className="spin" /> Чета от CRM…</div></div>;
  const s = st.sum && st.sum.ok ? st.sum.data || {} : null;
  const ev = st.cal && st.cal.ok ? arr(st.cal.data, "events") : [];
  const inqAll = st.inq && st.inq.ok ? arr(st.inq.data, "inquiries") : [];
  const inq = inqAll.filter((q) => !q.status || /ново/i.test(String(q.status))).slice(0, 8);
  const tiles = s ? [
    ["Клиенти", s.clients], ["Активни имоти", s.properties_active], ["Публикувани", s.properties_published],
    ["Отворени сделки", s.deals_open], ["Предстоящи събития", s.events_upcoming], ["Очаквана комисиона", money(s.commission_expected)],
  ] : [];
  return (
    <div className="dot-crm" data-testid="dot-crm">
      <div className="dot-crm-h"><span className="dot-live"><i />Свързан с CRM на агенцията · само четене</span>
        <button className="b dot-assign" onClick={load} disabled={st.status === "loading"} data-testid="dot-crm-refresh"><Icon n="refresh" />{st.status === "loading" ? "Обновявам…" : "Обнови"}</button></div>

      <div className="sec-h">Обобщение</div>
      {s ? <div className="dot-tiles">{tiles.map(([t, v]) => <div key={t} className="dot-tile"><b>{v == null ? "—" : v}</b><small>{t}</small></div>)}</div> : <Err r={st.sum} />}
      {s ? <div className="dot-crm-acts">
        <Assign label="План за деня" text="Направи ми план за деня от CRM: огледите и срещите днес, новите запитвания и кои три неща да свърша първо." />
        <Assign label="Отворени сделки" text="Прегледай отворените сделки в CRM и ми кажи кои са застинали и какво да предприема за всяка." />
      </div> : null}

      <div className="sec-h mt">Календар · следващите 7 дни</div>
      {st.cal && !st.cal.ok ? <Err r={st.cal} /> : ev.length ? ev.slice(0, 10).map((e, i) => (
        <div key={e.id || i} className="dot-row"><Icon n="calendar" /><span className="tx"><b>{e.title || e.type || "Събитие"}</b>
          <small>{[e.date, e.from, e.client, e.type].filter(Boolean).join(" · ")}</small></span>
          <Assign text={"Подготви ме за „" + (e.title || "събитието") + "“ на " + [e.date, e.from].filter(Boolean).join(" ") + (e.client ? " с " + e.client : "") + ": досие на клиента, имота и какво да предложа."} label="Подготви ме" /></div>
      )) : <div className="dot-empty">Няма събития през следващите 7 дни.</div>}

      <div className="sec-h mt">Нови запитвания</div>
      {st.inq && !st.inq.ok ? <Err r={st.inq} /> : inq.length ? inq.map((q, i) => (
        <div key={q.id || i} className="dot-row"><Icon n="mail" /><span className="tx"><b>{q.name || "Запитване"}{q.kind ? " · " + q.kind : ""}</b>
          <small>{[q.property, q.phone, q.email].filter(Boolean).join(" · ") || "без данни за контакт"}</small></span>
          <Assign text={"Обработи новото запитване от " + (q.name || "клиент") + (q.property ? " за " + q.property : "") + (q.id ? " (запитване " + q.id + ")" : "") + ": провери в CRM дали е наш клиент, намери подходящи имоти и подготви чернова на отговор за одобрение."} label="Обработи" /></div>
      )) : <div className="dot-empty">Няма нови запитвания.</div>}
      <p className="dot-note">Данните са от CRM по правата на вашия акаунт и се четат само когато отворите този раздел или натиснете „Обнови“.</p>
    </div>
  );
}

export default function DotPage({ dot, chats, busy, onUpdate, onMessage, onComputer, openChat, openView, onPersonal, onDelete, toast, onAssign }) {
  const d = dot || {};
  const nm = d.name || "Дот";
  const [tab, setTab] = useState("activity");
  const [beh, setBeh] = useState(d.behavior || "");
  const [sched, setSched] = useState({ ok: false, items: [] });
  const [watchers, setWatchers] = useState([]);
  const [askDel, setAskDel] = useState(false);
  async function loadSched() {
    const r = await call(() => ted.scheduled.list());
    setSched(r && r.ok ? { ok: true, items: r.items || [] } : { ok: false, items: [] });
    const w = await call(() => ted.cloud.call({ action: "watcher_list" }));
    setWatchers(w && w.ok && Array.isArray(w.watchers) ? w.watchers : []);
  }
  useEffect(() => { loadSched(); }, []);
  useEffect(() => { setBeh(d.behavior || ""); }, [d.behavior]);
  useEffect(() => {
    let live = true;
    call(() => ted.cloud.call({ action: "onboarding_get" })).then((r) => {
      if (!live || !r || !r.ok || !r.profile) return;
      onUpdate({
        name: r.profile.name || d.name,
        timezone: r.profile.timezone,
        goals: r.profile.goals,
        connectors: r.profile.connectors,
        rules: (r.profile.boundaries || []).map((text) => ({ text, kind: "ask" }))
      });
    }).catch(() => {});
    return () => { live = false; };
  }, []);

  const items = dotItems(chats, busy);
  const working = items.filter((x) => x.k === "work");
  const need = items.filter((x) => x.k === "need");
  const done = items.filter((x) => x.k !== "work" && x.k !== "need").slice(0, 30);
  const watching = sched.items.filter((t) => t.kind === "prompt" && (t.dot || /^Дот:/.test(t.title || "")));
  const isBusy = !!(busy && (chats || []).some((c) => c.dot && c.id === busy.chatId));
  const rules = Array.isArray(d.rules) ? d.rules : [];

  async function addPreset(p) {
    const r = await call(() => ted.scheduled.save({ title: p.title, kind: "prompt", text: p.text, engine: "server", at: firstAt(p), repeat: p.repeat, enabled: !d.paused, dot: true }));
    if (p.key === "market") await call(() => ted.cloud.call({ action: "watcher_create", kind: "listings", source: "listings", filter: { keywords: ["Шумен", "Варна", "Бургас"] } }));
    if (r && r.ok) { toast(nm + " ще следи: „" + p.title.replace(/^Дот: /, "") + "“ · " + p.sub + "."); loadSched(); }
    else toast((r && r.error) || "Задачата не се запази.");
  }
  async function removeTask(t) {
    const r = await call(() => ted.scheduled.remove(t.id));
    if (r && r.ok) { toast("Премахнато: „" + t.title + "“."); loadSched(); } else toast((r && r.error) || "Не се премахна.");
  }
  async function removeWatcher(w) {
    const r = await call(() => ted.cloud.call({ action: "watcher_delete", id: w.id }));
    if (r && r.ok) { toast("Наблюдението е премахнато."); loadSched(); } else toast((r && r.error) || "Не се премахна.");
  }
  async function togglePause() {
    const next = !d.paused;
    for (const t of watching) await call(() => ted.scheduled.save({ ...t, enabled: !next }));
    for (const w of watchers) await call(() => ted.cloud.call({ action: next ? "watcher_pause" : "watcher_resume", id: w.id }));
    onUpdate({ paused: next }, next ? "pause" : "resume");
    loadSched();
    toast(next ? nm + " е на пауза – текущата задача и проактивните задачи са спрени." : nm + " продължава.");
  }
  const row = (x) => (
    <button key={x.id} className={"dot-row " + x.k} onClick={() => openChat(x.chatId, x.id)}>
      <span className={"dot-st " + x.k} aria-hidden="true">{x.k === "work" ? <i className="spin" /> : x.k === "done" ? <Icon n="check" /> : x.k === "need" ? <Icon n="bell" /> : x.k === "err" ? <Icon n="x" /> : <Icon n="stopsq" />}</span>
      <span className="tx"><b>{x.cloud ? "🖥 " : ""}{x.title}</b><small>{x.k === "work" ? "Работи…" : x.k === "need" ? "Чака вас – отворете, за да решите" : x.k === "err" ? "Неуспешно" : x.k === "stop" ? "Спряно" : "Готово"}{x.at ? " · " + fmtDate(x.at) : ""}{x.snip && x.k === "done" ? " · " + x.snip : ""}</small></span>
      <Icon n="chevR" />
    </button>
  );

  return (
    <div className="page dot-page"><div className="page-in" data-testid="dot-page">
      <div className="dot-hero">
        <DotChar look={d.look} size={76} busy={isBusy} paused={!!d.paused} title={nm} />
        <div className="dot-ht">
          <h1>{nm}</h1>
          <p>{d.handle || "@dot"} · {d.paused ? "На пауза" : isBusy ? "Работи по задача" : "Готов"}</p>
        </div>
      </div>
      <div className="dot-actions">
        <button className="b wine" onClick={onMessage} data-testid="dot-message"><Icon n="chat" />Съобщение</button>
        <button className="b" onClick={onComputer} data-testid="dot-computer"><Icon n="monitor" />Компютър</button>
        <button className={"b" + (d.paused ? " wine" : "")} onClick={togglePause} data-testid="dot-pause"><Icon n={d.paused ? "play" : "stopsq"} />{d.paused ? "Продължи" : "Пауза"}</button>
      </div>

      <div className="seg dot-seg" role="tablist">
        {[["activity", "Активност"], ["crm", "CRM"], ["sched", "Планирани"], ["custom", "Персонализирай"], ["look", "Външен вид"]].map(([k, t]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)} data-testid={"dot-tab-" + k}>{t}</button>
        ))}
      </div>

      {tab === "activity" ? (
        <div className="dot-act">
          <div className="sec-h">Работи по</div>
          {working.length ? working.map(row) : <div className="dot-empty">Нищо в момента.</div>}
          {need.length ? <><div className="sec-h mt">Чака вас</div>{need.map(row)}</> : null}
          <div className="sec-h mt">Наблюдава</div>
          {watching.length ? watching.map((t) => (
            <div key={t.id} className="dot-row"><Icon n="clock" /><span className="tx"><b>{String(t.title).replace(/^Дот: /, "")}</b>
              <small>{t.enabled === false ? "Спряно" : "Следващо: " + (fmtDate(t.nextRun || t.at) || "—")}</small></span>
              <button className="ib" onClick={() => removeTask(t)} aria-label={"Премахни " + t.title}><Icon n="x" /></button></div>
          )) : null}
          {watchers.length ? watchers.map((w) => (
            <div key={w.id} className="dot-row"><Icon n="clock" /><span className="tx"><b>{w.kind || w.source || "наблюдение"}</b>
              <small>{w.enabled === false ? "Спряно" : "Облачно наблюдение · " + (w.timezone || "Europe/Sofia")}</small></span>
              <button className="ib" onClick={() => removeWatcher(w)} aria-label={"Премахни " + (w.kind || w.id)}><Icon n="x" /></button></div>
          )) : null}
          {!watching.length && !watchers.length ? <div className="dot-empty">Още не следи нищо. Добавете в „Планирани“ или помолете {nm} в разговора.</div> : null}
          <div className="sec-h mt">Готово</div>
          {done.length ? done.map(row) : <div className="dot-empty">Задачите, които {nm} свърши, ще са тук.</div>}
        </div>
      ) : tab === "crm" ? (
        <DotCrm nm={nm} onAssign={onAssign || (() => {})} />
      ) : tab === "sched" ? (
        <div className="dot-custom">
          <div className="sec-h">Планирани задачи</div>
          <p className="dot-p">{nm} сам ги пуска по график в облака; резултатът идва в „Активност“ и в чатовете. Облачните рутини работят 24/7, включително когато Тед е затворен.</p>
          {PRESETS.map((p) => {
            const have = watching.find((t) => t.title === p.title);
            return (
              <div key={p.key} className="dot-row"><Icon n="clock" /><span className="tx"><b>{p.title.replace(/^Дот: /, "")}</b><small>{p.sub}</small></span>
                {have ? <button className="b sm" onClick={() => removeTask(have)}>Премахни</button> : <button className="b sm wine" onClick={() => addPreset(p)} data-testid={"dot-preset-" + p.key}>Добави</button>}
              </div>
            );
          })}
          <button className="lnk dot-more" onClick={() => openView("scheduled")}>Своя задача по график → Планирани</button>
        </div>
      ) : tab === "custom" ? (
        <div className="dot-custom">
          <div className="sec-h">Как {nm} изпълнява задачите</div>
          <p className="dot-p">Тон, приоритети, кога да ви пише, какво да не прави. Отделно от инструкциите на Тед.</p>
          <textarea className="inp" rows={4} maxLength={1500} value={beh} onChange={(e) => setBeh(e.target.value)} placeholder="напр. „Пиши кратко. Първо огледите. Покажи ми черновите, преди да изпратиш.“" data-testid="dot-behavior" />
          <div className="dot-btns"><button className="b sm wine" onClick={() => { onUpdate({ behavior: beh.trim() }); toast("Поведението на " + nm + " е запазено."); }} disabled={(d.behavior || "") === beh.trim()} data-testid="dot-behavior-save">Запази</button></div>

          <div className="sec-h mt">Правила</div>
          <p className="dot-p">Как {nm} да постъпва при конкретни действия. Вградените защити остават – правилата не ги заобикалят. Сървърът прилага същите правила преди всеки tool call.</p>
          <RulesSettings rules={rules} toast={toast} onChange={(next) => onUpdate({ rules: next })} />

          <div className="sec-h mt">Компютър</div>
          <p className="dot-p">Кога {nm} да ползва облачния браузър и как да се представя пред сайтовете.</p>
          <div className="seg sm">{[["auto", "Автоматично"], ["on", "Винаги"], ["off", "Никога"]].map(([k, t]) => <button key={k} className={(d.computer || "auto") === k ? "on" : ""} onClick={() => onUpdate({ computer: k })} data-testid={"dot-comp-" + k}>{t}</button>)}</div>
          <div className="seg sm mt8">{[["phone", "Като телефон"], ["desktop", "Като компютър"]].map(([k, t]) => <button key={k} className={(d.device || "phone") === k ? "on" : ""} onClick={() => onUpdate({ device: k })}>{t}</button>)}</div>

          <div className="sec-h mt">Памет и плъгини</div>
          <button className="dot-row" onClick={onPersonal}><Emo n="sliders" /><span className="tx"><b>Памет и инструкции</b><small>Какво Тед и {nm} помнят за вас</small></span><Icon n="chevR" /></button>
          <button className="dot-row" onClick={() => openView("plugins")}><Emo n="plug" /><span className="tx"><b>Плъгини</b><small>Услугите, които {nm} може да ползва</small></span><Icon n="chevR" /></button>

          <div className="sec-h mt">Изтриване</div>
          {askDel ? (
            <div className="dot-del"><p>Изтриване на {nm}? Разговорите остават в чатовете; планираните задачи на {nm} се премахват; входовете в облачния браузър се забравят. Не може да се върне.</p>
              <div className="dot-btns"><button className="b" onClick={() => setAskDel(false)}>Отказ</button><button className="b wine" onClick={async () => { for (const t of watching) await call(() => ted.scheduled.remove(t.id)); onDelete(); }} data-testid="dot-delete-ok">Изтрий</button></div></div>
          ) : <button className="b sm" onClick={() => setAskDel(true)} data-testid="dot-delete"><Icon n="trash" />Изтрий {nm}</button>}
        </div>
      ) : (
        <div className="dot-custom">
          <div className="sec-h">Име</div>
          <input className="inp" defaultValue={nm} maxLength={24} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== nm) { onUpdate({ name: v }, "rename"); toast("Името е сменено на „" + v + "“."); } }} data-testid="dot-rename" />
          <div className="sec-h mt">Външен вид</div>
          <DotStyle look={d.look} name={nm} onChange={(look) => onUpdate({ look })} />
        </div>
      )}
    </div></div>
  );
}
