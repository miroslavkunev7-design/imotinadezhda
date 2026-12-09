import React, { useEffect, useRef } from "react";
import Icon from "../Icon.jsx";

// 0.1.13.5 – the ChatGPT phone drawer (артефактът „Тед – нова подредба“): full screen, „Закачено“ (pinned chats and the
// projects as folders) · „Вижте всички“ · „Чатове“ · at the bottom the gold „Нов“ pill and a pill with Търсене and
// Профил и настройки. The tools (Проекти, Библиотека, Планирани…) are in „Още“ in the bottom bar.
const CASES_SHOWN = 3;
const Folder = () => <svg viewBox="0 0 24 24" className="ico" aria-hidden="true"><path d="M3 7h6l2 2h10v10H3z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>;
const Pen = () => <svg viewBox="0 0 24 24" className="ico" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>;

export default function PhoneDrawer(p) {
  const { drawer, setDrawer, onMe, meOpen, onNew, onSearch, openView, cases, caseView, view, openCase, newCase, onCaseMenu, refreshCases,
    pinned, recent, total, chatRow } = p;
  const ref = useRef(null);
  // Keyboard (review): the open drawer takes the focus, Esc closes it (unless a menu or dialog over it takes the Esc)
  // and the focus returns to „Меню“.
  useEffect(() => {
    if (!drawer) return undefined;
    const menuBtn = () => document.querySelector('.top.ph [aria-label="Меню"]');
    const first = ref.current && ref.current.querySelector("button");
    if (first && !(ref.current.contains(document.activeElement))) first.focus();
    const k = (e) => {
      if (e.key !== "Escape" || document.querySelector(".pop, .modal")) return;
      setDrawer(false);
      const b = menuBtn(); if (b) b.focus();
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [drawer]);
  const items = cases.items.slice(0, CASES_SHOWN);
  return (
    <aside ref={ref} className={"side cg ph-drawer gx" + (drawer ? " open" : "")} aria-label="Странична лента">
      <div className="side-scroll dl">
        <div className="dh" data-testid="side-pinned">Закачено</div>
        {pinned.length ? <div className="side-list">{pinned.map(chatRow)}</div> : null}
        <div className="side-list" data-testid="case-list">
          {items.map((cs) => (
            <div key={cs.id} className={"row drow" + (view === "case" && caseView && caseView.id === cs.id ? " on" : "")}>
              <button className="t row-ic" onClick={() => openCase(cs.id)} title={cs.title}><Folder /><span className="ell">{cs.title}{cs.client ? " · " + cs.client : ""}</span></button>
              <button className="more" aria-label="Опции на казуса" onClick={(e) => onCaseMenu(e, cs)}><Icon n="dots" /></button>
            </div>
          ))}
          <div className="row drow mut"><button className="t row-ic" onClick={newCase}><Icon n="plus" />Нов проект…</button></div>
          <div className="row drow mut"><button className="t row-ic" onClick={() => openView("projects")} data-testid="side-projects"><Icon n="chev" />Вижте всички</button></div>
          {cases.status === "loading" ? <div className="grp-day">Зареждам проектите…</div> : null}
          {cases.status === "error" ? <div className="grp-day side-err">Проектите не се заредиха. <button className="lnk" onClick={refreshCases}>Опитай отново</button></div> : null}
        </div>
        <div className="dh" data-testid="side-chats">Чатове</div>
        <div className="side-list">
          {recent.map(chatRow)}
          {!total ? <div className="grp-day">Още няма чатове на този компютър.</div> : null}
          {total ? <div className="row drow mut"><button className="t row-ic all-b" onClick={onSearch} data-testid="side-all"><Icon n="chev" />Вижте всички…</button></div> : null}
        </div>
      </div>
      <div className="fab drawer-foot">
        <button className="new drawer-new" onClick={onNew} data-testid="drawer-new"><Pen />Нов</button>
        <div className="pill">
          <button className="ib drawer-search" onClick={onSearch} aria-label="Търсене в чатовете" data-testid="side-search"><Icon n="search" /></button>
          <button className="ib me drawer-me" onClick={onMe} aria-label="Профил и настройки" aria-expanded={!!meOpen} data-testid="me-btn"><Icon n="gear" /></button>
        </div>
      </div>
    </aside>
  );
}
