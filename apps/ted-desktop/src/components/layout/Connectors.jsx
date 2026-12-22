import React, { useEffect, useState } from "react";
import Icon from "../Icon.jsx";
import { Modal } from "../ui.jsx";
import { ted } from "../../bridge.js";
import { CloudComputer } from "../dot/Cloud.jsx";
import { ONYX_NAME, REAL_GPT } from "../../lib/consts.js";
import { markModelsStale } from "../../lib/ownModels.js";
import "../../styles/connectors.css";

// Плъгини → „Конектори“ (§24.2): истинските връзки на служителя – OpenAI (ключ за снимки), Моята поща, Meta
// (Facebook + Instagram), n8n, Telegram бот, MCP по линк, сайтове с вход (облачния браузър на Дот). Състоянието идва от сървъра при отваряне на
// раздела или при „Провери“ – без таймери. Ключовете се въвеждат само в частните форми и не се връщат обратно.
const call = async (a) => { try { return (await ted.connectors.call(a)) || { ok: false, error: "Няма отговор." }; } catch { return { ok: false, error: "Вътрешна грешка." }; } };
const cloud = async (a) => { try { return (await ted.cloud.call(a)) || { ok: false, error: "Няма отговор." }; } catch { return { ok: false, error: "Вътрешна грешка." }; } };
const N8N = "https://imotinadezhda.app.n8n.cloud";
const fmt = (t) => { try { return new Date(t).toLocaleString("bg-BG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
const pretty = (s) => { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return String(s || ""); } };

function Pill({ s }) {
  if (!s || s.loading) return <span className="status st-queued">Проверява се</span>;
  if (s.status === "connected") return <span className="status st-succeeded">Свързан</span>;
  if (s.status === "choose") return <span className="status st-queued">Изберете страница</span>;
  if (s.status === "error") return <span className="status st-failed">Грешка</span>;
  return <span className="status st-queued">Не е свързан</span>;
}
function Card({ id, icon, name, desc, s, account, children, acts }) {
  return (
    <div className="conn cn" data-conn={id} data-status={s && !s.loading ? s.status : "loading"}>
      <span className="ci"><Icon n={icon} /></span>
      <div className="tx"><b>{name}</b><small>{s && s.status === "connected" && account ? "Свързан · " + account : s && s.status === "error" ? "Грешка: " + (s.error || "неизвестна") : desc}</small></div>
      <Pill s={s} />
      {acts ? <div className="cn-acts">{acts}</div> : null}
      {children ? <div className="cn-body">{children}</div> : null}
    </div>
  );
}
function Out({ r }) {
  if (!r) return null;
  if (r.busy) return <div className="cn-out muted"><i className="spin" />{r.busy}</div>;
  return <div className={"cn-out " + (r.ok ? "good" : "bad")} role={r.ok ? "status" : "alert"} data-testid="conn-out">{r.ok ? "✓ " : "⚠️ "}{r.text}{r.pre ? <pre>{r.pre}</pre> : null}</div>;
}
const errText = (r) => (r && r.error) || "Неуспешно.";

/* ---------- обща форма в модален прозорец ---------- */
function Form({ title, onClose, onSubmit, busy, err, okLabel, children, size }) {
  return (
    <Modal title={title} onClose={onClose} size={size || "md"} foot={<><button className="b" type="button" onClick={onClose}>Отказ</button><button className="b wine" type="submit" form="cn-form" disabled={busy} data-testid="conn-submit">{busy ? <i className="spin" /> : null}{okLabel}</button></>}>
      <form id="cn-form" className="mb cn-form" onSubmit={(e) => { e.preventDefault(); if (!busy) onSubmit(); }} autoComplete="off">
        {children}
        {err ? <div className="err" role="alert"><span>⚠️ {err}</span></div> : null}
      </form>
    </Modal>
  );
}
function Fld({ id, label, children, hint }) { return <div className="fld"><label htmlFor={id}>{label}</label>{children}{hint ? <small className="meta">{hint}</small> : null}</div>; }
function Confirm({ text, okLabel, onYes, onClose }) {
  return (
    <Modal title="Потвърждение" onClose={onClose} size="sm" foot={<><button className="b" onClick={onClose}>Отказ</button><button className="b wine" data-testid="conn-confirm" onClick={() => { onClose(); onYes(); }}>{okLabel || "Да"}</button></>}>
      <div className="mb"><p className="p0">{text}</p></div>
    </Modal>
  );
}

/* ---------- OpenAI · ключ за снимки (api/_connectors.js → api/_openai.js) ---------- */
const CREDITS = { ok: "има кредити", empty: "кредитите за месеца свършиха", none: "няма заявени API кредити", unknown: "кредитите не са проверени" };
const oaiLine = (o) => [o.key, CREDITS[o.credits] || CREDITS.unknown].filter(Boolean).join(" · ");
const oaiText = (o) => "Модели: " + ((o.models || []).join(", ") || "—") + ((o.image || []).length ? " · снимки: " + o.image[0] : "") + " · " + (CREDITS[o.credits] || CREDITS.unknown) + "." + (o.credits !== "ok" && o.note ? " " + o.note : "");
export function OaiModal({ change, onClose, onDone }) {
  const [key, setKey] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function submit() {
    setBusy(true); setErr("");
    const r = await call({ action: "oai.connect", key: key.trim() });
    setBusy(false); setKey("");
    if (!r.ok) return setErr(errText(r));
    markModelsStale();
    const o = r.openai || {};
    onDone("Свързано · " + oaiText(o) + (o.credits === "ok" ? " Снимките вече се правят с вашия ключ." : ""), "", o.credits === "ok");
  }
  return (
    <Form title={change ? "Смени OpenAI ключа" : "Свържи OpenAI ключ за снимки"} onClose={onClose} onSubmit={submit} busy={busy} err={err} okLabel="Провери и свържи">
      <ol className="cn-steps" data-testid="conn-oai-howto">
        <li>Заявете API кредитите: в <b>ChatGPT → Settings → Billing</b> („API credits“) със същия имейл като абонамента Pro изберете API организацията и потвърдете. Абонаментът трябва да е платен поне 7 дни; първият месец е пропорционален, неизползваното не се прехвърля.</li>
        <li>В <b>platform.openai.com → API keys</b> (същата организация) натиснете „Create new secret key“ – ключ на проект <code>sk-proj-…</code>. Препоръка: срок на валидност и месечен лимит на разходите.</li>
        <li>Поставете ключа тук. Сървърът го проверява с истинска заявка към OpenAI и казва дали има кредити.</li>
      </ol>
      <div className="info">Ключът е само ваш: пази се криптиран на сървъра, не се показва повече и не се пише в чата. Служи за снимки: когато помолите Тед да направи или промени снимка, той ползва GPT Image с вашите кредити. В чата отговаря {ONYX_NAME} или избраният агент от n8n, не OpenAI.</div>
      <Fld id="cn-ok" label="OpenAI API ключ" hint="Пази се криптиран само на сървъра и не се показва повече."><input id="cn-ok" className="inp" type="password" autoComplete="new-password" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-proj-…" required /></Fld>
    </Form>
  );
}

/* ---------- Anthropic · Real Claude (api/_connectors.js → api/_anthropic.js) ---------- */
const antLine = (o) => [o.key, CREDITS[o.credits] || CREDITS.unknown].filter(Boolean).join(" · ");
const antText = (o) => "Модели: " + ((o.models || []).join(", ") || "—") + " · " + (CREDITS[o.credits] || CREDITS.unknown) + "." + (o.credits !== "ok" && o.note ? " " + o.note : "");
export function AntModal({ change, onClose, onDone }) {
  const [key, setKey] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function submit() {
    setBusy(true); setErr("");
    const r = await call({ action: "ant.connect", key: key.trim() });
    setBusy(false); setKey("");
    if (!r.ok) return setErr(errText(r));
    markModelsStale();
    const o = r.anthropic || {};
    onDone("Свързано · " + antText(o) + (o.credits === "ok" ? " Изберете модел от „Real Claude“ в менюто с модели." : ""), "", o.credits === "ok");
  }
  return (
    <Form title={change ? "Смени ключа на Claude" : "Свържи Real Claude"} onClose={onClose} onSubmit={submit} busy={busy} err={err} okLabel="Провери и свържи">
      <div className="info" data-testid="conn-ant-plan">Абонаментът Claude Pro/Max (claude.ai) не може да се свърже с външни програми – Anthropic не позволява вход с него извън своите приложения. Тед се свързва с <b>API ключ</b> от Claude Console; той се плаща отделно от абонамента (кредити в console.anthropic.com → Billing).</div>
      <ol className="cn-steps" data-testid="conn-ant-howto">
        <li>Влезте в <b>console.anthropic.com</b> (може със същия имейл като в claude.ai) и добавете кредити в <b>Billing</b>.</li>
        <li>В <b>API keys</b> натиснете „Create Key“ – ключ <code>sk-ant-api…</code>. Препоръка: месечен лимит на разходите в Limits.</li>
        <li>Поставете ключа тук. Сървърът го проверява с истинска заявка към Anthropic, показва моделите, до които имате достъп, и дали има кредити.</li>
      </ol>
      <div className="info">Ключът е само ваш: пази се криптиран на сървъра, не се показва повече и не се пише в чата. Тед отговаря с него в своя чат със същите инструменти за CRM – разговорите не влизат в историята на claude.ai.</div>
      <Fld id="cn-ak" label="Anthropic API ключ" hint="Пази се криптиран само на сървъра и не се показва повече."><input id="cn-ak" className="inp" type="password" autoComplete="new-password" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-api03-…" required /></Fld>
    </Form>
  );
}

/* ---------- Моята поща (през /api/email) ---------- */
const FALLBACK_PROVIDERS = [{ id: "gmail", name: "Gmail", hint: "Нужна е „Парола за приложение“ (Google акаунт → Сигурност → Потвърждаване в 2 стъпки → Пароли за приложения)." }, { id: "abv", name: "ABV.bg", hint: "Паролата на пощата." }, { id: "custom", name: "Друг (ръчно)", hint: "Данните за SMTP от вашия доставчик." }];
function EmailModal({ onClose, onDone }) {
  const [prov, setProv] = useState(FALLBACK_PROVIDERS);
  const [f, setF] = useState({ provider: "gmail", email: "", password: "", host: "", port: "465" });
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => { let on = true; (async () => {
    const [p, g] = await Promise.all([call({ action: "email.providers" }), call({ action: "email.get" })]);
    if (!on) return;
    if (p.ok && Array.isArray(p.providers) && p.providers.length) setProv(p.providers);
    if (g.ok && g.settings) setF((x) => ({ ...x, provider: g.settings.provider || x.provider, email: g.settings.email || "", host: g.settings.host || "", port: String(g.settings.port || 465) }));
  })(); return () => { on = false; }; }, []);
  const cur = prov.find((p) => p.id === f.provider) || prov[0];
  async function submit() {
    setBusy(true); setErr("");
    const a = { action: "email.set", provider: f.provider, email: f.email.trim(), password: f.password };
    if (f.provider === "custom") { a.host = f.host.trim(); a.port = Number(f.port) || 465; }
    const r = await call(a);
    setBusy(false);
    if (!r.ok) return setErr(errText(r));
    onDone(r.warning ? "Пощата е записана. " + r.warning : "Пощата е проверена и записана – Тед вече праща от нея след вашето „Да“.");
  }
  return (
    <Form title="Моята поща за изпращане" onClose={onClose} onSubmit={submit} busy={busy} err={err} okLabel="Провери и запази">
      <Fld id="cn-mp" label="Доставчик"><select id="cn-mp" className="inp" value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })}>{prov.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Fld>
      {cur && cur.hint ? <div className="info cn-hint" data-testid="conn-email-hint">{cur.hint}</div> : null}
      <Fld id="cn-me" label="Имейл адрес"><input id="cn-me" className="inp" type="email" autoComplete="off" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="ime@gmail.com" required /></Fld>
      <Fld id="cn-mw" label={f.provider === "gmail" || f.provider === "outlook" || f.provider === "yahoo" ? "Парола за приложение" : f.provider === "domain" ? "API ключ (re_…)" : "Парола"} hint="Пази се само на сървъра и не се показва повече. Празно = запазената парола (ако адресът е същият).">
        <input id="cn-mw" className="inp" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Fld>
      {f.provider === "custom" ? <div className="cn-row"><Fld id="cn-mh" label="SMTP сървър"><input id="cn-mh" className="inp" value={f.host} onChange={(e) => setF({ ...f, host: e.target.value })} placeholder="smtp.example.com" /></Fld>
        <Fld id="cn-mpo" label="Порт"><input id="cn-mpo" className="inp" inputMode="numeric" value={f.port} onChange={(e) => setF({ ...f, port: e.target.value })} /></Fld></div> : null}
    </Form>
  );
}

