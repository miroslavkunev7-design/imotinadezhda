"""Drafts: long texts that live beside the conversation. Postgres keeps them with every version, exactly as written."""

from __future__ import annotations

import logging
import sqlite3
from collections.abc import Callable, Iterable
from contextlib import closing
from pathlib import Path
from typing import Any
from uuid import UUID

from core.tools.dynamic_ui import CANVAS_KINDS, DynamicUIError, safe_text

log = logging.getLogger("onyx.canvas")

MAX_CONTENT = 200_000
OLD_FILE = "canvas.sqlite"
# Името започва с точка, затова преместеният файл не се вижда в „Файлове“.
MOVED_FILE = ".canvas-moved.sqlite"
NOT_FOUND = "черновата не е намерена"


class CanvasError(ValueError):
    pass


class CanvasConflict(CanvasError):
    """Somebody else, the agent or another tab, wrote a newer version meanwhile."""


def _content(value: Any) -> str:
    text = str(value if value is not None else "").replace("\x00", "")
    if len(text) > MAX_CONTENT:
        raise CanvasError(f"черновата е твърде дълга: най-много {MAX_CONTENT} знака")
    return text


def _title(value: Any, fallback: str = "Бележка") -> str:
    try:
        return " ".join(safe_text(value, 160).split()) or fallback
    except DynamicUIError as exc:
        raise CanvasError(str(exc)) from exc


def plain_row(row: dict[str, Any]) -> dict[str, Any]:
    """Ids and times as text, so a draft goes into JSON as it is."""
    return {
        key: value.isoformat() if hasattr(value, "isoformat") else str(value) if isinstance(value, UUID) else value for key, value in row.items()
    }


class CanvasStore:
    """An agent opens only its own drafts. A draft without an owner belongs to the common ones."""

    def __init__(self, db: Any) -> None:
        self.db = db

    def list(self, agent_id: str | None = None, conversation_id: str | None = None) -> list[dict[str, Any]]:
        return [plain_row(row) for row in self.db.list_canvas(agent_id, conversation_id)]

    def get(self, doc_id: str, agent_id: str | None = None) -> dict[str, Any] | None:
        row = self.db.get_canvas(str(doc_id)) if is_uuid(doc_id) else None
        if not row or (agent_id and str(row.get("agent_id") or "") not in {"", str(agent_id)}):
            return None
        return plain_row(row)

    def current(self, agent_id: str | None, conversation_id: str | None) -> dict[str, Any] | None:
        """The draft the conversation is about: the last one changed in it."""
        if not conversation_id:
            return None
        rows = self.db.list_canvas(agent_id, str(conversation_id), limit=1)
        return plain_row(rows[0]) if rows else None

    def versions(self, doc_id: str, agent_id: str | None = None) -> list[dict[str, Any]]:
        return [plain_row(row) for row in self.db.list_canvas_versions(str(doc_id))] if self.get(doc_id, agent_id) else []

    def create(
        self, *, title: str, content: str = "", kind: str = "markdown", agent_id: str | None = None, conversation_id: str | None = None
    ) -> dict[str, Any]:
        return plain_row(
            self.db.create_canvas(
                {
                    "agent_id": str(agent_id) if agent_id else None,
                    "conversation_id": str(conversation_id) if conversation_id else None,
                    "title": _title(title),
                    "kind": kind if kind in CANVAS_KINDS else "markdown",
                    "content": _content(content),
                }
            )
        )

    def update(
        self,
        doc_id: str,
        *,
        title: str | None = None,
        content: str | None = None,
        kind: str | None = None,
        agent_id: str | None = None,
        expected: int | None = None,
    ) -> dict[str, Any] | None:
        now = self.get(doc_id, agent_id)
        if not now:
            return None
        saved = self.db.update_canvas(
            str(doc_id),
            _title(title, now["title"]) if title is not None else now["title"],
            kind if kind in CANVAS_KINDS else now["kind"],
            now["content"] if content is None else _content(content),
            expected,
        )
        if not saved:
            raise CanvasConflict("черновата вече е променена на друго място. Отвори я наново, за да не се загуби нищо.")
        return plain_row(saved)

    def restore(self, doc_id: str, version: int, agent_id: str | None = None) -> dict[str, Any] | None:
        """An older version as the newest one. Nothing after it is lost."""
        old = next((row for row in self.versions(doc_id, agent_id) if int(row["version"]) == int(version)), None)
        return self.update(doc_id, title=old["title"], content=old["content"], kind=old["kind"], agent_id=agent_id) if old else None

    def delete(self, doc_id: str, agent_id: str | None = None) -> bool:
        return bool(self.get(doc_id, agent_id)) and self.db.delete_canvas(str(doc_id))


