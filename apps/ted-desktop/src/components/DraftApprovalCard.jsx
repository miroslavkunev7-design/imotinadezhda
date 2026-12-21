import React, { useState } from "react";
import Icon from "./Icon.jsx";

function kindOf(d) {
  return d.kind || (d.type === "DraftExternalMessage" ? "email" : d.channel) || "email";
}

function fieldsOf(d) {
  const kind = kindOf(d);
  if (kind === "calendar") {
    return {
      recipients: "",
      subject: d.summary || d.subject || d.title || "",
      body: d.description || d.body || "",
      start: d.start && d.start.dateTime ? d.start.dateTime : (d.start || ""),
      end: d.end && d.end.dateTime ? d.end.dateTime : (d.end || "")
    };
  }
  if (kind === "github") {
    return { recipients: "", subject: d.repo || d.subject || "", body: d.body || d.comment || "", start: "", end: "" };
  }
  if (kind === "drive") {
    return { recipients: "", subject: d.name || d.subject || "", body: d.content || d.body || "", start: "", end: "" };
  }
  if (kind === "notion") {
    return { recipients: "", subject: d.title || d.subject || "", body: d.body || "", start: "", end: "" };
  }
  return {
    recipients: d.recipients || d.to || "",
    subject: d.subject || "",
    body: d.body || "",
    start: "",
    end: ""
  };
}

function editedOf(d, form) {
  const kind = kindOf(d);
  if (kind === "calendar") {
    return Object.assign({}, d, { kind, summary: form.subject, subject: form.subject, description: form.body, body: form.body, start: form.start, end: form.end });
  }
  if (kind === "github") {
    return Object.assign({}, d, { kind, repo: form.subject || d.repo, body: form.body, comment: form.body });
  }
  if (kind === "drive") {
    return Object.assign({}, d, { kind, name: form.subject, subject: form.subject, content: form.body, body: form.body });
  }
  if (kind === "notion") {
    return Object.assign({}, d, { kind, title: form.subject, subject: form.subject, body: form.body });
  }
  return Object.assign({}, d, { kind: "email", recipients: form.recipients, subject: form.subject, body: form.body });
}

// Unified Stage 07 draft card: email, calendar, GitHub, Drive, Notion.
// Approve / Edit / Reject go through Stage 06 persisted approval endpoints.
export default function DraftApprovalCard({ draft, busy, onDecide, onEdit }) {
  const d = draft || {};
  const kind = kindOf(d);
  const shown = fieldsOf(d);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(shown);
  const decide = (decision) => { if (!busy && typeof onDecide === "function") onDecide(decision, editedOf(d, form)); };
  const saveEdit = () => {
    setEditing(false);
    if (typeof onEdit === "function") onEdit(editedOf(d, form));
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
            {kind === "email" ? <><dt>До</dt><dd>{String(shown.recipients || "—")}</dd></> : null}
            <dt>{kind === "calendar" ? "Събитие" : "Тема"}</dt>
            <dd>{String(shown.subject || d.repo || "—")}</dd>
            {d.number ? <><dt>PR/Issue</dt><dd>#{String(d.number)}</dd></> : null}
          </dl>
          <pre className="ap-json" data-testid="draft-approval-body">{String(shown.body || "")}</pre>
        </>
      )}
      <p className="dot-note">Външен запис само след одобрение. Редакцията създава нова чернова. Отказът е окончателен.</p>
      {editing ? null : (
        <div className="acts">
          <button className="b wine" disabled={busy} onClick={() => decide("allow")} data-testid="draft-allow">Одобри</button>
          <button className="b" disabled={busy} onClick={() => { setForm(fieldsOf(d)); setEditing(true); }} data-testid="draft-edit">Редактирай</button>
          <button className="b" disabled={busy} onClick={() => decide("deny")} data-testid="draft-deny">Откажи</button>
        </div>
      )}
    </div>
  );
}
