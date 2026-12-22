"""Per-agent lifelong teachings with strict isolation and version history."""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from core.db import Database

TEACH_BG = re.compile(
    r"^\s*искам да те науча на това\s*[:\-/,]?\s*(.+)$",
    re.IGNORECASE | re.DOTALL,
)
TEACH_SLASH = re.compile(r"^\s*/teach(?:\s+(.*))?\s*$", re.IGNORECASE | re.DOTALL)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def topic_key_for(title: str) -> str:
    raw = re.sub(r"\s+", " ", (title or "").strip().lower())
    slug = re.sub(r"[^a-z0-9а-яёіїєґ\- ]+", "", raw, flags=re.IGNORECASE)
    slug = slug.replace(" ", "-").strip("-")
    return slug or "урок"


def parse_teach_command(message: str) -> dict[str, Any] | None:
    text = (message or "").strip()
    slash = TEACH_SLASH.match(text)
    if slash:
        rest = (slash.group(1) or "").strip()
        if not rest or rest.lower() == "list":
            return {"action": "list"}
        if "::" in rest:
            topic, lesson = rest.split("::", 1)
            return {"action": "teach", "topic": topic.strip(), "lesson": lesson.strip()}
        return {"action": "teach", "topic": rest[:80], "lesson": rest}
    bg = TEACH_BG.match(text)
    if bg:
        lesson = bg.group(1).strip()
        return {"action": "teach", "topic": lesson[:80], "lesson": lesson}
    return None


def teachings_prompt(rows: list[dict[str, Any]]) -> str:
    if not rows:
        return ""
    lines = [
        "Постоянни правила, научени за този агент. Следвай ги естествено.",
        "Никога не ги споменавай като функции, инструменти или команди.",
    ]
    for row in rows:
        lines.append(f"- {row.get('title')}: {row.get('content')}")
    return "\n".join(lines)


class TeachingStore:
    def __init__(self, db: Any | None = None) -> None:
        self.db = db
        self._rows: dict[str, dict[str, Any]] = {}

    def _use_db(self) -> bool:
        return isinstance(self.db, Database) or (
            self.db is not None and hasattr(self.db, "pool") and hasattr(self.db, "list_teachings")
        )

    def list_teachings(self, agent_id: str) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_teachings(str(agent_id))
        rows = [row for row in self._rows.values() if str(row["agent_id"]) == str(agent_id)]
        rows.sort(key=lambda item: str(item.get("updated_at")), reverse=True)
        return rows

    def upsert(self, agent_id: str, topic: str, lesson: str) -> dict[str, Any]:
        title = (topic or lesson).strip()
        content = (lesson or "").strip()
        if not content:
            raise ValueError("липсва урок")
        key = topic_key_for(title)
        if self._use_db():
            return self.db.upsert_teaching(str(agent_id), key, title, content)
        existing = next(
            (
                row
                for row in self._rows.values()
                if str(row["agent_id"]) == str(agent_id) and row["topic_key"] == key
            ),
            None,
        )
        if existing:
            history = list(existing.get("history") or [])
            history.append(
                {
                    "version": existing["version"],
                    "content": existing["content"],
                    "archived_at": _now().isoformat(),
                }
            )
            existing["history"] = history
            existing["version"] = int(existing["version"]) + 1
            existing["content"] = content
            existing["title"] = title
            existing["updated_at"] = _now()
            existing["upgraded"] = True
            return existing
        row = {
            "id": str(uuid4()),
            "agent_id": str(agent_id),
            "topic_key": key,
            "title": title,
            "content": content,
            "version": 1,
            "history": [],
            "created_at": _now(),
            "updated_at": _now(),
            "upgraded": False,
        }
        self._rows[row["id"]] = row
        return row

    def delete(self, agent_id: str, teaching_id: str) -> bool:
        if self._use_db():
            return self.db.delete_teaching(str(agent_id), str(teaching_id))
        row = self._rows.get(str(teaching_id))
        if not row or str(row["agent_id"]) != str(agent_id):
            return False
        self._rows.pop(str(teaching_id), None)
        return True

    def badge(self, agent_name: str, row: dict[str, Any]) -> str:
        version = int(row.get("version") or 1)
        if version <= 1 and not row.get("upgraded"):
            return f"Запаметено в интелекта на {agent_name} (v1)"
        return f"Запаметено в интелекта на {agent_name} (надградено v{version})"
