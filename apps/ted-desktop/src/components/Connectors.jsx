import React, { useEffect, useState } from "react";
import Icon from "./Icon.jsx";
import ConnectCard from "./ConnectCard.jsx";
import DraftApprovalCard from "./DraftApprovalCard.jsx";
import { ted } from "../bridge.js";

async function coreCall(action, body) {
  try {
    if (ted && ted.connectors && typeof ted.connectors.call === "function") {
      return (await ted.connectors.call(Object.assign({ action }, body || {}))) || { ok: false, error: "Няма отговор." };
    }
    return { ok: false, error: "Конекторите не са достъпни." };
  } catch (e) {
    return { ok: false, error: "Конекторите не са достъпни." };
  }
}

const CORE = [
  { id: "gmail", provider: "google", name: "Gmail", desc: "Търсене, четене и чернови. Изпращане само след одобрение." },
  { id: "calendar", provider: "google", name: "Google Calendar", desc: "Събития и free/busy. Създаване само след одобрение." },
  { id: "drive", provider: "google", name: "Google Drive", desc: "Търсене и четене. Качване и преименуване след одобрение." },
  { id: "github", provider: "github", name: "GitHub", desc: "Хранилища, issues и PR. Коментар само след одобрение." },
  { id: "notion", provider: "notion", name: "Notion", desc: "Страници и бази. Създаване и редакция след одобрение." }
];

export default function Connectors() {
  const [st, setSt] = useState({ status: "loading", connected: [], env: {}, error: "" });
  const [connect, setConnect] = useState(null);
  const [draft, setDraft] = useState(null);

  async function load() {
    setSt((s) => ({ ...s, status: "loading", error: "" }));
    const r = await coreCall("core_connectors");
    if (!r || !r.ok) {
      setSt({ status: "error", connected: [], env: {}, error: (r && r.error) || "Няма връзка." });
      return;
    }
    setSt({ status: "ok", connected: r.connected || [], env: r.env || {}, error: "" });
  }

  useEffect(() => { load(); }, []);

  async function revoke(provider) {
    await coreCall("oauth_revoke", { provider });
    load();
  }

  async function decide(decision, card) {
    const approvalId = card && (card.approvalId || card.id);
    if (!approvalId) return;
    await coreCall("approval_decide", { approvalId, decision: decision === "allow" ? "allow" : "deny" });
    if (decision === "allow") {
      if ((card.kind || card.channel) === "email" || card.type === "DraftExternalMessage") {
        await coreCall("connector_exec", { provider: "gmail", op: "send", approvalId, args: { approvalId } });
      } else if (card.kind === "calendar") {
        await coreCall("connector_exec", { provider: "calendar", op: "create", approvalId, args: card });
      } else if (card.kind === "github") {
        await coreCall("connector_exec", { provider: "github", op: "pr_comment", approvalId, args: card });
      } else if (card.kind === "drive") {
        await coreCall("connector_exec", { provider: "drive", op: card.name && card.id ? "rename" : "upload", approvalId, args: card });
      } else if (card.kind === "notion") {
        await coreCall("connector_exec", { provider: "notion", op: card.id ? "update" : "create", approvalId, args: card });
      }
    }
    setDraft(null);
  }

  async function editDraft(next) {
    const kind = next.kind || next.channel || "email";
    let r = null;
    if (kind === "email" || kind === "gmail" || next.type === "DraftExternalMessage") {
      r = await coreCall("draft_message", { channel: "email", recipients: next.recipients, subject: next.subject, body: next.body });
    } else if (kind === "calendar") {
      r = await coreCall("connector_exec", { provider: "calendar", op: next.op || "create", args: { summary: next.summary || next.subject, description: next.description || next.body, start: next.start, end: next.end, calendarId: next.calendarId } });
    } else if (kind === "github") {
      r = await coreCall("connector_exec", { provider: "github", op: next.op || "pr_comment", args: { repo: next.repo, number: next.number, body: next.body } });
    } else if (kind === "drive") {
      r = await coreCall("connector_exec", { provider: "drive", op: next.op || (next.id && next.name ? "rename" : "upload"), args: { id: next.id, name: next.name || next.subject, content: next.content || next.body, mimeType: next.mimeType, parents: next.parents } });
    } else if (kind === "notion") {
      r = await coreCall("connector_exec", { provider: "notion", op: next.op || (next.id ? "update" : "create"), args: { id: next.id, title: next.title || next.subject, page_id: next.page_id, properties: next.properties, children: next.children } });
    }
    const card = r && (r.card || null);
    if (card) setDraft(Object.assign({}, card, { kind: kind === "gmail" ? "email" : kind, approvalId: card.approvalId || (r.approval && r.approval.id) }));
  }

  const connectedOf = (id) => (st.connected || []).some((c) => c.provider === id || (id !== "github" && id !== "notion" && (c.provider === "google" || c.provider === id)));

  return (
    <section className="cn-sec" data-testid="core-connectors">
      <div className="cn-h"><div><h2>Основни конектори</h2><p>Gmail, Calendar, Drive, GitHub и Notion. Токените остават криптирани на сървъра.</p></div>
        <button className="b" onClick={load}><Icon n="refresh" />Обнови</button></div>
      {st.status === "error" ? <div className="info">{st.error}</div> : null}
      {connect ? <ConnectCard provider={connect.provider} name={connect.name} onDone={() => { setConnect(null); load(); }} /> : null}
      {draft ? <DraftApprovalCard draft={draft} onDecide={decide} onEdit={editDraft} /> : null}
      <div className="ted-connection-list">
        {CORE.map((item) => (
          <div className="conn" key={item.id} data-core={item.id}>
            <span className="ci"><Icon n="plug" /></span>
            <div className="tx"><b>{item.name}</b><small>{item.desc}</small></div>
            {connectedOf(item.id) ? (
              <button className="b" onClick={() => revoke(item.provider === "google" ? "google" : item.provider)}>Прекъсни</button>
            ) : (
              <button className="b wine" onClick={() => setConnect(item)}>Свържи</button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export { coreCall };