/* ---------- Meta ---------- */
function MetaModal({ fbApp, onClose, onDone }) {
  const [token, setToken] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [choose, setChoose] = useState(null);
  async function submit() {
    setBusy(true); setErr("");
    const r = await call({ action: "meta.connect", token: token.trim() });
    setBusy(false); setToken("");
    if (!r.ok) return setErr(errText(r));
    if (r.choose) return setChoose(r.choose);
    onDone("Свързано: " + (r.page ? r.page.name : "страницата") + (r.page && r.page.instagram ? " + Instagram @" + r.page.instagram.username : ""));
  }
  async function pick(id) {
    setBusy(true); setErr("");
    const r = await call({ action: "meta.select", page_id: id });
    setBusy(false);
    if (!r.ok) return setErr(errText(r));
    onDone("Свързано: " + r.page.name + (r.page.instagram ? " + Instagram @" + r.page.instagram.username : ""));
  }
  if (choose) return (
    <Modal title="Изберете Facebook страница" onClose={onClose} size="md">
      <div className="mb"><p className="p0">Ключът вижда няколко страници. Изберете тази, с която да работи Тед:</p>
        <div className="cn-list">{choose.map((p) => <button key={p.id} className="cn-pick" onClick={() => pick(p.id)} disabled={busy} data-testid="conn-meta-page"><b>{p.name}</b><small>{p.instagram ? "Instagram @" + p.instagram : "без Instagram"}{p.canPost === false ? " · без право да публикува" : ""}</small></button>)}</div>
        {err ? <div className="err" role="alert"><span>⚠️ {err}</span></div> : null}</div>
    </Modal>
  );
  return (
    <Form title="Свържи Meta (Facebook + Instagram)" onClose={onClose} onSubmit={submit} busy={busy} err={err} okLabel="Провери и свържи">
      <ol className="cn-steps">
        <li>Отворете <b>developers.facebook.com/tools/explorer</b> (Graph API Explorer) с профила, който управлява страницата, или системен потребител в Meta Business Suite.</li>
        <li>Разрешения: <code>pages_show_list</code>, <code>pages_read_engagement</code>, <code>pages_manage_posts</code>; за Instagram и <code>instagram_basic</code>, <code>instagram_content_publish</code>. Натиснете „Generate Access Token“.</li>
        <li>Поставете ключа тук – сървърът го проверява в Facebook. Ако е ключ на профил, ще изберете страницата.</li>
      </ol>
      <div className="info">{fbApp ? "Facebook приложението на агенцията е настроено – ключът на профил се заменя с дълготраен." : "Не е нужно приложение във Vercel. Ключ на профил от Explorer изтича до часове – ключът на страница, взет с дълготраен ключ, или ключ на системен потребител не изтича."}</div>
      <Fld id="cn-mt" label="Ключ за достъп (access token)" hint="Пази се криптиран само на сървъра и не се показва повече."><input id="cn-mt" className="inp" type="password" autoComplete="new-password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="EAAG…" required /></Fld>
    </Form>
  );
}
function MetaPostModal({ page, onClose, onDone }) {
  const [f, setF] = useState({ message: "", photo_url: "", target: "facebook" }), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function submit() {
    setBusy(true); setErr("");
    const r = await call({ action: "meta.publish", message: f.message, photo_url: f.photo_url.trim() || undefined, target: f.target });
    setBusy(false);
    if (!r.ok) return setErr(errText(r));
    onDone("Публикувано" + (r.facebook ? " във Facebook" : "") + (r.instagram ? (r.facebook ? " и" : "") + " в Instagram" : "") + ".", [r.facebook && r.facebook.link, r.instagram && r.instagram.link].filter(Boolean).join("\n"));
  }
  return (
    <Form title={"Публикувай · " + (page ? page.name : "Facebook")} onClose={onClose} onSubmit={submit} busy={busy} err={err} okLabel="Публикувай">
      <Fld id="cn-pt" label="Текст"><textarea id="cn-pt" className="inp cn-ta" rows={5} maxLength={5000} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} placeholder="🏡 Нов имот…" /></Fld>
      <Fld id="cn-pu" label="Линк към снимка (по желание, https)" hint="Instagram изисква снимка."><input id="cn-pu" className="inp" value={f.photo_url} onChange={(e) => setF({ ...f, photo_url: e.target.value })} placeholder="https://…/snimka.jpg" /></Fld>
      <Fld id="cn-pg" label="Къде"><select id="cn-pg" className="inp" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })}>
        <option value="facebook">Facebook страницата</option>{page && page.instagram ? <><option value="instagram">Instagram @{page.instagram.username}</option><option value="both">Facebook и Instagram</option></> : null}</select></Fld>
      <div className="info">Публикува се веднага след „Публикувай“ – видимо за всички.</div>
    </Form>
  );
}

