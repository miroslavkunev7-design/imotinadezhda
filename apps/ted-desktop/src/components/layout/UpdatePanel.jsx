import React from "react";
import Icon from "../Icon.jsx";

// 0.1.13: „Обнови“ → поле в същата страница с инсталирането на новата версия: стъпки, проценти, зелена отметка
// и бутон „Рестартирай“. Всичко идва от истинското състояние (MAIN electron-updater или уеб version.json).
const mb = (n) => (n > 0 ? (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + " MB" : "");

export default function UpdatePanel({ upd, busy, onDownload, onInstall, onRetry, onClose }) {
  React.useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [onClose]);
  if (!upd) return null;
  const web = !!upd.web;
  const st = upd.status;
  const v = (upd.available && upd.available.version) || "";
  const p = upd.progress || null;
  const pct = st === "ready" ? 100 : Math.max(0, Math.min(100, Math.round((p && p.percent) || 0)));
  const verifying = !web && st === "downloading" && pct >= 100;
  const step = (n) => {
    // 1 – проверка, 2 – изтегляне, 3 – проверка на файла / подготовка, 4 – готово
    const at = st === "ready" ? 5 : st === "downloading" ? (verifying ? 3 : 2) : st === "available" ? 2 : st === "checking" ? 1 : st === "error" ? -1 : 1;
    return n < at ? "done" : n === at ? (st === "available" && n === 2 ? "wait" : "on") : "todo";
  };
  const rows = [
    { n: 1, t: st === "none" ? "Имате последната версия" : "Проверка за нова версия", s: v ? "Намерена версия " + v : "" },
    { n: 2, t: web ? "Изтегляне на новите файлове" : "Изтегляне на новата версия", s: st === "downloading" || st === "ready" ? pct + " %" + (p && p.total > 1 ? " · " + mb(p.transferred) + " от " + mb(p.total) : "") : "" },
    { n: 3, t: web ? "Подготовка на новата версия" : "Проверка на файла (SHA-512)", s: verifying ? "Проверявам…" : "" },
    { n: 4, t: "Готово за рестарт", s: st === "ready" ? (web ? "Новата версия е изтеглена." : "Инсталирането завършва при рестарта – само няколко секунди.") : "" },
  ];
  return (
    <div className="back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal upd-panel" role="dialog" aria-modal="true" aria-label="Обновяване на Тед" data-testid="upd-panel" tabIndex={-1}>
        <div className="mh"><h2>Обновяване на Тед</h2><button className="ibtn" onClick={onClose} aria-label="Затвори"><Icon n="x" /></button></div>
        <div className="mb">
        <div className="upd-vers"><span>Версия {String(upd.version || "").replace(/-web$/, "")}</span>{v ? <><Icon n="chevR" cls="sm14" /><b>{v}</b></> : null}</div>
        {st === "ready" ? <div className="upd-done" data-testid="upd-done"><span className="upd-tick" aria-hidden="true"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" /><path d="M15 27l7 7 15-16" /></svg></span><b>Новата версия е готова</b></div>
          : <div className="upd-big" aria-live="polite"><b data-testid="upd-pct">{st === "checking" ? "…" : pct + " %"}</b><div className="upd-bar"><i style={{ width: pct + "%" }} /></div></div>}
        <ol className="upd-steps">
          {rows.map((r) => { const s = step(r.n); return (
            <li key={r.n} className={"us-" + s}>
              <span className="ui">{s === "done" ? <Icon n="check" cls="sm14" /> : s === "on" ? <i className="spin" /> : r.n}</span>
              <span className="ut"><b>{r.t}</b>{r.s && (s === "on" || s === "done") ? <small>{r.s}</small> : null}</span>
            </li>
          ); })}
        </ol>
        {st === "error" ? <div className="upd-err" role="alert">{upd.error || "Обновяването не успя."}</div> : null}
        </div>
        <div className="mf">
          {st === "available" ? <button className="b wine" onClick={onDownload} data-testid="upd-go"><Icon n="download" />Обнови</button> : null}
          {st === "ready" ? <button className="b wine upd-restart" onClick={onInstall} disabled={busy} data-testid="upd-restart">{busy ? <i className="spin" /> : <Icon n="refresh" />}Рестартирай</button> : null}
          {st === "error" ? <button className="b wine" onClick={onRetry}><Icon n="refresh" />Опитай пак</button> : null}
          <button className="b" onClick={onClose}>{st === "downloading" ? "Скрий (продължава)" : st === "ready" ? "По-късно" : "Затвори"}</button>
        </div>
      </div>
    </div>
  );
}
