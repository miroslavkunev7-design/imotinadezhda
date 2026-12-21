import React, { useEffect, useState } from "react";
import Icon from "../Icon.jsx";
import { ted } from "../../bridge.js";
import { RULE_KINDS } from "./DotPage.jsx";

async function safetyCall(action, body) {
  try {
    if (ted && ted.connectors && typeof ted.connectors.call === "function") {
      const r = await ted.connectors.call(Object.assign({ action }, body || {}));
      if (r && (r.ok || r.rules || r.error)) return r;
    }
  } catch (e) { /* live CRM / missing bridge: keep local Dot rules */ }
  return { ok: false, error: "Правилата на сървъра не са достъпни. Локалните правила на Дот остават.", fallback: true };
}

// Synced with DotPage 4-level rules and public.auto_review_rules.
export default function RulesSettings({ rules, onChange, toast }) {
  const local = Array.isArray(rules) ? rules : [];
  const [server, setServer] = useState([]);
  const [text, setText] = useState("");
  const [kind, setKind] = useState("ask");
  const [note, setNote] = useState("");

  async function load() {
    const r = await safetyCall("rules");
    if (r && r.ok && Array.isArray(r.rules)) { setServer(r.rules); setNote(""); }
    else setNote((r && r.error) || "Показват се локалните правила.");
  }
  useEffect(() => { load(); }, []);

  async function add(e) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    const next = [...local, { text: t.slice(0, 160), kind }].slice(0, 20);
    if (typeof onChange === "function") onChange(next);
    const saved = await safetyCall("rules_save", { pattern: t.slice(0, 160), kind, text: t.slice(0, 160) });
    setText("");
    if (saved && saved.ok) { toast && toast("Правилото е записано на сървъра."); load(); }
    else toast && toast("Правилото е запазено локално. " + ((saved && saved.error) || ""));
  }

  async function removeLocal(i) {
    const next = local.filter((_, j) => j !== i);
    if (typeof onChange === "function") onChange(next);
  }

  async function removeServer(rule) {
    if (!rule || !rule.id) return;
    const r = await safetyCall("rules_delete", { id: rule.id });
    if (r && r.ok) load();
  }

  const shown = server.length ? server : local.map((r) => ({ pattern: r.text, kind: r.kind, text: r.text }));

  return (
    <div className="dot-custom" data-testid="rules-settings">
      <div className="sec-h">Правила за автоматичен преглед</div>
      <p className="dot-p">Сървърният Policy Engine чете auto_review_rules. Вградените защити (изпращане, изтриване, плащане, публикуване) не се заобикалят.</p>
      {note ? <p className="dot-note">{note}</p> : null}
      {shown.map((r, i) => (
        <div key={r.id || i} className="dot-row"><Icon n="shield" /><span className="tx"><b>{r.pattern || r.text}</b><small>{(RULE_KINDS.find((k) => k[0] === (r.kind || "ask")) || RULE_KINDS[2])[1]}</small></span>
          <button className="ib" onClick={() => (r.id ? removeServer(r) : removeLocal(i))} aria-label={"Изтрий правилото " + (r.pattern || r.text)}><Icon n="trash" /></button></div>
      ))}
      <form className="dot-rule" onSubmit={add}>
        <input className="inp" value={text} onChange={(e) => setText(e.target.value)} maxLength={160} placeholder="Действие, напр. „Изпращане на имейл до клиент“" data-testid="rules-settings-text" />
        <select className="inp" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Как да постъпва">{RULE_KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <button className="b sm wine" type="submit" disabled={!text.trim()}>Добави правило</button>
      </form>
    </div>
  );
}
