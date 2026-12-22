"""Per-agent Canvas / writing blocks stored in SQLite next to the agent's files."""

from __future__ import annotations

import sqlite3
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from core.tools.dynamic_ui import CANVAS_KINDS, DynamicUIError, safe_text

SCHEMA = """
CREATE TABLE IF NOT EXISTS canvas_docs (
    id TEXT PRIMARY KEY,
    agent_id TEXT,
    conversation_id TEXT,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    version INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS canvas_versions (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS canvas_docs_agent_idx ON canvas_docs (agent_id, updated_at DESC);
"""


class CanvasError(ValueError):
    pass


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class CanvasStore:
    """SQLite file in the workspace of the agent. Isolated agents never share a file."""

    def __init__(self, workspace_for: Callable[[str | None], Path]) -> None:
        self.workspace_for = workspace_for

    def _path(self, agent_id: str | None) -> Path:
        root = Path(self.workspace_for(agent_id))
        root.mkdir(parents=True, exist_ok=True)
        return root / "canvas.sqlite"

    def _connect(self, agent_id: str | None) -> sqlite3.Connection:
        conn = sqlite3.connect(self._path(agent_id))
        conn.row_factory = sqlite3.Row
        conn.executescript(SCHEMA)
        return conn

    def _row(self, row: sqlite3.Row | None) -> dict[str, Any] | None:
        return dict(row) if row else None

    def list(self, agent_id: str | None = None, conversation_id: str | None = None) -> list[dict[str, Any]]:
        query = "SELECT id, agent_id, conversation_id, title, kind, content, version, created_at, updated_at FROM canvas_docs"
        clauses: list[str] = []
        params: list[Any] = []
        if agent_id:
            clauses.append("agent_id = ?")
            params.append(str(agent_id))
        if conversation_id:
            clauses.append("conversation_id = ?")
            params.append(str(conversation_id))
        if clauses:
            query += " WHERE " + " AND ".join(clauses)
        query += " ORDER BY updated_at DESC"
        with self._connect(agent_id) as conn:
            rows = conn.execute(query, params).fetchall()
        return [dict(row) for row in rows]

    def get(self, doc_id: str, agent_id: str | None = None) -> dict[str, Any] | None:
        with self._connect(agent_id) as conn:
            row = conn.execute(
                "SELECT id, agent_id, conversation_id, title, kind, content, version, created_at, updated_at "
                "FROM canvas_docs WHERE id = ?",
                (str(doc_id),),
            ).fetchone()
        found = self._row(row)
        if not found:
            return None
        if agent_id and str(found.get("agent_id") or "") not in {"", str(agent_id)}:
            return None
        return found

    def versions(self, doc_id: str, agent_id: str | None = None) -> list[dict[str, Any]]:
        if not self.get(doc_id, agent_id):
            return []
        with self._connect(agent_id) as conn:
            rows = conn.execute(
                "SELECT id, document_id, version, content, created_at FROM canvas_versions "
                "WHERE document_id = ? ORDER BY version DESC",
                (str(doc_id),),
            ).fetchall()
        return [dict(row) for row in rows]

    def create(
        self,
        *,
        title: str,
        content: str = "",
        kind: str = "markdown",
        agent_id: str | None = None,
        conversation_id: str | None = None,
    ) -> dict[str, Any]:
        kind = kind if kind in CANVAS_KINDS else "markdown"
        try:
            title = safe_text(title or "Бележка", 160) or "Бележка"
            body = str(content or "")[:80_000]
            if kind != "code":
                body = safe_text(body, 80_000) if "<" in body else body
        except DynamicUIError as exc:
            raise CanvasError(str(exc)) from exc
        now = _now()
        row = {
            "id": str(uuid4()),
            "agent_id": str(agent_id) if agent_id else None,
            "conversation_id": str(conversation_id) if conversation_id else None,
            "title": title,
            "kind": kind,
            "content": body,
            "version": 1,
            "created_at": now,
            "updated_at": now,
        }
        with self._connect(agent_id) as conn:
            conn.execute(
                "INSERT INTO canvas_docs (id, agent_id, conversation_id, title, kind, content, version, created_at, updated_at) "
                "VALUES (:id, :agent_id, :conversation_id, :title, :kind, :content, :version, :created_at, :updated_at)",
                row,
            )
            conn.execute(
                "INSERT INTO canvas_versions (id, document_id, version, content, created_at) VALUES (?, ?, ?, ?, ?)",
                (str(uuid4()), row["id"], 1, body, now),
            )
        return row

    def update(
        self,
        doc_id: str,
        *,
        title: str | None = None,
        content: str | None = None,
        kind: str | None = None,
        agent_id: str | None = None,
    ) -> dict[str, Any] | None:
        current = self.get(doc_id, agent_id)
        if not current:
            return None
        next_kind = kind if kind in CANVAS_KINDS else current["kind"]
        try:
            next_title = safe_text(title, 160) if title is not None else current["title"]
            next_body = current["content"] if content is None else str(content)[:80_000]
            if content is not None and next_kind != "code" and "<" in next_body:
                next_body = safe_text(next_body, 80_000)
        except DynamicUIError as exc:
            raise CanvasError(str(exc)) from exc
        version = int(current["version"]) + 1
        now = _now()
        with self._connect(agent_id) as conn:
            conn.execute(
                "UPDATE canvas_docs SET title = ?, kind = ?, content = ?, version = ?, updated_at = ? WHERE id = ?",
                (next_title or current["title"], next_kind, next_body, version, now, str(doc_id)),
            )
            conn.execute(
                "INSERT INTO canvas_versions (id, document_id, version, content, created_at) VALUES (?, ?, ?, ?, ?)",
                (str(uuid4()), str(doc_id), version, next_body, now),
            )
        return self.get(doc_id, agent_id)

    def delete(self, doc_id: str, agent_id: str | None = None) -> bool:
        if not self.get(doc_id, agent_id):
            return False
        with self._connect(agent_id) as conn:
            conn.execute("DELETE FROM canvas_versions WHERE document_id = ?", (str(doc_id),))
            gone = conn.execute("DELETE FROM canvas_docs WHERE id = ?", (str(doc_id),)).rowcount
        return bool(gone)


