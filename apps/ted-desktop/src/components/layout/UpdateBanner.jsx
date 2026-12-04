import React from "react";
import Icon from "../Icon.jsx";

// Лента под горната лента, когато има нова версия: „Обнови“ отваря полето с инсталирането (UpdatePanel).
export default function UpdateBanner({ upd, onOpen, onHide }) {
  if (!upd || !["available", "downloading", "ready"].includes(upd.status)) return null;
  const v = upd.available && upd.available.version ? upd.available.version : "";
  const pct = upd.progress ? Math.round(upd.progress.percent || 0) : 0;
  return (
    <div className="upd-banner" role="status" data-testid="upd-banner">
      <Icon n="download" cls="sm16" />
      <span>{upd.status === "ready" ? "Версия " + v + " е готова – рестартирайте." : upd.status === "downloading" ? "Обновявам до версия " + v + "… " + pct + " %" : "Има нова версия" + (v ? " " + v : "") + "."}</span>
      <button className="b wine" onClick={onOpen} data-testid="upd-open">{upd.status === "ready" ? <Icon n="refresh" /> : <Icon n="download" />}{upd.status === "ready" ? "Рестартирай" : upd.status === "downloading" ? "Виж" : "Обнови"}</button>
      <button className="ibtn" onClick={onHide} aria-label="Скрий"><Icon n="x" /></button>
    </div>
  );
}
