import React, { useEffect, useRef } from "react";
import Icon from "../Icon.jsx";
import ColorIcon, { Emo } from "../ColorIcon.jsx";
import DotChar from "../dot/DotChar.jsx";

// 0.1.13.5 – the new ChatGPT phone layout (артефактът „Тед – нова подредба“): round tabs with icons only
// „Начало“ · „Работа“ · „Дот“ · up to two pinned tools · „Още“ (four circles). „Още“ opens tiles; „Закачи“ / „Откачи“ on
// a tile puts it in the bar (at most two, the oldest one is replaced).
export const TOOLS = [
  { v: "projects", icon: "folder", name: "Проекти" },
  { v: "library", icon: "library", name: "Библиотека" },
  { v: "scheduled", icon: "clock", name: "Планирани" },
  { v: "plugins", icon: "plug", name: "Плъгини" },
  { v: "agents", icon: "bot", name: "Агенти" },
];
export const MAX_PINS = 2;
export const DEF_PINS = [];
const toolOf = (v) => TOOLS.find((t) => t.v === v);

const HomeIc = () => <svg viewBox="0 0 24 24" className="ico" aria-hidden="true"><path d="M12 3 3 10.5V21h6v-6h6v6h6V10.5z" fill="currentColor" /></svg>;
const FourCircles = () => (
  <svg viewBox="0 0 24 24" className="ico" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.9">
    <circle cx="7" cy="7" r="3.2" /><circle cx="17" cy="7" r="3.2" /><circle cx="7" cy="17" r="3.2" /><circle cx="17" cy="17" r="3.2" /></g></svg>
);

// Иконата на Дот, когато още няма създаден (като лицето в средата на лентата на ChatGPT).
export const DotFaceIc = () => (
  <svg viewBox="0 0 24 24" className="ico" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3.2c2.2 0 3.6 1.1 4.4 2.3 1.9.2 3.6 1.9 3.6 4 0 1-.3 1.8-.9 2.5.6.7.9 1.5.9 2.5 0 2.4-2 4.1-4.2 4.1-.9 1.2-2.2 2.2-3.8 2.2s-2.9-1-3.8-2.2C6 18.6 4 16.9 4 14.5c0-1 .3-1.8.9-2.5-.6-.7-.9-1.5-.9-2.5 0-2.1 1.7-3.8 3.6-4 .8-1.2 2.2-2.3 4.4-2.3z" />
    <path d="M9.6 10.6v.6M14.4 10.6v.6" strokeWidth="2.2" /><path d="M9.3 14.2c.8.8 1.7 1.2 2.7 1.2s1.9-.4 2.7-1.2" /></g></svg>
);

const CaseIc = () => (
  <svg viewBox="0 0 24 24" className="ico" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.8">
    <rect x="3" y="7" width="18" height="13" rx="3" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18" /></g></svg>
);

// Долната лента – точно като артефакта „Тед – нова подредба“ (собственикът, 9 дек.: „точно както съм ти го изпратил“):
// „Начало“ (чат) · „Работа“ (куфарчето) · „Още“ (четири кръгчета). Закачените инструменти (до 2) застават от двете
// страни на „Работа“. Дот е в „Още“ (плочката „Дот“); при нещо ново от него „Още“ има златна точка.
export default function TabBar({ tab, mode, pins, dotNew, onHome, onWork, onTool, onMore, moreOpen }) {
  const shown = (pins || []).map(toolOf).filter(Boolean).slice(0, MAX_PINS);
  const home = tab === "home" && mode !== "work", work = tab === "home" && mode === "work";
  const pinBtn = (t) => (
    <button key={t.v} className={"tb" + (tab === t.v ? " on" : "")} onClick={() => onTool(t.v)} aria-current={tab === t.v ? "page" : undefined} data-testid={"tab-" + t.v} title={t.name}>
      <ColorIcon n={t.icon} /><span className="sr">{t.name}</span>
    </button>
  );
  return (
    <nav className="tabbar gx" aria-label="Долна лента" data-testid="tabbar">
      <button className={"tb" + (home ? " on" : "")} onClick={onHome} aria-current={home ? "page" : undefined} data-testid="tab-home" title="Начало">
        <HomeIc /><span className="sr">Начало</span>
      </button>
      {shown[0] ? pinBtn(shown[0]) : null}
      <button className={"tb" + (work ? " on" : "")} onClick={onWork} aria-current={work ? "page" : undefined} data-testid="tab-work" title="Работа">
        <CaseIc /><span className="sr">Работа</span>
      </button>
      {shown[1] ? pinBtn(shown[1]) : null}
      <button className={"tb" + (moreOpen || tab === "dot" ? " on" : "")} onClick={onMore} aria-haspopup="dialog" aria-expanded={!!moreOpen} data-testid="tab-more" title="Още">
        <FourCircles /><span className="sr">Още</span>{dotNew ? <i className="tb-new" aria-label="ново от Дот" /> : null}
      </button>
    </nav>
  );
}