/* ---------- Telegram ---------- */
function TgModal({ onClose, onDone }) {
  const [token, setToken] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function submit() {
    setBusy(true); setErr("");
    const r = await call({ action: "tg.connect", token: token.trim() });
    setBusy(false); setToken("");
    if (!r.ok) return setErr(errText(r));
    onDone("Свързан бот @" + r.bot.username + (r.chat ? "" : ". Сега пишете /start на бота в Telegram и натиснете „Намери чата“."));
  }
  return (
    <Form title="Свържи Telegram бот" onClose={onClose} onSubmit={submit} busy={busy} err={err} okLabel="Провери и свържи">
      <ol className="cn-steps"><li>В Telegram отворете <b>@BotFather</b> → <code>/newbot</code> → име и потребителско име на бота.</li><li>Копирайте ключа (изглежда като <code>123456789:AA…</code>) и го поставете тук.</li><li>После пишете <code>/start</code> на бота и натиснете „Намери чата“.</li></ol>
      <Fld id="cn-tt" label="Ключ на бота" hint="Пази се криптиран само на сървъра и не се показва повече."><input id="cn-tt" className="inp" type="password" autoComplete="new-password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456789:AA…" required /></Fld>
    </Form>
  );
}

/* ---------- n8n ---------- */
function HookModal({ onClose, onDone }) {
  const [f, setF] = useState({ name: "", url: "" }), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function submit() {
    setBusy(true); setErr("");
    const r = await call({ action: "hooks.add", name: f.name.trim(), url: f.url.trim() });
    setBusy(false);
    if (!r.ok) return setErr(errText(r));
    onDone("Добавена: " + r.hook.name + " – натиснете „Тест“.");
  }
  return (
    <Form title="Добави автоматизация (n8n webhook)" onClose={onClose} onSubmit={submit} busy={busy} err={err} okLabel="Добави">
      <div className="info">В n8n ({N8N.replace("https://", "")}) добавете възел „Webhook“ (метод POST), активирайте работния поток и копирайте „Production URL“. Става и всеки друг https webhook (Make, Zapier…).</div>
      <Fld id="cn-hn" label="Име"><input id="cn-hn" className="inp" maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Напр. Нов клиент → таблица" required /></Fld>
      <Fld id="cn-hu" label="Адрес (https)" hint="Пази се криптиран; вътрешни адреси и пренасочвания не се приемат."><input id="cn-hu" className="inp" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder={N8N + "/webhook/…"} required /></Fld>
    </Form>
  );
}
function RunModal({ hook, onClose, onDone }) {
  const [payload, setPayload] = useState('{\n  "client": "",\n  "phone": "",\n  "note": ""\n}'), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function submit() {
    try { if (payload.trim()) JSON.parse(payload); } catch { return setErr("Данните не са валиден JSON."); }
    setBusy(true); setErr("");
    const r = await call({ action: "hooks.run", id: hook.id, payload: payload.trim() || "{}" });
    setBusy(false);
    if (!r.ok) return setErr(errText(r));
    onDone(r);
  }
  return (
    <Form title={"Пусни · " + hook.name} onClose={onClose} onSubmit={submit} busy={busy} err={err} okLabel="Пусни">
      <Fld id="cn-rp" label="Данни (JSON)" hint={"Изпращат се с POST до " + hook.target + "."}><textarea id="cn-rp" className="inp cn-ta mono" rows={8} value={payload} onChange={(e) => setPayload(e.target.value)} spellCheck={false} /></Fld>
    </Form>
  );
}

