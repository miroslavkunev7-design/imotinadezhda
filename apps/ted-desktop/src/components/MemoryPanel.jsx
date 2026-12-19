import React, { useEffect, useState } from "react";
import Icon from "./Icon.jsx";
import { ted } from "../bridge.js";
import { fmtDate } from "../lib/format.js";

const call = async (fn) => { try { return await fn(); } catch { return { ok: false, error: "Вътрешна грешка в програмата." }; } };
const KIND = { profile: "профил", fact: "факт", preference: "предпочитание", episode: "епизод", workstream: "казус", message: "от разговор", summary: "резюме" };

async function listEngine(query) {
  const q = String(query || "").trim();
  if (ted && ted.memory && typeof ted.memory.list === "function") return ted.memory.list({ query: q });
  const r = await ted.crm.read("memory.search", { query: q || "*", limit: 20 });
  if (!r || !r.ok) return r || { ok: false, error: "Паметта не се зареди." };
  const items = (r.result && r.result.items) || [];
  return { ok: true, memories: items.map((m) => ({ id: m.id, kind: m.kind, content: m.text || m.content, created_at: m.at, text: m.text || m.content })) };
}

async function removeEngine(item) {
  if (ted && ted.memory && typeof ted.memory.remove === "function") return ted.memory.remove({ id: item.id, preview: item.content || item.text });
  return ted.memory.forget({ id: String(item.id), preview: String(item.content || item.text || "").slice(0, 300) });
}

// View and delete Ted Dot memories for the signed-in tenant/user.
export default function MemoryPanel({ toast }) {
  const [q, setQ] = useState("");
  const [st, setSt] = useState({ status: "loading", items: [], error: "" });

  async function load(query) {
    setSt((s) => ({ ...s, status: "loading", error: "" }));
    const r = await call(() => listEngine(query));
    if (!r || !r.ok) { setSt({ status: "error", items: [], error: (r && r.error) || "Паметта не се зареди." }); return; }
    const items = Array.isArray(r.memories) ? r.memories : (r.result && r.result.items) || [];
    setSt({ status: "ok", items, error: "" });
  }

  useEffect(() => { load(""); }, []);

  async function forget(m) {
    const r = await call(() => removeEngine(m));
    if (r && r.ok) { setSt((s) => ({ ...s, items: s.items.filter((x) => x.id !== m.id) })); toast("Споменът е изтрит."); }
    else if (r && !r.canceled) toast((r && r.error) || "Не успях да изтрия спомена.");
  }

  return (
    <div className="memory-panel" data-testid="memory-panel">
      <div className="hrow mem-search">
        <input id="engine-mem-q" className="inp grow" aria-label="Търси в Memory Engine" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") load(q); }} placeholder="Търсене в спомените" />
        <button className="b wine" onClick={() => load(q)} disabled={st.status === "loading"}><Icon n="search" />Търси</button>
        <button className="b" onClick={() => { setQ(""); load(""); }}>Всички</button>
      </div>
      {st.status === "loading" ? <div className="empty"><i className="spin" /> Зареждам паметта…</div> : null}
      {st.status === "error" ? <div className="err" role="alert">⚠️ {st.error}</div> : null}
      {st.status === "ok" && !st.items.length ? <div className="empty">Няма записани спомени.</div> : null}
      {st.items.map((m) => (
        <div className="mem" key={m.id} data-testid="engine-mem-item">
          <Icon n="bookmark" />
          <div className="tx">{m.content || m.text}<small>{[KIND[m.kind] || m.kind, m.created_at || m.at ? fmtDate(m.created_at || m.at) : ""].filter(Boolean).join(" · ")}</small></div>
          <button className="b" onClick={() => forget(m)}>Изтрий</button>
        </div>
      ))}
    </div>
  );
}
