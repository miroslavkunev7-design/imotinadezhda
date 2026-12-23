"""The in-memory twin of core/surface_db.py: the same filters, the same order, the same versions. tests/test_stage22_module5_sql.py
runs both against the same steps, so the twin cannot drift away from the SQL."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID, uuid4


class FakeSurfaces:
    """Lazy storage, so a FakeDatabase of an older test needs no new constructor."""

    @property
    def _store(self) -> dict[str, dict[str, Any]]:
        return self.__dict__.setdefault("_surface_store", {"canvas": {}, "canvas_versions": {}, "apps": {}, "app_versions": {}, "entries": {}})

    def _moment(self) -> datetime:
        # Всеки запис е след предишния, както now() в отделни транзакции.
        last = self.__dict__.get("_surface_clock")
        moment = datetime.now(timezone.utc)
        self._surface_clock = moment if last is None or moment > last else last + timedelta(microseconds=1)
        return self._surface_clock

    @staticmethod
    def _pick(rows: list[dict[str, Any]], order: str, limit: int, **wanted: Any) -> list[dict[str, Any]]:
        found = [row for row in rows if all(str(row[key] or "") == str(value) for key, value in wanted.items() if value)]
        return [dict(row) for row in sorted(found, key=lambda row: row[order], reverse=True)[:limit]]

    # ---- drafts

    def list_canvas(self, agent_id: str | None = None, conversation_id: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
        return self._pick(list(self._store["canvas"].values()), "updated_at", limit, agent_id=agent_id, conversation_id=conversation_id)

    def get_canvas(self, doc_id: str) -> dict[str, Any] | None:
        row = self._store["canvas"].get(str(UUID(doc_id)))
        return dict(row) if row else None

    def create_canvas(self, row: dict[str, Any]) -> dict[str, Any]:
        moment = self._moment()
        saved = {
            "id": uuid4(), "agent_id": row.get("agent_id"), "conversation_id": row.get("conversation_id"), "title": row["title"], "kind": row["kind"],
            "content": row["content"], "version": 1, "created_at": moment, "updated_at": moment,
        }
        self._store["canvas"][str(saved["id"])] = saved
        self._keep(saved)
        return dict(saved)

    def update_canvas(self, doc_id: str, title: str, kind: str, content: str, expected: int | None = None) -> dict[str, Any] | None:
        row = self._store["canvas"].get(str(doc_id))
        if not row or (expected is not None and row["version"] != expected):
            return None
        row.update(title=title, kind=kind, content=content, version=row["version"] + 1, updated_at=self._moment())
        self._keep(row)
        return dict(row)

    def _keep(self, row: dict[str, Any]) -> None:
        kept = {"document_id": row["id"], **{key: row[key] for key in ("version", "title", "kind", "content")}, "created_at": self._moment()}
        self._store["canvas_versions"].setdefault(str(row["id"]), []).append(kept)

    def list_canvas_versions(self, doc_id: str) -> list[dict[str, Any]]:
        return self._pick(self._store["canvas_versions"].get(str(doc_id), []), "version", 50)

    def delete_canvas(self, doc_id: str) -> bool:
        self._store["canvas_versions"].pop(str(doc_id), None)
        return self._store["canvas"].pop(str(doc_id), None) is not None

    def import_canvas(self, row: dict[str, Any], versions: list[dict[str, Any]]) -> bool:
        if str(row["id"]) in self._store["canvas"]:
            return False
        known = {str(key) for key in getattr(self, "sessions", {})}
        conversation = row.get("conversation_id") if str(row.get("conversation_id")) in known else None
        self._store["canvas"][str(row["id"])] = {
            **{key: row.get(key) for key in ("id", "agent_id", "title", "kind", "content", "version", "created_at", "updated_at")},
            "conversation_id": conversation,
        }
        self._store["canvas_versions"][str(row["id"])] = [
            {"document_id": row["id"], "version": item["version"], "title": row["title"], "kind": row["kind"], "content": item["content"], "created_at": item["created_at"]}
            for item in versions
        ]
        return True

    # ---- web apps

    def list_web_apps(self, agent_id: str | None = None, conversation_id: str | None = None, limit: int = 100) -> list[dict[str, Any]]:
        return self._pick(list(self._store["apps"].values()), "updated_at", limit, agent_id=agent_id, conversation_id=conversation_id)

    def get_web_app(self, app_id: str) -> dict[str, Any] | None:
        row = self._store["apps"].get(str(UUID(app_id)))
        return dict(row) if row else None

    def get_web_app_version(self, app_id: str, version: int) -> dict[str, Any] | None:
        rows = self._store["app_versions"].get(str(app_id), [])
        return next((dict(row) for row in rows if row["version"] == version), None)

    def list_web_app_versions(self, app_id: str) -> list[dict[str, Any]]:
        rows = self._pick(self._store["app_versions"].get(str(app_id), []), "version", 50)
        return [{key: row[key] for key in ("version", "request", "created_at")} for row in rows]

    def save_web_app(self, row: dict[str, Any], app_id: str | None = None) -> dict[str, Any] | None:
        moment = self._moment()
        if app_id:
            saved = self._store["apps"].get(str(app_id))
            if not saved:
                return None
            saved.update(title=row["title"], version=saved["version"] + 1, updated_at=moment)
        else:
            saved = {
                "id": uuid4(), "agent_id": row.get("agent_id"), "conversation_id": row.get("conversation_id"), "title": row["title"], "version": 1,
                "created_at": moment, "updated_at": moment,
            }
            self._store["apps"][str(saved["id"])] = saved
        self._store["app_versions"].setdefault(str(saved["id"]), []).append(
            {"app_id": saved["id"], "version": saved["version"], "request": row.get("request") or "", "html": row["html"], "css": row["css"], "js": row["js"], "created_at": moment}
        )
        return dict(saved)

    def delete_web_app(self, app_id: str) -> bool:
        self._store["app_versions"].pop(str(app_id), None)
        return self._store["apps"].pop(str(app_id), None) is not None

    # ---- filled forms

    def add_form_entry(self, row: dict[str, Any]) -> dict[str, Any]:
        saved = {
            "id": uuid4(), "agent_id": row.get("agent_id"), "conversation_id": row.get("conversation_id"), "form_key": row["form_key"], "title": row["title"],
            "answers": row["answers"], "created_at": self._moment(),
        }
        self._store["entries"][str(saved["id"])] = saved
        return dict(saved)

    def list_form_entries(self, agent_id: str | None = None, form_key: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
        return self._pick(list(self._store["entries"].values()), "created_at", limit, agent_id=agent_id, form_key=form_key)

    def get_form_entry(self, entry_id: str) -> dict[str, Any] | None:
        row = self._store["entries"].get(str(UUID(entry_id)))
        return dict(row) if row else None

    def delete_form_entry(self, entry_id: str) -> bool:
        return self._store["entries"].pop(str(entry_id), None) is not None
