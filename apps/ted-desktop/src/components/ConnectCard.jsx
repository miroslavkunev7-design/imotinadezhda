import React, { useState } from "react";
import Icon from "./Icon.jsx";
import { ted } from "../bridge.js";

async function gateway(action, body) {
  try {
    if (ted && ted.connectors && typeof ted.connectors.call === "function") {
      return (await ted.connectors.call(Object.assign({ action }, body || {}))) || { ok: false, error: "Няма отговор." };
    }
    return { ok: false, error: "Marketplace не е достъпен. CRM конекторите остават в Плъгини." };
  } catch (e) {
    return { ok: false, error: "Marketplace не е достъпен. CRM конекторите остават в Плъгини." };
  }
}

export default function ConnectCard({ provider, name, onDone }) {
  const [st, setSt] = useState({ status: "idle", error: "", start: null });
  const label = name || (provider === "notion" ? "Notion" : provider === "google" ? "Google" : provider === "github" ? "GitHub" : provider) || "конектор";

  async function start() {
    setSt({ status: "loading", error: "", start: null });
    const r = await gateway("connector_connect", { provider: provider || "notion" });
    if (!r || !r.ok || !r.authorizeUrl) {
      setSt({ status: "error", error: (r && r.error) || "OAuth не стартира.", start: null });
      return;
    }
    if (r.access_token || r.refresh_token) {
      setSt({ status: "error", error: "Сървърът върна тайна – връзката е спряна.", start: null });
      return;
    }
    setSt({ status: "ready", error: "", start: r });
  }

  function openAuth() {
    if (!st.start || !st.start.authorizeUrl) return;
    try {
      if (ted && ted.app && typeof ted.app.openExternal === "function") ted.app.openExternal(st.start.authorizeUrl);
      else window.open(st.start.authorizeUrl, "ted-oauth", "noopener,noreferrer,width=520,height=720");
    } catch (e) { window.location.href = st.start.authorizeUrl; }
  }

  return (
    <div className="connect-card" data-testid="connect-card" data-provider={provider || "notion"}>
      <div className="tx"><b>Свържи {label}</b><small>OAuth 2.1 с PKCE. Токените остават на сървъра.</small></div>
      {st.status === "idle" ? <button className="b wine" onClick={start} data-testid="connect-card-start"><Icon n="link" />Свържи</button> : null}
      {st.status === "loading" ? <span className="status st-queued">Подготвя PKCE…</span> : null}
      {st.status === "error" ? <div className="err" role="alert">⚠️ {st.error}</div> : null}
      {st.status === "ready" && st.start ? (
        <div className="cn-out" data-testid="connect-card-ready">
          <div>state: {st.start.state}</div>
          <div>PKCE: {st.start.code_challenge_method} · {String(st.start.code_challenge || "").slice(0, 12)}…</div>
          <button className="b wine" onClick={openAuth} data-testid="connect-card-open">Отвори {label}</button>
          <button className="b" onClick={() => onDone && onDone(st.start)}>Готово</button>
        </div>
      ) : null}
    </div>
  );
}

export { gateway as gatewayCall };
