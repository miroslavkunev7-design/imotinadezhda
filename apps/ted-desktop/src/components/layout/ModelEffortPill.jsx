import React, { useEffect, useState } from "react";
import Icon from "../Icon.jsx";
import { It, Pop } from "../ui.jsx";
import { ted } from "../../bridge.js";
import { EFFORTS, ENGINE_NOTE, RG_LIMITS, effortName, provEm } from "../../lib/consts.js";
import { OWN_NOTE, families, isAnt, isN8n, isOwn, takeModelsStale } from "../../lib/ownModels.js";

// A row that opens its own list in place (Llama ›, Тед (n8n) ›, Real GPT ›, Real Claude ›). A plain button with the
// menu-item look: no buttons inside it. dot: "on" (зелено – реално свързано), "warn" (ключът спря да работи), "off".
function Acc({ id, em, title, sub, dot, right, open, onClick, children }) {
  return (
    <div className={"acc" + (open ? " open" : "")} data-acc={id}>
      <button className="it acc-h" role="menuitem" aria-expanded={children ? !!open : undefined} data-testid={"acc-" + id} onClick={onClick} title={typeof sub === "string" ? sub : undefined}>
        <span className="em">{em}</span>
        <span className="tx"><span className="acc-t">{title}{dot ? <i className={"live-dot " + dot} data-testid={"dot-" + id} aria-label={dot === "on" ? "свързано" : dot === "warn" ? "има проблем" : "не е свързано"} /> : null}</span>{sub ? <small>{sub}</small> : null}</span>
        {right}
        {children ? <Icon n="chevR" cls="acc-chev" /> : null}
      </button>
      {open && children ? <div className="acc-b" role="group" aria-label={typeof title === "string" ? title : undefined}>{children}</div> : null}
    </div>
  );
}
const n = (k) => k + (k === 1 ? " модел" : " модела");

