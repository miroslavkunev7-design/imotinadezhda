"""Multi-agent store for Onyx 7.3."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from core.db import Database

DEFAULT_AGENT = {
    "name": "Onyx 7.3",
    "slug": "onyx-7-3",
    "icon": "onyx",
    "role": "default",
    "system_prompt": "Ти си Onyx 7.3 — локалният оперативен мозък на Миро.",
    "default_mode": "ops",
    "default_depth": "auto",
    "allowed_tools": [],
    "memory_scope": "shared",
    "is_default": True,
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


class AgentStore:
    def __init__(self, db: Any | None = None) -> None:
        self.db = db
        self._agents: dict[str, dict[str, Any]] = {}
        if not self._use_db():
            self._seed_default()

    def _use_db(self) -> bool:
        return isinstance(self.db, Database) or (
            self.db is not None and hasattr(self.db, "pool") and hasattr(self.db, "list_agents")
        )

    def _seed_default(self) -> None:
        if any(item.get("is_default") for item in self._agents.values()):
            return
        row = {"id": str(uuid4()), **DEFAULT_AGENT, "created_at": _now(), "updated_at": _now()}
        self._agents[row["id"]] = row

    def list_agents(self) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_agents()
        self._seed_default()
        return list(self._agents.values())

    def get_agent(self, agent_id: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.get_agent(str(agent_id))
        return self._agents.get(str(agent_id))

    def get_default(self) -> dict[str, Any] | None:
        for item in self.list_agents():
            if item.get("is_default"):
                return item
        return None

    def create_agent(self, payload: dict[str, Any]) -> dict[str, Any]:
        data = _normalize(payload)
        if self._use_db():
            return self.db.create_agent(data)
        row = {"id": str(uuid4()), **data, "created_at": _now(), "updated_at": _now()}
        self._agents[row["id"]] = row
        return row

    def update_agent(self, agent_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.update_agent(str(agent_id), patch)
        row = self._agents.get(str(agent_id))
        if not row:
            return None
        for key, value in patch.items():
            if value is not None and key in row and key != "is_default":
                row[key] = value
        row["updated_at"] = _now()
        return row

    def delete_agent(self, agent_id: str) -> bool:
        current = self.get_agent(agent_id)
        if not current:
            return False
        if current.get("is_default"):
            raise PermissionError("подразбиращият се агент не може да се трие")
        if self._use_db():
            return self.db.delete_agent(str(agent_id))
        return self._agents.pop(str(agent_id), None) is not None


def _normalize(payload: dict[str, Any]) -> dict[str, Any]:
    name = str(payload.get("name") or "").strip()
    if not name:
        raise ValueError("липсва име на агент")
    slug = str(payload.get("slug") or name).strip().lower().replace(" ", "-")
    scope = payload.get("memory_scope") or "shared"
    if scope not in {"shared", "isolated"}:
        scope = "shared"
    return {
        "name": name,
        "slug": slug,
        "icon": payload.get("icon") or "agent",
        "role": payload.get("role") or "custom",
        "system_prompt": payload.get("system_prompt") or f"Ти си {name}.",
        "default_mode": payload.get("default_mode") or "ops",
        "default_depth": payload.get("default_depth") or "auto",
        "allowed_tools": payload.get("allowed_tools") or [],
        "memory_scope": scope,
        "is_default": False,
    }
