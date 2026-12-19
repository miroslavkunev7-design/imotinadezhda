import React, { useState } from "react";
import Icon from "./Icon.jsx";

// Unified Stage 07 draft card: email, calendar, GitHub, Drive, Notion.
// Approve / Edit / Reject go through Stage 06 persisted approval endpoints.
export default function DraftApprovalCard({ draft, busy, onDecide, onEdit }) {
  const d = draft || {};
  const kind = d.kind || d.channel || "email";
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    recipients: d.recipients || d.to || "",
    subject: d.subject || d.summary || d.title || d.name || "",
    body: d.body || d.description || d.content || d.comment || "",
    start: d.start && d.start.dateTime ? d.start.dateTime : (d.start || ""),
    end: d.end && d.end.dateTime ? d.end.dateTime : (d.end || "")
  });
  const decide = (decision) => { if (!busy && typeof onDecide === "function") onDecide(decision, Object.assign({}, d, form)); };
  const saveEdit = () => {
    setEditing(false);
    if (typeof onEdit === "function") onEdit(Object.assign({}, d, form));
  };
  const title = kind === "calendar" ? "Календар" : kind === "github" ? "GitHub" : kind === "drive" ? "Drive" : kind === "notion" ? "Notion" : "Имейл";
  return (
    <div className="card approval ap-draft" data-testid="draft-approval-card" data-kind={kind} role="group" aria-label="Чернова за одобрение">
      <h4><Icon n={kind === "calendar" ? "calendar" : kind === "github" ? "link" : "mail"} />Чернова · {title}</h4>
      {editing ? (
        <div className="ap-edit">
          {kind === "email" ? <label>До<input className="inp" value={form.recipients} onChange={(e) => setForm({ ...form, recipients: e.target.value })} /></label> : null}
          <label>{kind === "calendar" ? "Заглавие" : "Тема"}<input className="inp" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></label>
          {kind === "calendar" ? (
            <>
              <label>Начало<input className="inp" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
              <label>Край<input className="inp" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
            </>
          ) : null}
          <label>Текст<textarea className="inp" rows={5} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></label>
          <div className="acts">
            <button className="b wine" disabled={busy} onClick={saveEdit} data-testid="draft-edit-save">Запази редакцията</button>
            <button className="b" disabled={busy} onClick={() => setEditing(false)}>Отказ</button>
          </div>
        </div>
      ) : (
        <>
          <dl className="kv ap-kv">
            {kind === "email" ? <><dt>До</dt><dd>{String(d.recipients || d.to || "—")}</dd></> : null}
            <dt>{kind === "calendar" ? "Събитие" : "Тема"}</dt>
            <dd>{String(d.subject || d.summary || d.title || d.name || d.repo || "—")}</dd>
            {d.number ? <><dt>PR/Issue</dt><dd>#{String(d.number)}</dd></> : null}
          </dl>
          <pre className="ap-json" data-testid="draft-approval-body">{String(d.body || d.description || d.content || d.comment || "")}</pre>
        </>
      )}
      <p className="dot-note">Външен запис само след одобрение. Редакцията създава нова чернова. Отказът е окончателен.</p>
      {editing ? null : (
        <div className="acts">
          <button className="b wine" disabled={busy} onClick={() => decide("allow")} data-testid="draft-allow">Одобри</button>
          <button className="b" disabled={busy} onClick={() => setEditing(true)} data-testid="draft-edit">Редактирай</button>
          <button className="b" disabled={busy} onClick={() => decide("deny")} data-testid="draft-deny">Откажи</button>
        </div>
      )}
    </div>
  );
}