// The model list: shared by the top-bar model button („Тед ▾“ / „Real GPT · … ▾“) and „Разширени → Модел ›“.
// Сървърът: „По подразбиране“, единичните модели направо, семействата (Llama, Gemini, ChatGPT, Claude…) като падащи
// менюта, „Тед (n8n) ›“. После „Real GPT“ и „Real Claude“: „Свържи“ отваря истинското свързване, зелената точка свети само
// при реално свързан акаунт/ключ (състоянието идва от сървъра), а натиснати показват моделите, достъпни за вашия акаунт.
export function ModelItems({ m, close }) {
  const { S, patch, models, modelsErr, refreshModels, rg, rgModels, rgErr, loadRgModels, openRealGpt, rgSignOut, manageUsage } = m;
  const keys = m.modelKeys || {};
  const connectKey = m.connectKey || (() => {});
  // A key was connected/removed in Плъгини → Конектори: once a fresh list from the server (not MAIN's cache).
  useEffect(() => { if (takeModelsStale() && refreshModels) refreshModels(true); }, []);
  const n8n = models.filter(isN8n), own = models.filter(isOwn), ant = models.filter(isAnt);
  const base = models.filter((x) => !isOwn(x) && !isAnt(x) && !isN8n(x));
  const fams = families(base);
  const onServer = (x) => S.engine === "server" && S.model === x.id;
  const planOn = !ted.web && !!rg.connected;
  const oaiKey = keys.openai || (own.length ? "connected" : "off"), antKey = keys.anthropic || (ant.length ? "connected" : "off");
  const gptOn = planOn || oaiKey === "connected", claudeOn = antKey === "connected";
  const gptSel = (S.engine === "realgpt" && planOn) || own.some(onServer), claudeSel = ant.some(onServer);
  // Отворено: групата с избрания модел, а Real GPT – и когато има проблем за решаване (планът не е разрешен, грешка).
  const [open, setOpen] = useState(() => {
    const o = {};
    fams.forEach((f) => { if (f.models.some(onServer)) o["f-" + f.id] = true; });
    if (n8n.some(onServer)) o.n8n = true;
    if (gptSel || (planOn && rg.planEnabled === false) || (planOn && rgErr)) o.realgpt = true;
    if (claudeSel) o.claude = true;
    return o;
  });
  const flip = (k) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const item = (x, prov) => <It key={x.id} em={provEm(x.provider)} title={x.name} sub={[x.note, x.vision ? "снимки" : "", x.pdf ? "PDF" : ""].filter(Boolean).join(" · ")} prov={prov || x.provider} check={onServer(x)} onClick={() => { patch({ engine: "server", model: x.id }); close(); }} />;
  const picked = (list) => { const x = list.find(onServer); return x ? " · избран: " + x.name : ""; };
  const connectGpt = () => { close(); if (ted.web) connectKey("oai", oaiKey === "error"); else openRealGpt(); };
  return <>
    <div className="grp">Тед Асистент · Сървър</div>
    <div className="grp-note" data-testid="engine-note-server">{ENGINE_NOTE.server}</div>
    <It em="🤖" title="По подразбиране" sub="моделът, който сървърът на Тед избира сам" check={S.engine === "server" && !S.model} onClick={() => { patch({ engine: "server", model: "" }); close(); }} />
    {fams.map((f) => f.models.length < 2 ? f.models.map((x) => item(x))
      : <Acc key={f.id} id={"f-" + f.id} em={f.em || provEm(f.models[0].provider)} title={f.name} sub={n(f.models.length) + picked(f.models)} open={open["f-" + f.id]} onClick={() => flip("f-" + f.id)}>{f.models.map((x) => item(x))}</Acc>)}
    {n8n.length ? <Acc id="n8n" em="🧩" title="Тед (n8n)" sub={"агентът на Тед от n8n · " + n(n8n.length) + picked(n8n)} open={open.n8n} onClick={() => flip("n8n")}>
      <div className="grp-note" data-testid="engine-note-n8n">Отговаря агентът на Тед в n8n – същият като в чата на сайта, със същите инструменти за CRM. Ако n8n не отговаря, Тед продължава с вградения модел и го казва.</div>
      {n8n.map((x) => item(x, "n8n"))}
    </Acc> : null}
    {modelsErr ? <div className="info pop-info">Списъкът с модели не се зареди: {modelsErr} <button className="lnk" onClick={refreshModels}>Опитай отново</button></div> : null}

    <div className="grp" data-testid="grp-real">Вашите акаунти</div>
    {!gptOn ? <Acc id="realgpt" em="✴️" title="Real GPT" dot={oaiKey === "error" ? "warn" : "off"}
      sub={oaiKey === "error" ? "OpenAI ключът спря да работи – въведете нов" : ted.web ? "Свържи с OpenAI API ключ (кредитите на вашия план)" : "Продължи с ChatGPT – вход с вашия акаунт в браузъра"}
      right={<span className="prov conn-go" data-testid="realgpt-connect">Свържи</span>} onClick={connectGpt} />
      : <Acc id="realgpt" em="✴️" title="Real GPT" dot="on" open={open.realgpt} onClick={() => flip("realgpt")}
        sub={[planOn ? (rg.email || "ChatGPT акаунт") + " · ChatGPT план" : "", oaiKey === "connected" ? "OpenAI API ключ" : ""].filter(Boolean).join(" + ") + " · " + n((planOn ? rgModels.length : 0) + own.length)}
        right={<span className="prov conn-on">Свързан</span>}>
        {planOn ? <>
          <div className="grp-note" data-testid="engine-note-realgpt">{ENGINE_NOTE.realgpt}</div>
          {rg.planEnabled === false ? <div className="info pop-info">Използването на ChatGPT плана не е разрешено. <button className="lnk" onClick={() => { close(); openRealGpt(); }}>Продължи с ChatGPT</button> и го разрешете.</div>
            : <div className="rg-use" data-testid="rg-use">Използва вашия ChatGPT план<button className="lnk" onClick={manageUsage}>Управление на лимита</button></div>}
          {rgModels.map((x) => <It key={x.slug} em="✴️" title={x.displayName} sub={x.slug} prov="ChatGPT план" check={S.engine === "realgpt" && S.rgModel === x.slug} onClick={() => { patch({ engine: "realgpt", rgModel: x.slug }); close(); }} />)}
          {rgErr ? <div className="info pop-info">{rgErr} <button className="lnk" onClick={loadRgModels}>Опитай отново</button></div> : null}
        </> : null}
        {own.length ? <>
          <div className="grp-note" data-testid="engine-note-own">🔑 {OWN_NOTE}</div>
          {own.map((x) => item(x, "API ключ"))}
        </> : null}
        {oaiKey === "error" ? <It em="⚠️" title="OpenAI ключът спря да работи" sub="въведете нов ключ" onClick={() => { close(); connectKey("oai", true); }} /> : null}
        {!planOn && !ted.web ? <It em="🔗" title="Продължи с ChatGPT" sub="добавете и моделите от вашия ChatGPT план (вход в браузъра)" onClick={() => { close(); openRealGpt(); }} /> : null}
        {planOn ? <It icon="logout" title="Прекъсни връзката" sub="изход от ChatGPT акаунта в програмата" onClick={rgSignOut} /> : null}
        {planOn ? <div className="info pop-info">{RG_LIMITS}</div> : null}
      </Acc>}
    {!claudeOn ? <Acc id="claude" em="🟠" title="Real Claude" dot={antKey === "error" ? "warn" : "off"}
      sub={antKey === "error" ? "ключът на Claude спря да работи – въведете нов" : "Свържи с API ключ от console.anthropic.com"}
      right={<span className="prov conn-go" data-testid="claude-connect">Свържи</span>} onClick={() => { close(); connectKey("ant", antKey === "error"); }} />
      : <Acc id="claude" em="🟠" title="Real Claude" dot="on" open={open.claude} onClick={() => flip("claude")}
        sub={"вашият Anthropic ключ · " + n(ant.length) + picked(ant)} right={<span className="prov conn-on">Свързан</span>}>
        <div className="grp-note" data-testid="engine-note-claude">Отговаря Claude с вашия ключ от Claude Console – тук в чата, със същите инструменти за CRM. Плаща се от кредитите в console.anthropic.com, отделно от абонамента в claude.ai.</div>
        {ant.map((x) => item(x, "API ключ"))}
        {!ant.length ? <div className="info pop-info">Ключът е свързан, но списъкът с модели е празен. <button className="lnk" onClick={() => refreshModels(true)}>Опитай отново</button></div> : null}
        <It em="🔁" title="Смени ключа" sub="нов ключ от console.anthropic.com" onClick={() => { close(); connectKey("ant", true); }} />
      </Acc>}
  </>;
}