def manage_canvas(store: CanvasStore, args: dict[str, Any], agent_id: str | None, conversation_id: str | None) -> dict[str, Any]:
    action = str(args.get("action") or "create").strip().lower()
    if action in {"create", "new", "write"}:
        doc = store.create(
            title=str(args.get("title") or "Бележка"),
            content=str(args.get("content") or args.get("text") or ""),
            kind=str(args.get("kind") or "markdown"),
            agent_id=agent_id,
            conversation_id=conversation_id or (str(args["conversation_id"]) if args.get("conversation_id") else None),
        )
        return {"type": "canvas", "capability": 35, "action": "create", "document": doc}
    doc_id = str(args.get("id") or args.get("document_id") or "")
    if action in {"list", "ls"}:
        return {"type": "canvas", "capability": 35, "action": "list", "documents": store.list(agent_id, conversation_id)}
    if not doc_id:
        raise CanvasError("липсва id на документа")
    if action in {"get", "read", "open"}:
        doc = store.get(doc_id, agent_id)
        if not doc:
            raise CanvasError("документът не е намерен")
        return {"type": "canvas", "capability": 35, "action": "get", "document": doc, "versions": store.versions(doc_id, agent_id)}
    if action in {"update", "edit", "put"}:
        body = args.get("content") if "content" in args else args.get("text") if "text" in args else None
        doc = store.update(
            doc_id,
            title=args.get("title"),
            content=body,
            kind=args.get("kind"),
            agent_id=agent_id,
        )
        if not doc:
            raise CanvasError("документът не е намерен")
        return {"type": "canvas", "capability": 35, "action": "update", "document": doc}
    if action in {"delete", "remove"}:
        if not store.delete(doc_id, agent_id):
            raise CanvasError("документът не е намерен")
        return {"type": "canvas", "capability": 35, "action": "delete", "id": doc_id}
    raise CanvasError("действието е create, list, get, update или delete")
