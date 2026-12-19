import React, { useMemo, useState } from "react";
import Canvas from "./Canvas.jsx";

// Collaborative page editor built on the existing versioned Markdown/SVG Canvas.
export default function PageEditor({ cv, setCv, toast, copy, onExport, draft, comments, shares, versions, onComment, onShare, onTed }) {
  const [note, setNote] = useState("");
  const [blockId, setBlockId] = useState((cv && cv.blocks && cv.blocks[0] && cv.blocks[0].id) || "b1");
  const blocks = useMemo(() => (cv && Array.isArray(cv.blocks) ? cv.blocks : []), [cv]);
  return (
    <section className="page-editor" data-testid="page-editor">
      <Canvas cv={cv} setCv={setCv} toast={toast} copy={copy} onExport={onExport} draft={draft} />
      <aside className="page-side" data-testid="page-collab">
        <h4>Съвместна страница</h4>
        {blocks.length ? (
          <label>Блок
            <select value={blockId} onChange={(e) => setBlockId(e.target.value)} data-testid="page-block">
              {blocks.map((b) => <option key={b.id} value={b.id}>{b.id}</option>)}
            </select>
          </label>
        ) : null}
        <div className="page-comments" data-testid="page-comments">
          {(comments || []).map((c) => <p key={c.id}><b>{c.user_id ? String(c.user_id).slice(0, 8) : ""}</b> {c.body}</p>)}
        </div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Коментар или @ted" data-testid="page-comment-input" />
        <button type="button" onClick={() => { if (onComment) onComment({ body: note, block_id: blockId }); else if (/@ted\b/i.test(note) && onTed) onTed({ block_id: blockId, instruction: note }); setNote(""); }}>Коментирай</button>
        <button type="button" onClick={() => onShare && onShare({ role: "edit" })}>Сподели</button>
        <div data-testid="page-shares">{(shares || []).map((s) => <span key={s.id || s.grantee_user_id}>{s.role}</span>)}</div>
        <ol data-testid="page-versions">{(versions || (cv && cv.versions) || []).map((v) => <li key={v.v || v.version}>Версия {v.v || v.version}{v.label ? " · " + v.label : ""}</li>)}</ol>
      </aside>
    </section>
  );
}