// „Усилие ›“: Real GPT only. „Стандартно“ sends nothing; an effort the model does not take is dropped by MAIN (with a note).
export function EffortItems({ S, set, rgOn, close }) {
  if (!rgOn) return <It icon="bulb" title="Усилие" sub="само за Real GPT – сървърът на Тед избира сам колко да мисли" disabled />;
  return <>
    <It em="⚖️" title="Стандартно" sub="както реши моделът – нищо не се изпраща" check={!S.rgEffort} onClick={() => { set("rgEffort", ""); close(); }} />
    {EFFORTS.map((e) => <It key={e.id} em={e.id === "none" ? "⚡" : e.id === "xhigh" ? "🧠" : "💭"} title={e.name} sub={e.id === "none" ? "без размисъл, най-бързо (Instant)" : "размисъл: " + e.name.toLowerCase() + " (Thinking)"} check={S.rgEffort === e.id} onClick={() => { set("rgEffort", e.id); close(); }} />)}
  </>;
}

// The composer pill „<двигател> <модел> · <усилие> ▾“ (ChatGPT „5.6 Terra Medium ▾“). The engine tag says plainly which
// engine answers: „ChatGPT“ (only the employee's plan) or „Тед“ (Ted's server and its models).
export function EffortPill({ label, effort, onClick, open, engine }) {
  const rg = engine === "realgpt";
  return (
    <button className={"cpill effort-pill" + (rg ? " eng-rg" : "")} data-testid="effort-pill" data-engine={rg ? "realgpt" : "server"} onClick={onClick} aria-haspopup="menu" aria-expanded={!!open}
      title={(rg ? "Real GPT – " + ENGINE_NOTE.realgpt : "Тед Асистент – " + ENGINE_NOTE.server) + ". Модел и усилие (Разширени)"}>
      <span className="eng-tag" data-testid="engine-tag">{rg ? "ChatGPT" : "Тед"}</span>
      <span><b>{label}</b>{effort ? " · " + effort : ""}</span><Icon n="chev" cls="sm14" />
    </button>
  );
}

// „Разширени ▾“: Модел › and Усилие ›, opened in place with „Назад“ (works the same on the phone sheet).
export function AdvancedPop({ pop, onClose, sub, setSub, m, rgOn, modelLabel }) {
  const back = <It icon="chevL" title="Назад" onClick={() => setSub(null)} />;
  return (
    <Pop pop={pop} onClose={onClose} width={360} align="right">
      {sub === "model" ? <>{back}<div className="sep" /><ModelItems m={m} close={onClose} /></>
        : sub === "effort" ? <>{back}<div className="hd">Усилие<small>колко да мисли моделът</small></div><EffortItems S={m.S} set={m.set} rgOn={rgOn} close={onClose} /></>
          : <>
            <div className="hd">Разширени</div>
            <It icon="bot" title="Модел" sub={modelLabel} right={<Icon n="chevR" />} onClick={() => setSub("model")} />
            {ted.web ? null : <It icon="bulb" title="Усилие" sub={rgOn ? effortName(m.S.rgEffort) : "само за Real GPT"} right={<Icon n="chevR" />} onClick={() => setSub("effort")} />}
          </>}
    </Pop>
  );
}