// „Още“: the tools as tiles + Настройки / Персонализиране. A tile opens its page; the pin button pins or unpins it.
// „Още“ (артефактът): Проекти · Планирани · Библиотека · Изображения · Плъгини · Агенти · Проучване ↗ · Глас ↗ ·
// Настройки (+ Персонализиране). A tile opens its page; the pin button pins or unpins a tool in the bar.
export function MoreSheet({ pins, onOpen, onPin, onSettings, onPersonal, onImages, onResearch, onVoice, onClose, mode, onMode, onModel, modelLabel, temp, onTemp, social, dot, dotBusy, dotNew, onDot }) {
  const ref = useRef(null);
  useEffect(() => {
    const first = ref.current && ref.current.querySelector("button");
    if (first) first.focus();
    const k = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, []);
  const tool = (v) => {
    const t = toolOf(v), on = (pins || []).includes(v);
    return (
      <div className="more-tile" key={v}>
        <button className="mt-open" onClick={() => onOpen(v)} data-testid={"more-" + v}><Emo n={t.icon} /><span>{t.name}</span></button>
        <button className={"mt-pin" + (on ? " on" : "")} onClick={() => onPin(v)} aria-pressed={on} aria-label={(on ? "Откачи " : "Закачи ") + t.name + (on ? " от лентата" : " в лентата")} title={on ? "Откачи от лентата" : "Закачи в лентата"}><Icon n="pin" /></button>
      </div>
    );
  };
  const plain = (key, ic, name, fn, tid) => <div className="more-tile" key={key}><button className="mt-open" onClick={fn} data-testid={tid}>{ic}<span>{name}</span></button></div>;
  return (
    <div className="more-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="more-sheet" ref={ref} role="dialog" aria-label="Още" data-testid="more-sheet">
        <div className="more-grab" aria-hidden="true" />
        <div className="more-h"><b>Още</b><button className="ib" onClick={onClose} aria-label="Затвори"><Icon n="x" /></button></div>
        {onMode || onModel || onTemp || onDot ? <div className="more-grid more-top">
          {onDot ? <div className="more-tile" key="dot"><button className="mt-open mt-dot" onClick={onDot} data-testid="more-dot">
            <span className={"tb-dot-av" + (dotBusy ? " busy" : "") + (dot && dot.look ? " char" : " face")}>{dot && dot.look ? <DotChar look={dot.look} size={30} paused={!!dot.paused} /> : <DotFaceIc />}{dotNew ? <i className="tb-new" aria-label="ново" /> : null}</span>
            <span>{(dot && dot.name) || "Дот"}</span></button></div> : null}
          {onMode ? plain("mode", <Emo n={mode === "work" ? "chat" : "briefcase"} />, mode === "work" ? "Чат" : "Работа", onMode, "more-mode") : null}
          {onModel ? plain("model", <Emo n="brain" />, modelLabel ? "Модел · " + modelLabel : "Модел и мислене", onModel, "more-model") : null}
          {onTemp ? plain("temp", <Emo n="hourglass" />, temp ? "Временен чат ✓" : "Временен чат", onTemp, "more-temp") : null}
        </div> : null}
        {social ? <div className="more-soc"><span>Съобщения</span>{social}</div> : null}
        <div className="more-grid">
          {tool("projects")}{tool("scheduled")}{tool("library")}
          {plain("images", <Emo n="image" />, "Изображения", onImages, "more-images")}
          {tool("plugins")}{tool("agents")}
          {plain("research", <Emo n="telescope" />, "Проучване ↗", onResearch, "more-research")}
          {plain("voice", <Emo n="mic" />, "Глас ↗", onVoice, "more-voice")}
          {plain("settings", <Emo n="gear" />, "Настройки", onSettings, "more-settings")}
          {plain("personal", <Emo n="sliders" />, "Персонализиране", onPersonal, "more-personal")}
        </div>
        <p className="more-note">Закачете до {MAX_PINS} инструмента в долната лента с <Icon n="pin" cls="sm14" />.</p>
      </div>
    </div>
  );
}
