"""The SQL of drafts, web apps and filled forms. ``Database`` inherits it, so there is one pool and one place to look."""

from __future__ import annotations

import json
from typing import Any

_DOC = "id, agent_id, conversation_id, title, kind, content, version, created_at, updated_at"
_APP = "id, agent_id, conversation_id, title, version, created_at, updated_at"
_ENTRY = "id, agent_id, conversation_id, form_key, title, answers, created_at"


def _where(**wanted: Any) -> tuple[str, list[Any]]:
    given = {name: str(value) for name, value in wanted.items() if value}
    clause = " AND ".join(f"{name} = %s" for name in given)
    return (f" WHERE {clause}" if clause else ""), list(given.values())


class SurfaceQueries:
    pool: Any

    # ---- drafts

    def list_canvas(self, agent_id: str | None = None, conversation_id: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
        where, params = _where(agent_id=agent_id, conversation_id=conversation_id)
        with self.pool.connection() as conn:
            rows = conn.execute(f"SELECT {_DOC} FROM canvas_docs{where} ORDER BY updated_at DESC LIMIT %s", (*params, limit)).fetchall()
        return [dict(row) for row in rows]

    def get_canvas(self, doc_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(f"SELECT {_DOC} FROM canvas_docs WHERE id = %s", (doc_id,)).fetchone()
        return dict(row) if row else None

    def create_canvas(self, row: dict[str, Any]) -> dict[str, Any]:
        with self.pool.connection() as conn, conn.transaction():
            saved = conn.execute(
                f"INSERT INTO canvas_docs (agent_id, conversation_id, title, kind, content) VALUES (%s, %s, %s, %s, %s) RETURNING {_DOC}",
                (row.get("agent_id"), row.get("conversation_id"), row["title"], row["kind"], row["content"]),
            ).fetchone()
            self._keep_canvas(conn, saved)
        return dict(saved)

    def update_canvas(self, doc_id: str, title: str, kind: str, content: str, expected: int | None = None) -> dict[str, Any] | None:
        """A new version. With ``expected`` only over that version, so two open editors never overwrite each other silently."""
        with self.pool.connection() as conn, conn.transaction():
            saved = conn.execute(
                "UPDATE canvas_docs SET title = %s, kind = %s, content = %s, version = version + 1, updated_at = now() "
                f"WHERE id = %s AND (%s::int IS NULL OR version = %s::int) RETURNING {_DOC}",
                (title, kind, content, doc_id, expected, expected),
            ).fetchone()
            if saved:
                self._keep_canvas(conn, saved)
        return dict(saved) if saved else None

    def _keep_canvas(self, conn: Any, row: dict[str, Any]) -> None:
        conn.execute(
            "INSERT INTO canvas_versions (document_id, version, title, kind, content) VALUES (%s, %s, %s, %s, %s)",
            (row["id"], row["version"], row["title"], row["kind"], row["content"]),
        )

    def list_canvas_versions(self, doc_id: str) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                "SELECT document_id, version, title, kind, content, created_at FROM canvas_versions WHERE document_id = %s ORDER BY version DESC LIMIT 50",
                (doc_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def delete_canvas(self, doc_id: str) -> bool:
        with self.pool.connection() as conn:
            return bool(conn.execute("DELETE FROM canvas_docs WHERE id = %s", (doc_id,)).rowcount)

    def import_canvas(self, row: dict[str, Any], versions: list[dict[str, Any]]) -> bool:
        """One draft of an old file with its history. Run again it changes nothing. A conversation that is gone is left empty."""
        with self.pool.connection() as conn, conn.transaction():
            added = conn.execute(
                f"INSERT INTO canvas_docs ({_DOC}) SELECT %s, %s, (SELECT id FROM sessions WHERE id = %s), %s, %s, %s, %s, %s, %s "
                "ON CONFLICT (id) DO NOTHING RETURNING id",
                (
                    row["id"], row.get("agent_id"), row.get("conversation_id"), row["title"], row["kind"], row["content"],
                    row["version"], row["created_at"], row["updated_at"],
                ),
            ).fetchone()
            if not added:
                return False
            for item in versions:
                conn.execute(
                    "INSERT INTO canvas_versions (document_id, version, title, kind, content, created_at) VALUES (%s, %s, %s, %s, %s, %s) "
                    "ON CONFLICT DO NOTHING",
                    (row["id"], item["version"], row["title"], row["kind"], item["content"], item["created_at"]),
                )
        return True

    # ---- web apps

    def list_web_apps(self, agent_id: str | None = None, conversation_id: str | None = None, limit: int = 100) -> list[dict[str, Any]]:
        where, params = _where(agent_id=agent_id, conversation_id=conversation_id)
        with self.pool.connection() as conn:
            rows = conn.execute(f"SELECT {_APP} FROM web_apps{where} ORDER BY updated_at DESC LIMIT %s", (*params, limit)).fetchall()
        return [dict(row) for row in rows]

    def get_web_app(self, app_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(f"SELECT {_APP} FROM web_apps WHERE id = %s", (app_id,)).fetchone()
        return dict(row) if row else None

    def get_web_app_version(self, app_id: str, version: int) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                "SELECT app_id, version, request, html, css, js, created_at FROM web_app_versions WHERE app_id = %s AND version = %s",
                (app_id, version),
            ).fetchone()
        return dict(row) if row else None

    def list_web_app_versions(self, app_id: str) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                "SELECT version, request, created_at FROM web_app_versions WHERE app_id = %s ORDER BY version DESC LIMIT 50", (app_id,)
            ).fetchall()
        return [dict(row) for row in rows]

    def save_web_app(self, row: dict[str, Any], app_id: str | None = None) -> dict[str, Any] | None:
        """A new app, or the next version of ``app_id``."""
        with self.pool.connection() as conn, conn.transaction():
            if app_id:
                saved = conn.execute(
                    f"UPDATE web_apps SET title = %s, version = version + 1, updated_at = now() WHERE id = %s RETURNING {_APP}", (row["title"], app_id)
                ).fetchone()
            else:
                saved = conn.execute(
                    f"INSERT INTO web_apps (agent_id, conversation_id, title) VALUES (%s, %s, %s) RETURNING {_APP}",
                    (row.get("agent_id"), row.get("conversation_id"), row["title"]),
                ).fetchone()
            if saved:
                conn.execute(
                    "INSERT INTO web_app_versions (app_id, version, request, html, css, js) VALUES (%s, %s, %s, %s, %s, %s)",
                    (saved["id"], saved["version"], row.get("request") or "", row["html"], row["css"], row["js"]),
                )
        return dict(saved) if saved else None

    def delete_web_app(self, app_id: str) -> bool:
        with self.pool.connection() as conn:
            return bool(conn.execute("DELETE FROM web_apps WHERE id = %s", (app_id,)).rowcount)

    # ---- filled forms

    def add_form_entry(self, row: dict[str, Any]) -> dict[str, Any]:
        with self.pool.connection() as conn:
            saved = conn.execute(
                f"INSERT INTO form_entries (agent_id, conversation_id, form_key, title, answers) VALUES (%s, %s, %s, %s, %s::jsonb) RETURNING {_ENTRY}",
                (row.get("agent_id"), row.get("conversation_id"), row["form_key"], row["title"], json.dumps(row["answers"], ensure_ascii=False)),
            ).fetchone()
        return dict(saved)

    def list_form_entries(self, agent_id: str | None = None, form_key: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
        where, params = _where(agent_id=agent_id, form_key=form_key)
        with self.pool.connection() as conn:
            rows = conn.execute(f"SELECT {_ENTRY} FROM form_entries{where} ORDER BY created_at DESC LIMIT %s", (*params, limit)).fetchall()
        return [dict(row) for row in rows]

    def get_form_entry(self, entry_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(f"SELECT {_ENTRY} FROM form_entries WHERE id = %s", (entry_id,)).fetchone()
        return dict(row) if row else None

    def delete_form_entry(self, entry_id: str) -> bool:
        with self.pool.connection() as conn:
            return bool(conn.execute("DELETE FROM form_entries WHERE id = %s", (entry_id,)).rowcount)
