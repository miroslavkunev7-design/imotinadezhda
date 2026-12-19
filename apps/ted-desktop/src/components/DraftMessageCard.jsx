import React from "react";
import Icon from "./Icon.jsx";

// Full external draft (email / Slack / SMS). Send only after a real approvalId.
export default function DraftMessageCard({ draft, busy, onDecide }) {
  const d = draft || {};
  const decide = (decision) => { if (!busy && typeof onDecide === "function") onDecide(decision, d); };
  return (
    <div className="card approval ap-draft" data-testid="draft-message-card" role="group" aria-label="Чернова за изпращане">
      <h4><Icon n="mail" />Чернова · {d.channel || "email"}</h4>
      <dl className="kv ap-kv">
        <dt>До</dt><dd>{String(d.recipients || d.to || "—")}</dd>
        <dt>Тема</dt><dd>{String(d.subject || "—")}</dd>
        <dt>Канал</dt><dd>{String(d.channel || "email")}</dd>
      </dl>
      <pre className="ap-json" data-testid="draft-message-body">{String(d.body || "")}</pre>
      <p className="dot-note">Изпращане само след одобрение. Отказът е окончателен.</p>
      <div className="acts">
        <button className="b wine" disabled={busy} onClick={() => decide("allow")} data-testid="draft-allow">Изпрати</button>
        <button className="b" disabled={busy} onClick={() => decide("deny")} data-testid="draft-deny">Откажи</button>
      </div>
    </div>
  );
}
