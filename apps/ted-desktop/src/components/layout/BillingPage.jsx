import React, { useEffect, useState } from "react";
import { ted } from "../../bridge.js";

const kinds = { llm:"Токени", cloud:"Активни минути в облака", voice:"Гласови заявки", video:"Видео заявки" };
const money = new Intl.NumberFormat("bg-BG",{style:"currency",currency:"USD",maximumFractionDigits:5});
const number = new Intl.NumberFormat("bg-BG");
const stack = {display:"grid",gap:12,minWidth:0};
const line = {display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap"};
const errors = {
  billing_config:"Не са зададени всички лимити или данни за връзка.",
  billing_storage_unavailable:"В момента няма достъп до отчета.",
  billing_admin_required:"Само администратор може да управлява абонамента.",
  use_customer_portal:"Вече има абонамент. Отворете портала на Stripe.",
  check_telegram_before_retry:"Проверете в Telegram дали отговорът е получен. Няма автоматично повторение.",
  already_handled:"Друго устройство вече обработва съобщението."
};
async function call(action, data = {}) {
  const r = await ted.connectors.call({action,...data});
  if (!r?.ok) throw new Error(errors[r?.error] || "Услугата не е достъпна. Опитайте отново.");
  return r;
}

export function UsageDashboard({ report, limits, admin }) {
  const { daily, used } = report;
  const [filter,setFilter] = useState("");
  const [limit, setLimit] = useState(12);
  const users = [...new Set(daily.map(x => x.user_id).filter(Boolean))];
  const rows = daily.filter(x => !filter || x.user_id === filter);
  const sum = k => rows.reduce((a,x) => a + Number(x[k] || 0),0);
  return <section style={stack} aria-label="Използване на Тед">
    <strong>Общи лимити за месеца</strong>
    {Object.entries(kinds).map(([id,label]) => {
      const [soft,hard] = limits[id], n = Number(used[id] || 0);
      const full = n >= hard, warning = n >= soft;
      return <div key={id}>
        <div style={line}><span>{label}</span><b>{number.format(n)} / {number.format(hard)}</b></div>
        <progress aria-label={label} max={hard || 1} value={Math.min(n,hard)}
          style={{width:"100%",height:9,accentColor:full ? "#992142" : warning ? "#b47d24" : "#388367"}} />
        {warning && <small>{full ? "Лимитът е достигнат" : "Наближавате лимита"}</small>}
      </div>;
    })}
    <div style={line}><strong>{admin ? "Разходи по потребител и ден" : "Моите разходи по дни"}</strong>
      {admin && users.length > 0 && <select className="inp" aria-label="Потребител" style={{maxWidth:"100%"}}
        value={filter} onChange={e => { setFilter(e.target.value); setLimit(12); }}>
        <option value="">Всички потребители</option>
        {users.map(id => <option value={id} key={id}>{id}</option>)}
      </select>}
    </div>
    <div className="info" style={line}><span>Изчислен разход от {report.period} · UTC</span>
      <b>{sum("unpriced") === rows.length && rows.length ? "Без цена" : money.format(sum("cost_usd"))}</b>
    </div>
    {sum("unpriced") > 0 && <small>Заявки без цена извън сумата · {sum("unpriced")}. От тях с неприключен отчет · {sum("pending")}.</small>}
    {rows.length === 0 && <p>Още няма отчетени заявки за този месец.</p>}
    {rows.slice(0,limit).map(r => <div key={[r.day,r.kind,r.user_id].join("/")} style={line}>
      <div>{r.day} · {kinds[r.kind] || r.kind}
        {admin && <div style={{overflowWrap:"anywhere"}}><small>{r.user_id || "Системна задача"}</small></div>}
      </div>
      <b>{r.unpriced && !Number(r.cost_usd) ? "Без цена" : money.format(r.cost_usd)}</b>
    </div>)}
    {rows.length > limit && <button className="b" onClick={()=>setLimit(n=>n+12)}>Покажи още</button>}
  </section>;
}

function TelegramInbox() {
  const [items,setItems] = useState(null);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  async function refresh(item, reply) {
    if (busy) return;
    if (item && !window.confirm(reply ? "Изпращане в чат " + item.chat_id + "?\n\n" + reply : "Приключване без отговор?")) return;
    setBusy(true); setMessage("");
    try {
      if (item) await call(reply ? "telegram.reply" : "telegram.dismiss",{id:item.id,text:reply,confirmed:true});
      setItems((await call("telegram.inbox")).items);
    } catch (e) { setMessage(e.message); }
    finally { setBusy(false); }
  }
  return <section style={stack}>
    <div style={line}><strong>Telegram · входящи</strong>
      <button className="b" disabled={busy} onClick={()=>refresh()}>{items ? "Обнови" : "Провери"}</button>
    </div>
    {message && <div className="err" role="alert">{message}</div>}
    {items?.length === 0 && <small>Няма чакащи съобщения.</small>}
    {items?.map(item => <form style={stack} key={item.id} onSubmit={e=>{
      e.preventDefault(); const text = e.currentTarget.elements.reply.value.trim();
      if (text) refresh(item,text);
    }}>
      <small>Чат {item.chat_id} · {new Date(item.received_at).toLocaleString("bg-BG")}</small>
      <div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{item.message}</div>
      {item.state === "pending" ? <>
        <textarea name="reply" className="inp" aria-label="Отговор" maxLength={4096} required />
        <button className="b wine" disabled={busy}>Преглед и изпращане</button>
      </> : <small>Проверете доставката в Telegram преди друго действие.</small>}
      {item.state !== "sending" && <button className="b" type="button" disabled={busy}
        onClick={()=>refresh(item)}>Приключи без отговор</button>}
    </form>)}
  </section>;
}

export default function BillingPage() {
  const [data,setData] = useState(null);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  async function load() {
    setBusy(true); setError("");
    try { setData(await call("billing.usage")); }
    catch (e) { setData(null); setError(e.message); }
    finally { setBusy(false); }
  }
  useEffect(()=>{ load(); },[]);
  async function open(plan) {
    const target = plan ? "план " + plan.toUpperCase() : "портала за абонаменти";
    if (!window.confirm("Отваряне на " + target + " в тестов режим на Stripe?")) return;
    setBusy(true); setError("");
    try {
      const r = await call(plan ? "billing.checkout" : "billing.portal",
        {plan,confirmed:true,requestId:crypto.randomUUID()});
      if (!/^https:\/\/(checkout|billing)\.stripe\.com\//.test(r.url || "")) throw new Error("Невалиден адрес на Stripe.");
      const result = await ted.app.openExternal(r.url);
      if (result?.ok === false) throw new Error("Браузърът не се отвори.");
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <section style={{...stack,gap:20}} aria-busy={busy}>
    <div style={line}><h2>План и разходи на Тед</h2>
      <button className="b" disabled={busy} onClick={load}>{busy ? "Зареждане…" : "Обнови"}</button>
    </div>
    {error && <div className="err" role="alert">{error}</div>}
    {data && !data.enabled && <div className="info">Отчитането на квоти е изключено. Плащанията са неактивни.</div>}
    {data?.enabled && <>
      <div style={line}><strong>План · {data.report.plan.toUpperCase()}</strong>
        {data.checkout && <small>Stripe · само тестове</small>}
      </div>
      <UsageDashboard report={data.report} limits={data.limits} admin={data.admin} />
      {data.checkout && <div style={line}>
        {data.report.plan === "free" && ["pro","team"].map(plan => <button key={plan} className="b wine"
          disabled={busy} onClick={()=>open(plan)}>Тест · {plan.toUpperCase()}</button>)}
        {data.portal && <button className="b" disabled={busy} onClick={()=>open()}>Управление в Stripe</button>}
      </div>}
    </>}
    <TelegramInbox />
  </section>;
}
