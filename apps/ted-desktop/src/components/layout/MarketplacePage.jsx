import React, { useEffect, useState } from "react";
import Icon from "../Icon.jsx";
import ConnectCard, { gatewayCall } from "../ConnectCard.jsx";

export default function MarketplacePage() {
  const [st, setSt] = useState({ status: "loading", items: [], installed: [], skills: [], error: "" });
  const [connect, setConnect] = useState(null);
  const [health, setHealth] = useState({});
  const [mcpForm, setMcpForm] = useState(null);
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpToken, setMcpToken] = useState("");

  async function load() {
    setSt((s) => ({ ...s, status: "loading", error: "" }));
    const market = await gatewayCall("marketplace");
    const skills = await gatewayCall("skills");
    if (!market || !market.ok) {
      setSt({
        status: "fallback",
        items: [],
        installed: [],
        skills: [],
        error: (market && market.error) || "Marketplace не е наличен. Ползвайте Конектори по-долу – CRM връзките работят както досега."
      });
      return;
    }
    setSt({
      status: "ok",
      items: market.items || [],
      installed: market.installed || [],
      skills: (skills && skills.skills) || [],
      error: ""
    });
  }

  useEffect(() => { load(); }, []);

  async function install(item) {
    if (item.kind === "oauth" || item.auth === "oauth") { setConnect(item); return; }
    if (item.kind === "skill") {
      await gatewayCall("skill_install", { id: item.id, name: item.name, description: item.description, skillMd: "---\nname: " + item.name + "\ndescription: " + item.description + "\n---\n" + item.description });
      load();
      return;
    }
    setMcpForm(item);
    setMcpToken("");
    setMcpUrl("");
  }

  async function submitMcp(e) {
    e.preventDefault();
    const url = String(mcpUrl || "").trim();
    if (!url || !mcpForm) return;
    const result = await gatewayCall("mcp_register", { name: mcpForm.name, provider: mcpForm.provider, url, token: mcpToken || undefined, confirmed: true });
    if (!result?.ok) {
      setSt(s => ({ ...s, error: result?.error || "Връзката не е потвърдена." }));
      return;
    }
    setMcpForm(null);
    setMcpToken("");
    setMcpUrl("");
    load();
  }

  async function check(id) {
    const r = await gatewayCall("connector_health", { id });
    setHealth((h) => ({ ...h, [id]: r && r.health ? r.health : { ok: false, error: (r && r.error) || "грешка" } }));
  }

  async function remove(id) {
    await gatewayCall("connector_uninstall", { id });
    load();
  }

  return (
    <section className="cn-sec" data-testid="marketplace-page">
      <div className="cn-h"><div><h2>Marketplace</h2><p>MCP конектори, OAuth карти и Skill пакети. Health-check е реална initialize/tools заявка.</p></div>
        <button className="b" onClick={load}><Icon n="refresh" />Обнови</button></div>
      {st.status === "loading" ? <div className="empty"><i className="spin" /> Зареждам каталога…</div> : null}
      {st.error ? <div className="info" data-testid="marketplace-fallback">{st.error}</div> : null}
      {connect ? <ConnectCard provider={connect.provider || "notion"} name={connect.name} onDone={() => { setConnect(null); load(); }} /> : null}
      {mcpForm ? (
        <form className="cn-inline" data-testid="marketplace-mcp-form" onSubmit={submitMcp}>
          <input className="inp" value={mcpUrl} onChange={(e) => setMcpUrl(e.target.value)} placeholder="https://mcp.example.com/mcp" aria-label="HTTPS URL на MCP сървъра" />
          <input type="password" autoComplete="off" className="inp" aria-label="MCP токен по избор"
            value={mcpToken} onChange={(e) => setMcpToken(e.target.value)} placeholder="Токен по избор" />
          <button className="b wine" type="submit">Свържи {mcpForm.name}</button>
          <button className="b" type="button" onClick={() => { setMcpToken(""); setMcpForm(null); }}>Отказ</button>
        </form>
      ) : null}
      {st.status === "ok" ? (
        <div className="ted-connection-list">
          {(st.items || []).map((item) => (
            <div className="conn" key={item.id} data-market={item.id}>
              <span className="ci"><Icon n="plug" /></span>
              <div className="tx"><b>{item.name}</b><small>{item.description}</small></div>
              <button className="b wine" onClick={() => install(item)}>Инсталирай</button>
            </div>
          ))}
          {(st.installed || []).map((c) => (
            <div className="conn" key={c.id} data-installed={c.id}>
              <span className="ci"><Icon n="link" /></span>
              <div className="tx"><b>{c.name}</b><small>{c.status} · {(health[c.id] && (health[c.id].ok ? "healthy · " + health[c.id].tools + " tools" : health[c.id].error)) || "непроверен"}</small></div>
              <button className="b" onClick={() => check(c.id)}>Health</button>
              <button className="b ghost" onClick={() => remove(c.id)}>Премахни</button>
            </div>
          ))}
          {(st.skills || []).map((s) => (
            <div className="conn" key={s.id} data-skill={s.id}>
              <span className="ci"><Icon n="bookmark" /></span>
              <div className="tx"><b>{s.name}</b><small>{s.description}</small></div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