/* ---------- MCP ---------- */
function McpModal({ onClose, onDone }) {
  const [f, setF] = useState({ name: "", url: "", auth: "none", token: "", header_name: "X-API-Key", header_value: "" }), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function submit() {
    setBusy(true); setErr("");
    const a = { action: "mcp.add", name: f.name.trim(), url: f.url.trim() };
    if (f.auth === "bearer") a.token = f.token.trim();
    if (f.auth === "header") { a.header_name = f.header_name.trim(); a.header_value = f.header_value.trim(); }
    const r = await call(a);
    setBusy(false);
    if (!r.ok) return setErr(errText(r));
    onDone("Свързан: " + r.server.name + (r.server.server && r.server.server.name ? " (" + r.server.server.name + ")" : "") + " · " + (r.server.tools || []).length + " инструмента");
  }
  return (
    <Form title="Свържи MCP сървър по линк" onClose={onClose} onSubmit={submit} busy={busy} err={err} okLabel="Свържи">
      <div className="info">MCP (Model Context Protocol) през HTTP: поставете адреса на сървъра. Тед проверява връзката и показва инструментите му. n8n също има MCP достъп (n8n → Settings → MCP Access).</div>
      <Fld id="cn-cn" label="Име (по желание)"><input id="cn-cn" className="inp" maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Напр. n8n на агенцията" /></Fld>
      <Fld id="cn-cu" label="Адрес (https)"><input id="cn-cu" className="inp" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://…/mcp" required /></Fld>
      <Fld id="cn-ca" label="Достъп"><select id="cn-ca" className="inp" value={f.auth} onChange={(e) => setF({ ...f, auth: e.target.value })}><option value="none">Без ключ</option><option value="bearer">Bearer ключ</option><option value="header">Собствена заглавка</option></select></Fld>
      {f.auth === "bearer" ? <Fld id="cn-ct" label="Bearer ключ" hint="Пази се криптиран само на сървъра."><input id="cn-ct" className="inp" type="password" autoComplete="new-password" value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} /></Fld> : null}
      {f.auth === "header" ? <div className="cn-row"><Fld id="cn-chn" label="Заглавка"><input id="cn-chn" className="inp" value={f.header_name} onChange={(e) => setF({ ...f, header_name: e.target.value })} /></Fld>
        <Fld id="cn-chv" label="Стойност"><input id="cn-chv" className="inp" type="password" autoComplete="new-password" value={f.header_value} onChange={(e) => setF({ ...f, header_value: e.target.value })} /></Fld></div> : null}
    </Form>
  );
}
function skeleton(schema) {
  const p = schema && schema.properties && typeof schema.properties === "object" ? schema.properties : {};
  const o = {}; Object.keys(p).slice(0, 20).forEach((k) => { const t = p[k] && p[k].type; o[k] = t === "number" || t === "integer" ? 0 : t === "boolean" ? false : t === "array" ? [] : t === "object" ? {} : ""; });
  return JSON.stringify(o, null, 2);
}
function McpCallModal({ server, tool, onClose }) {
  const [args, setArgs] = useState(skeleton(tool.schema)), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [res, setRes] = useState(null);
  async function submit() {
    try { if (args.trim()) JSON.parse(args); } catch { return setErr("Аргументите не са валиден JSON."); }
    setBusy(true); setErr(""); setRes(null);
    const r = await call({ action: "mcp.call", id: server.id, tool: tool.name, args: args.trim() || "{}" });
    setBusy(false);
    if (!r.ok) return setErr(errText(r));
    setRes(r);
  }
  return (
    <Form title={tool.title || tool.name} onClose={onClose} onSubmit={submit} busy={busy} err={err} okLabel="Извикай" size="md">
      <p className="p0 cn-desc">{tool.description || "Без описание."}{tool.readOnly ? " · само четене" : " · може да променя данни в " + server.name}</p>
      <Fld id="cn-ma" label="Аргументи (JSON)"><textarea id="cn-ma" className="inp cn-ta mono" rows={7} value={args} onChange={(e) => setArgs(e.target.value)} spellCheck={false} /></Fld>
      {res ? <Out r={{ ok: !res.is_error, text: res.is_error ? "Инструментът върна грешка:" : "Резултат:", pre: res.text + (res.truncated ? "\n…" : "") }} /> : null}
    </Form>
  );
}

