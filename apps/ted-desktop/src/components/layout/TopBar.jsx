import { ted } from "../../bridge.js";
import React, { useEffect, useState } from "react";
import Icon from "../Icon.jsx";
import { MODES, REAL_GPT } from "../../lib/consts.js";

const TEMP_TITLE = "Временен чат – не се пази на този компютър";
const MODE_TIP = "Чат и Работа могат всичко. „Работа“ позволява по-дълги задачи с много стъпки и показва свързаните услуги. С Тед (сървър) важат лимитите на сървъра – превключването сменя само началния екран.";

// Segmented Чат | Работа (ChatGPT Chat | Work).
// Keyboard as a WAI-ARIA tablist: ←/→ (and Home/End) move to the other mode and focus it; only the selected tab is
// in the Tab order. aria-controls = the main area that the mode changes.
export function ModeToggle({ mode, setMode, cls }) {
  const onKey = (e) => {
    const tabs = [...e.currentTarget.querySelectorAll('[role="tab"]')];
    let i = tabs.indexOf(document.activeElement); // from the focused tab (WAI-ARIA), else from the selected one
    if (i < 0) i = MODES.findIndex((m) => m.id === mode);
    let j = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % MODES.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i - 1 + MODES.length) % MODES.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = MODES.length - 1;
    if (j == null) return;
    e.preventDefault();
    setMode(MODES[j].id);
    if (tabs[j]) tabs[j].focus();
  };
  return (
    <div className={"seg mode-seg" + (cls ? " " + cls : "")} role="tablist" aria-label="Режим" data-testid="mode-toggle" title={MODE_TIP} onKeyDown={onKey}>
      {MODES.map((m) => <button key={m.id} role="tab" id={"mode-tab-" + m.id + (cls ? "-" + cls : "")} aria-selected={mode === m.id} aria-controls="main-area" tabIndex={mode === m.id ? 0 : -1} className={mode === m.id ? "on" : ""} onClick={() => setMode(m.id)}>{m.name}</button>)}
    </div>
  );
}

// ChatGPT desktop top bar: [sidebar] [model ▾] ······ [Чат | Работа] ······ [⏳ Временен] […] [план]. Phone: burger,
// model, ⏳, new chat, „…“ (Чат | Работа sits in the model menu, as in the ChatGPT phone app).
// 0.1.9 „Чатове“: at ≤ 1180 px the three round buttons move to the right side, so the model's name stays readable.
const SOC_RIGHT = "(max-width:1180px)";
function useSocRight() {
  const [m, setM] = useState(() => { try { return window.matchMedia(SOC_RIGHT).matches; } catch { return false; } });
  useEffect(() => {
    let mq; try { mq = window.matchMedia(SOC_RIGHT); } catch { return undefined; }
    const f = () => setM(mq.matches); f();
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  return m;
}

const Bars = () => <svg viewBox="0 0 24 24" className="ico" aria-hidden="true"><path d="M4 8h12M4 15h9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>;
const Wave = () => <svg viewBox="0 0 24 24" className="ico" aria-hidden="true"><path d="M6 10v4M10 6v12M14 9v6M18 11v2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>;

// 0.1.13.5 – като новия ChatGPT (артефактът „Тед – нова подредба“).
// Телефон: кръгли бутони върху снимката – „Меню“ (две линии, златна точка при нещо ново) · модел ▾ · кръгчетата за
// съобщения · ⏳ / „…“ · „Гласов режим“. Компютър: ← → · заглавието на чата ▾ (действия с чата) ···· Чат | Работа ····
// ChatGPT план · ◌ Временен · ChatGPT ↗ · нов чат. Моделът и мисленето са в полето за писане („Средно ▾“).
export default function TopBar({ phone, chat, view, temp, setTemp, modelLabel, onModel, modelOpen, mode, setMode, rgOn, manageUsage, onMenu, onNewChat, onChatMenu, chatMenuOpen, social, onVoice, unread, onBack, onFwd, canBack, canFwd, onChatGpt }) {
  const socRight = useSocRight();
  // Телефон – точно като артефакта: „Меню“ (две линии и златната точка; при нещо ново точката свети) вляво, „Гласов режим“ вдясно.
  // В разговор вдясно е хапчето [глас | …] като в приложението ChatGPT. Моделът е в полето за писане (при текст)
  // и в „Още“; временният чат, Чат | Работа и съобщенията – също в „Още“.
  if (phone) return (
    <header className="top ph gx">
      <button className="rb burger" onClick={onMenu} aria-label={unread ? "Меню – има ново" : "Меню"}><Bars /><span className={"rb-dot" + (unread ? " new" : "")} aria-hidden="true" /></button>
      <span className="spacer" />
      {chat && chat.temporary ? <span className="rb-tmp" title={TEMP_TITLE}>⏳</span> : null}
      {chat ? (
        <div className="rb-pill">
          {onVoice ? <button className="rb" onClick={onVoice} aria-label="Гласов режим" title="Гласов режим"><Wave /></button> : null}
          <button className="rb" onClick={onChatMenu} aria-label="Опции на разговора" aria-haspopup="menu" aria-expanded={!!chatMenuOpen}><Icon n="dots" /></button>
        </div>
      ) : onVoice ? <button className="rb" onClick={onVoice} aria-label="Гласов режим" title="Гласов режим"><Wave /></button> : null}
    </header>
  );
  const title = chat ? chat.title || "Чат" : temp ? "⏳ Временен чат" : "Нов чат";
  return (
    <header className="top cg gx">
      <div className="top-l">
        <button className="ibtn burger" onClick={onMenu} aria-label="Меню"><Icon n="menu" /></button>
        <button className="ghost nav-b" onClick={onBack} disabled={!canBack} aria-label="Назад" title="Назад">←</button>
        <button className="ghost nav-b" onClick={onFwd} disabled={!canFwd} aria-label="Напред" title="Напред">→</button>
        {chat ? <button className="ghost gx-title" onClick={onChatMenu} aria-haspopup="menu" aria-expanded={!!chatMenuOpen} aria-label={"Опции на разговора – " + title} data-testid="chat-title" title={title}>{chat.temporary ? "⏳ " : ""}<span>{title}</span><Icon n="chev" cls="sm16" /></button>
          : <span className="ghost gx-title static" data-testid="chat-title">{title}</span>}
        {social && !socRight ? social : null}
      </div>
      <ModeToggle mode={mode} setMode={setMode} />
      <div className="top-r">
        {rgOn ? <span className="chip rg-ind" data-testid="rg-ind">Използва вашия ChatGPT план<button className="lnk" onClick={manageUsage}>Управление на лимита</button></span> : null}
        {!chat && view === "chat" ? <button className={"tmp ghost" + (temp ? " on" : "")} onClick={() => setTemp(!temp)} title={TEMP_TITLE} aria-pressed={temp}>◌<span>Временен</span></button> : null}
        {onChatGpt ? <button className="ghost gx-cg" onClick={onChatGpt} title={ted.web || !REAL_GPT ? "Отваря официалния ChatGPT" : rgOn ? "Вашият ChatGPT план в Тед – състояние на връзката" : "Свържи своя ChatGPT план с Тед – вход във вашия браузър"} data-testid="top-chatgpt">ChatGPT ↗</button> : null}
        {social && socRight ? social : null}
        <button className="ibtn newc" onClick={onNewChat} aria-label="Нов чат"><Icon n="newchat" /></button>
      </div>
    </header>
  );
}