def is_uuid(value: Any) -> bool:
    try:
        UUID(str(value))
    except ValueError:
        return False
    return True


# --------------------------------------------------------------------------- the old files


def move_old_files(store: CanvasStore, folders: Iterable[Path], known_agent: Callable[[str], bool]) -> int:
    """Bring the drafts of the old canvas.sqlite files into Postgres. A file that could not be read stays where it is."""
    moved = 0
    for folder in folders:
        path = Path(folder) / OLD_FILE
        if not path.is_file():
            continue
        try:
            moved += _move(store, path, known_agent)
        except Exception:  # noqa: BLE001 - една счупена чернова не бива да спре тръгването на Onyx
            log.exception("старите чернови не се преместиха: %s", path)
            continue
        path.replace(path.with_name(MOVED_FILE))
    return moved


def _move(store: CanvasStore, path: Path, known_agent: Callable[[str], bool]) -> int:
    with closing(sqlite3.connect(f"file:{path}?mode=ro", uri=True)) as conn:
        conn.row_factory = sqlite3.Row
        docs = [dict(row) for row in conn.execute("SELECT * FROM canvas_docs")]
        versions = [dict(row) for row in conn.execute("SELECT * FROM canvas_versions")]
    moved = 0
    for doc in docs:
        owner = str(doc.get("agent_id") or "")
        if owner and not known_agent(owner):
            continue  # агентът вече е изтрит, черновите му си отиват с него
        doc["kind"] = doc["kind"] if doc["kind"] in CANVAS_KINDS else "markdown"
        moved += store.db.import_canvas(doc, [row for row in versions if row["document_id"] == doc["id"]])
    return moved


# --------------------------------------------------------------------------- the tool


def manage_canvas(store: CanvasStore, args: dict[str, Any], agent_id: str | None, conversation_id: str | None) -> dict[str, Any]:
    action = str(args.get("action") or "create").strip().lower()

    def done(what: str, **data: Any) -> dict[str, Any]:
        return {"type": "canvas", "capability": 35, "action": what, **data}

    if action in {"create", "new", "write"}:
        content = str(args.get("content") or args.get("text") or "")
        doc = store.create(
            title=args.get("title") or "Бележка",
            content=content,
            kind=str(args.get("kind") or "markdown"),
            agent_id=agent_id,
            conversation_id=conversation_id or (str(args["conversation_id"]) if args.get("conversation_id") else None),
        )
        return done("create", document=doc)
    if action in {"list", "ls"}:
        rows = [{key: row[key] for key in ("id", "title", "kind", "version", "updated_at")} for row in store.list(agent_id, conversation_id)]
        return done("list", documents=rows)
    if action not in {"get", "read", "open", "update", "edit", "put", "restore", "delete", "remove"}:
        raise CanvasError("действието е create, list, get, update, restore или delete")
    # Без номер се разбира черновата, за която се говори сега.
    doc_id = str(args.get("id") or args.get("document_id") or (store.current(agent_id, conversation_id) or {}).get("id") or "")
    if not doc_id:
        raise CanvasError("в този разговор още няма чернова")
    if action in {"get", "read", "open"}:
        doc = store.get(doc_id, agent_id)
    elif action == "restore":
        doc = store.restore(doc_id, int(args.get("version") or 0), agent_id)
    elif action in {"delete", "remove"}:
        if not store.delete(doc_id, agent_id):
            raise CanvasError(NOT_FOUND)
        return done("delete", id=doc_id)
    else:
        body = args.get("content") if "content" in args else args.get("text")
        if body is not None and not str(body).strip():
            raise CanvasError("новият текст е празен, черновата остава както беше")
        doc = store.update(doc_id, title=args.get("title"), content=body, kind=args.get("kind"), agent_id=agent_id)
    if not doc:
        raise CanvasError(NOT_FOUND)
    return done("get" if action in {"read", "open"} else "update" if action in {"edit", "put", "restore"} else action, document=doc)