/* ---------- Сайт с вход (облачния браузър на Дот) ---------- */
function SiteModal({ onClose, onDone }) {
  const [url, setUrl] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [v, setV] = useState(null), [vals, setVals] = useState({}), [pc, setPc] = useState(false);
  async function open() {
    const u = url.trim(); if (!u) return;
    setBusy(true); setErr(""); setV(null);
    const r = await cloud({ action: "agent", device: "desktop", url: /^https?:\/\//i.test(u) ? u : "https://" + u, goal: "Отвори страницата за вход в " + u + " и спри на формата за вход (action=login). Не въвеждай нищо и не натискай „Вход“." });
    setBusy(false);
    if (!r.ok) return setErr(errText(r));
    setV(r);
  }
  async function signin() {
    setBusy(true); setErr("");
    const r = await cloud({ action: "signin", device: "desktop", fields: v.login.fields.map((f) => ({ i: f.i, value: vals[f.i] || "" })), submit: v.login.submit });
    setVals({}); setBusy(false);
    if (!r.ok) return setErr(errText(r));
    setV({ ...r, signedIn: true });
  }
  if (pc) return <CloudComputer name="Дот" device="desktop" controlling live={v && v.shot ? v : null} toast={(t) => setErr(String(t || ""))} onTakeover={() => {}} onReturn={() => { setPc(false); onDone("Сесията е запазена криптирана."); }} onClose={() => { setPc(false); onDone(""); }} />;
  const login = v && v.status === "login" && v.login && v.login.fields && v.login.fields.length ? v.login : null;
  return (
    <Modal title="Сайт с вход (облачния браузър на Дот)" onClose={onClose} size="md" foot={<><button className="b" onClick={onClose}>Затвори</button>{v && v.signedIn ? <button className="b wine" onClick={() => onDone("Входът е запазен – Дот вече влиза сам в този сайт.")} data-testid="conn-site-done">Готово</button> : null}</>}>
      <div className="mb cn-form">
        <div className="info">Дот отваря сайта в облачния браузър. Имейлът и паролата се въвеждат веднъж в частната форма – отиват направо в полетата на сайта и не се пазят; пази се само сесията (бисквитките), криптирана за вас.</div>
        <form className="cn-inline" onSubmit={(e) => { e.preventDefault(); if (!busy) open(); }}>
          <input className="inp" aria-label="Сайт или приложение (домейн)" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="напр. imot.bg или https://www.olx.bg/account" data-testid="conn-site-url" />
          <button className="b wine" type="submit" disabled={busy || !url.trim()}>{busy && !v ? <i className="spin" /> : null}Отвори входа</button>
        </form>
        {busy && !v ? <div className="cn-out muted"><i className="spin" />Дот отваря страницата за вход…</div> : null}
        {v && v.shot ? <img className="cn-shot" src={v.shot} alt={"Екранът на облачния браузър: " + (v.title || "")} /> : null}
        {login ? (
          <form className="cn-login" onSubmit={(e) => { e.preventDefault(); if (!busy) signin(); }} data-testid="conn-site-login">
            <b><Icon n="lock" cls="sm16" />Вход в {login.domain || "сайта"}</b>
            {login.fields.map((f) => <label key={f.i} className="fld"><span>{f.label}</span><input className="inp" type={f.secret ? "password" : "text"} autoComplete={f.secret ? "current-password" : "username"} value={vals[f.i] || ""} onChange={(e) => setVals((x) => ({ ...x, [f.i]: e.target.value }))} /></label>)}
            <button className="b wine" type="submit" disabled={busy} data-testid="conn-site-signin">{busy ? <i className="spin" /> : null}Влез</button>
          </form>
        ) : v && !v.signedIn ? <p className="p0 cn-desc">{v.answer || "Формата за вход не беше открита автоматично."} Можете да поемете управлението и да влезете сами.</p> : null}
        {v && v.signedIn ? <Out r={{ ok: true, text: "Входът е изпратен. Ако на екрана сте влезли – натиснете „Готово“; ако сайтът иска код, поемете управлението." }} /> : null}
        {v ? <button className="b" onClick={() => setPc(true)}><Icon n="monitor" />Поеми управлението</button> : null}
        {err ? <div className="err" role="alert"><span>⚠️ {err}</span></div> : null}
      </div>
    </Modal>
  );
}

/* ================================================================== раздел „Конектори“ */
export default function Connectors() {
  const [L, setL] = useState({ loading: true });
  const [sites, setSites] = useState({ loading: true, items: [] });
  const [modal, setModal] = useState(null);
  const [out, setOut] = useState({}); // карта → {ok, text, pre} | {busy}
  const [posts, setPosts] = useState(null);
  const [tools, setTools] = useState({}); // mcp id → отворен
  const [msg, setMsg] = useState("");
  const [ask, setAsk] = useState(null);

  async function load() {
    setL((x) => ({ ...x, loading: true, error: "" }));
    const r = await call({ action: "list" });
    setL(r.ok ? r : { loading: false, error: errText(r) });
  }
  async function loadSites() {
    const r = await call({ action: "sites.list" });
    setSites(r.ok ? { items: r.sites || [] } : { items: [], error: errText(r) });
  }
  useEffect(() => { load(); loadSites(); }, []);
  const put = (k, v) => setOut((o) => ({ ...o, [k]: v }));
  const done = (k) => (text, pre, good) => { setModal(null); if (text) put(k, { ok: good !== false, text, pre }); load(); };
  async function run(k, busyText, a, ok) {
    put(k, { busy: busyText });
    const r = await call(a);
    put(k, r.ok ? { ok: true, ...ok(r) } : { ok: false, text: errText(r) });
    return r;
  }
  const loading = !!L.loading && !L.email;
  const S = (k) => (loading ? { loading: true } : L[k] || { status: "off" });
  const em = S("email"), meta = S("meta"), tg = S("telegram"), hk = S("hooks"), mc = S("mcp"), oa = S("openai"), an = S("anthropic");
  const oaOn = oa.status === "connected" || (oa.status === "error" && !!oa.key);
  const anOn = an.status === "connected" || (an.status === "error" && !!an.key);

  return (
    <section className="cn-sec" data-testid="connectors">
      <div className="cn-h"><div><h2>Конектори</h2><p>Свържете веднъж – после Тед работи през тях. Ключовете се въвеждат само тук, пазят се криптирани на сървъра и не се показват повече.</p></div>
        <button className="b" onClick={() => { load(); loadSites(); }} disabled={!!L.loading} data-testid="conn-refresh">{L.loading ? <i className="spin" /> : <Icon n="refresh" />}Обнови</button></div>
      {L.error ? <div className="err" role="alert"><span>⚠️ {L.error}</span><button className="b" onClick={load}><Icon n="refresh" />Опитай пак</button></div> : null}
      <div className="ted-connection-list">

        <Card id="openai" icon="sparkle" name="OpenAI · ключ за снимки" s={oa} account={oaiLine(oa)}
          desc={"За снимки: с вашия OpenAI ключ Тед прави и променя снимки с GPT Image (от API кредитите на ChatGPT Pro). В чата отговаря " + ONYX_NAME + " или агент от n8n."}
          acts={!oaOn ? <button className="b wine" onClick={() => setModal({ k: "oai" })} data-testid="conn-oai-connect">Свържи</button> : <>
            <button className="b" onClick={() => run("oai", "Проверявам ключа и кредитите в OpenAI…", { action: "check", id: "openai" }, (x) => ({ ok: x.openai.credits === "ok", text: (x.openai.credits === "ok" ? "Работи · " : "Ключът е валиден, но ") + oaiText(x.openai) })).then(load)} data-testid="conn-oai-check"><Icon n="refresh" />Провери</button>
            <button className="b" onClick={() => setModal({ k: "oai", change: true })} data-testid="conn-oai-change">Смени ключа</button>
            <button className="b ghost" onClick={() => setAsk({ text: "Да прекъсна ли OpenAI? Ключът се изтрива от сървъра и снимките вече няма да се правят с него.", ok: "Прекъсни", fn: async () => { await run("oai", "Прекъсвам…", { action: "oai.disconnect" }, () => ({ text: "OpenAI е прекъснат – ключът е изтрит от сървъра." })); markModelsStale(); load(); } })} data-testid="conn-oai-disconnect">Прекъсни</button></>}>
          {oa.status === "connected" ? <div className={"cn-oai" + (oa.credits === "ok" ? "" : " warn")} data-testid="conn-oai-info"><span>{(oa.models || []).length ? "Модели: " + oa.models.join(", ") : "Моделите се показват след проверка"}</span>{(oa.image || []).length ? <span>Снимки: {oa.image[0]}</span> : null}{oa.credits !== "ok" ? <span className="cn-oai-w">{oa.note || CREDITS[oa.credits] || CREDITS.unknown}</span> : null}</div> : null}
          <Out r={out.oai} />
        </Card>

        {/* Claude с личен ключ вече не се избира в чата: картата стои само при запазен ключ, за да може да се изтрие. */}
        {REAL_GPT || anOn ? <Card id="anthropic" icon="sparkle" name={REAL_GPT ? "Anthropic · Real Claude" : "Anthropic · запазен ключ"} s={an} account={antLine(an)}
          desc={REAL_GPT ? "Claude в чата на Тед с вашия API ключ от Claude Console – моделите, до които има достъп вашият ключ, със същите инструменти за CRM." : "Ключът вече не се ползва в чата на Тед. Можете да го прекъснете – изтрива се от сървъра."}
          acts={!anOn ? <button className="b wine" onClick={() => setModal({ k: "ant" })} data-testid="conn-ant-connect">Свържи</button> : <>
            <button className="b" onClick={() => run("ant", "Проверявам ключа и кредитите в Anthropic…", { action: "check", id: "anthropic" }, (x) => ({ ok: x.anthropic.credits === "ok", text: (x.anthropic.credits === "ok" ? "Работи · " : "Ключът е валиден, но ") + antText(x.anthropic) })).then(() => { markModelsStale(); load(); })} data-testid="conn-ant-check"><Icon n="refresh" />Провери</button>
            {REAL_GPT ? <button className="b" onClick={() => setModal({ k: "ant", change: true })} data-testid="conn-ant-change">Смени ключа</button> : null}
            <button className="b ghost" onClick={() => setAsk({ text: "Да прекъсна ли Claude? Ключът се изтрива от сървъра.", ok: "Прекъсни", fn: async () => { await run("ant", "Прекъсвам…", { action: "ant.disconnect" }, () => ({ text: "Claude е прекъснат – ключът е изтрит от сървъра." })); markModelsStale(); load(); } })} data-testid="conn-ant-disconnect">Прекъсни</button></>}>
          {an.status === "connected" ? <div className={"cn-oai" + (an.credits === "ok" ? "" : " warn")} data-testid="conn-ant-info"><span>{(an.models || []).length ? "Модели: " + an.models.join(", ") : "Моделите се показват след проверка"}</span>{an.credits !== "ok" ? <span className="cn-oai-w">{an.note || CREDITS[an.credits] || CREDITS.unknown}</span> : null}</div> : null}
          <Out r={out.ant} />
        </Card> : null}

        <Card id="email" icon="mail" name="Моята поща (Gmail, ABV…)" s={em} account={(em.account || "") + (em.provider ? " · " + em.provider : "")}
          desc={"Изпращане от вашата поща – Тед праща имейли с документи след вашето „Да“." + (em.agency ? " Без своя поща праща от общата поща на агенцията." : "")}
          acts={<>
            <button className={"b" + (em.status === "connected" ? "" : " wine")} onClick={() => setModal({ k: "email" })} data-testid="conn-email-connect">{em.status === "connected" ? "Промени" : "Свържи"}</button>
            {em.status === "connected" ? <>
              <button className="b" onClick={async () => { put("email", { busy: "Пращам тестово писмо до вас…" }); const g = await call({ action: "email.get" }); if (!g.ok || !g.settings) return put("email", { ok: false, text: errText(g) }); const r = await call({ action: "email.test", provider: g.settings.provider, email: g.settings.email, password: "" }); put("email", r.ok ? { ok: true, text: "Работи – тестово писмо е изпратено до " + (r.sent_to || g.settings.email) + "." } : { ok: false, text: errText(r) }); }} data-testid="conn-email-check"><Icon n="refresh" />Провери</button>
              <button className="b ghost" onClick={() => setAsk({ text: "Да прекъсна ли връзката с пощата? Паролата се изтрива от сървъра.", ok: "Прекъсни", fn: async () => { await run("email", "Прекъсвам…", { action: "email.delete" }, () => ({ text: "Пощата е прекъсната." })); load(); } })}>Прекъсни</button>
            </> : null}</>}>
          <Out r={out.email} />
        </Card>

        <Card id="meta" icon="bubble" name="Meta · Facebook и Instagram" s={meta} account={meta.page ? meta.page.name + (meta.page.instagram ? " · Instagram @" + meta.page.instagram.username : "") : ""}
          desc="Facebook страница и свързан Instagram Business: публикации, коментари, публикуване."
          acts={<>
            {meta.status !== "connected" ? <button className="b wine" onClick={() => setModal({ k: "meta" })} data-testid="conn-meta-connect">Свържи</button> : <>
              <button className="b" onClick={async () => { const r = await run("meta", "Чета публикациите…", { action: "meta.posts", limit: 5 }, (x) => ({ text: (x.posts || []).length + " последни публикации" })); if (r.ok) setPosts(r.posts || []); }} data-testid="conn-meta-posts"><Icon n="doc" />Публикации</button>
              <button className="b wine" onClick={() => setModal({ k: "metapost" })} data-testid="conn-meta-publish"><Icon n="up" />Публикувай</button>
              <button className="b" onClick={() => run("meta", "Проверявам…", { action: "check", id: "meta" }, (x) => ({ text: "Работи · " + x.page.name + (x.page.fans != null ? " · " + Number(x.page.fans).toLocaleString("bg-BG") + " харесвания" : "") }))} data-testid="conn-meta-check"><Icon n="refresh" />Провери</button>
              <button className="b ghost" onClick={() => setAsk({ text: "Да прекъсна ли връзката с Facebook? Ключът се изтрива от сървъра.", ok: "Прекъсни", fn: async () => { await run("meta", "Прекъсвам…", { action: "meta.disconnect" }, () => ({ text: "Meta е прекъсната." })); setPosts(null); load(); } })}>Прекъсни</button>
            </>}</>}>
          {meta.status === "choose" ? <div className="cn-list">{(meta.choose || []).map((p) => <button key={p.id} className="cn-pick" onClick={() => run("meta", "Свързвам…", { action: "meta.select", page_id: p.id }, (x) => ({ text: "Свързано: " + x.page.name })).then(load)} data-testid="conn-meta-page"><b>{p.name}</b><small>{p.instagram ? "Instagram @" + p.instagram : "без Instagram"}</small></button>)}</div> : null}
          <Out r={out.meta} />
          {posts ? <ul className="cn-posts" data-testid="conn-meta-postlist">{posts.length ? posts.map((p) => <li key={p.id}><a href={p.link} target="_blank" rel="noopener noreferrer">{p.text || "(без текст)"}</a><small>{fmt(p.at)} · {p.comments_total} коментара</small>
            {p.comments.length ? <ul>{p.comments.map((c, i) => <li key={i}><b>{c.from || "—"}:</b> {c.text}</li>)}</ul> : null}</li>) : <li>Няма публикации.</li>}</ul> : null}
        </Card>

        <Card id="hooks" icon="sliders" name="n8n · Автоматизации" s={hk} account={(hk.items || []).length + " " + ((hk.items || []).length === 1 ? "автоматизация" : "автоматизации")}
          desc={"Пускайте свои работни потоци в n8n (" + N8N.replace("https://", "") + ") или всеки https webhook."}
          acts={<button className={"b" + ((hk.items || []).length ? "" : " wine")} onClick={() => setModal({ k: "hook" })} data-testid="conn-hook-add"><Icon n="plus" />Добави</button>}>
          {(hk.items || []).map((h) => (
            <div className="cn-item" key={h.id} data-hook={h.name}>
              <div className="tx"><b>{h.name}</b><small>{h.target}{h.last ? " · последно: HTTP " + h.last.status + " · " + fmt(h.last.at) : ""}</small></div>
              <button className="b cn-sm" onClick={() => run("hook:" + h.id, "Пращам тестови данни…", { action: "hooks.test", id: h.id }, (x) => ({ ok: x.success, text: "HTTP " + x.status + " · " + x.ms + " ms", pre: x.response ? pretty(x.response) + (x.truncated ? "\n…" : "") : "" })).then(load)} data-testid="conn-hook-test">Тест</button>
              <button className="b cn-sm wine" onClick={() => setModal({ k: "run", hook: h })} data-testid="conn-hook-run"><Icon n="play" />Пусни</button>
              <button className="ibtn cn-x" aria-label={"Премахни " + h.name} onClick={() => setAsk({ text: "Да премахна ли „" + h.name + "“?", ok: "Премахни", fn: async () => { await call({ action: "hooks.remove", id: h.id }); load(); } })}><Icon n="trash" /></button>
              <Out r={out["hook:" + h.id]} />
            </div>
          ))}
        </Card>

        <Card id="telegram" icon="chat" name="Telegram бот" s={tg} account={tg.bot ? "@" + tg.bot.username + (tg.chat ? " → " + tg.chat.title : " · чатът не е намерен") : ""}
          desc="Ваш бот от @BotFather – Тед праща съобщения до вас или до групата на екипа."
          acts={tg.status !== "connected" ? <button className="b wine" onClick={() => setModal({ k: "tg" })} data-testid="conn-tg-connect">Свържи</button> : <>
            <button className="b" onClick={() => run("tg", "Търся чата…", { action: "tg.find_chat" }, (x) => ({ text: "Чат: " + x.chat.title })).then(load)} data-testid="conn-tg-find"><Icon n="search" />Намери чата</button>
            <button className="b" onClick={() => run("tg", "Проверявам…", { action: "check", id: "telegram" }, (x) => ({ text: "Работи · @" + x.bot.username }))} data-testid="conn-tg-check"><Icon n="refresh" />Провери</button>
            <button className="b ghost" onClick={() => setAsk({ text: "Да прекъсна ли бота? Ключът се изтрива от сървъра.", ok: "Прекъсни", fn: async () => { await run("tg", "Прекъсвам…", { action: "tg.disconnect" }, () => ({ text: "Ботът е прекъснат." })); load(); } })}>Прекъсни</button></>}>
          {tg.status === "connected" && tg.chat ? (
            <form className="cn-inline" onSubmit={async (e) => { e.preventDefault(); const t = msg.trim(); if (!t) return; const r = await run("tg", "Пращам…", { action: "tg.send", text: t }, () => ({ text: "Изпратено до " + tg.chat.title + "." })); if (r.ok) setMsg(""); }}>
              <input className="inp" value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={4096} placeholder={"Съобщение до " + tg.chat.title + "…"} aria-label="Съобщение в Telegram" data-testid="conn-tg-text" />
              <button className="b wine" type="submit" disabled={!msg.trim()} data-testid="conn-tg-send">Изпрати</button>
            </form>
          ) : null}
          <Out r={out.tg} />
        </Card>

        <Card id="mcp" icon="plug" name="MCP по линк" s={mc} account={(mc.items || []).map((m) => m.name).join(", ")}
          desc="Свържете MCP сървър по адрес – Тед вижда инструментите му и ги извиква."
          acts={<button className={"b" + ((mc.items || []).length ? "" : " wine")} onClick={() => setModal({ k: "mcp" })} data-testid="conn-mcp-add"><Icon n="plus" />Добави</button>}>
          {(mc.items || []).map((m) => (
            <div className="cn-item" key={m.id} data-mcp={m.name}>
              <div className="tx"><b>{m.name}</b><small>{m.target} · {m.server && m.server.name ? m.server.name + (m.server.version ? " " + m.server.version : "") + " · " : ""}{(m.tools || []).length} инструмента · {m.auth}</small></div>
              <button className="b cn-sm" onClick={() => setTools((t) => ({ ...t, [m.id]: !t[m.id] }))} aria-expanded={!!tools[m.id]} data-testid="conn-mcp-tools">Инструменти</button>
              <button className="b cn-sm" onClick={() => run("mcp:" + m.id, "Проверявам…", { action: "check", id: "mcp", item: m.id }, (x) => ({ text: "Работи · " + (x.server.tools || []).length + " инструмента" })).then(load)} data-testid="conn-mcp-check"><Icon n="refresh" />Провери</button>
              <button className="ibtn cn-x" aria-label={"Премахни " + m.name} onClick={() => setAsk({ text: "Да премахна ли MCP сървъра „" + m.name + "“?", ok: "Премахни", fn: async () => { await call({ action: "mcp.remove", id: m.id }); load(); } })}><Icon n="trash" /></button>
              <Out r={out["mcp:" + m.id]} />
              {tools[m.id] ? <ul className="cn-tools">{(m.tools || []).map((t) => <li key={t.name}><div><b>{t.title || t.name}</b>{t.readOnly ? <em> · само четене</em> : null}<small>{t.description}</small></div>
                <button className="b cn-sm" onClick={() => setModal({ k: "mcpcall", server: m, tool: t })} data-testid="conn-mcp-call">Извикай</button></li>)}{!(m.tools || []).length ? <li>Сървърът не обяви инструменти.</li> : null}</ul> : null}
            </div>
          ))}
        </Card>

        <Card id="sites" icon="lock" name="Сайтове с вход" s={sites.loading ? { loading: true } : sites.error ? { status: "error", error: sites.error } : { status: sites.items.length ? "connected" : "off" }}
          account={sites.items.map((x) => x.domain).slice(0, 4).join(", ")}
          desc="Сайт или приложение с домейн, имейл и парола – вход веднъж в облачния браузър на Дот, после го ползва сам."
          acts={<button className={"b" + (sites.items.length ? "" : " wine")} onClick={() => setModal({ k: "site" })} data-testid="conn-site-add"><Icon n="plus" />Добави вход</button>}>
          {sites.items.map((x) => (
            <div className="cn-item" key={x.domain} data-site={x.domain}>
              <div className="tx"><b>{x.domain}</b><small>{x.cookies} бисквитки{x.current ? " · отворен последно" : ""}</small></div>
              <button className="b cn-sm ghost" onClick={() => setAsk({ text: "Да забрави ли Дот входа в " + x.domain + "? Бисквитките на сайта се изтриват от сесията.", ok: "Забрави", fn: async () => { const r = await call({ action: "sites.forget", domain: x.domain }); if (r.ok) setSites({ items: r.sites || [] }); else put("sites", { ok: false, text: errText(r) }); } })} data-testid="conn-site-forget">Забрави</button>
            </div>
          ))}
          <Out r={out.sites} />
        </Card>
      </div>

      {modal && modal.k === "oai" ? <OaiModal change={!!modal.change} onClose={() => setModal(null)} onDone={done("oai")} /> : null}
      {modal && modal.k === "ant" ? <AntModal change={!!modal.change} onClose={() => setModal(null)} onDone={done("ant")} /> : null}
      {modal && modal.k === "email" ? <EmailModal onClose={() => setModal(null)} onDone={done("email")} /> : null}
      {modal && modal.k === "meta" ? <MetaModal fbApp={!!meta.fb_app} onClose={() => { setModal(null); load(); }} onDone={done("meta")} /> : null}
      {modal && modal.k === "metapost" ? <MetaPostModal page={meta.page} onClose={() => setModal(null)} onDone={done("meta")} /> : null}
      {modal && modal.k === "tg" ? <TgModal onClose={() => setModal(null)} onDone={done("tg")} /> : null}
      {modal && modal.k === "hook" ? <HookModal onClose={() => setModal(null)} onDone={done("hooks")} /> : null}
      {modal && modal.k === "run" ? <RunModal hook={modal.hook} onClose={() => setModal(null)} onDone={(x) => { const h = modal.hook; setModal(null); put("hook:" + h.id, { ok: x.success, text: "Пуснато · HTTP " + x.status + " · " + x.ms + " ms", pre: x.response ? pretty(x.response) + (x.truncated ? "\n…" : "") : "" }); load(); }} /> : null}
      {modal && modal.k === "mcp" ? <McpModal onClose={() => setModal(null)} onDone={done("mcp")} /> : null}
      {modal && modal.k === "mcpcall" ? <McpCallModal server={modal.server} tool={modal.tool} onClose={() => setModal(null)} /> : null}
      {modal && modal.k === "site" ? <SiteModal onClose={() => { setModal(null); loadSites(); }} onDone={(t) => { setModal(null); if (t) put("sites", { ok: true, text: t }); loadSites(); }} /> : null}
      {ask ? <Confirm text={ask.text} okLabel={ask.ok} onYes={ask.fn} onClose={() => setAsk(null)} /> : null}
    </section>
  );
}
