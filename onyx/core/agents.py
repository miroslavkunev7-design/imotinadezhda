"""Multi-agent store for Onyx 7.3."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from core.db import Database
from core.effort import level_id

# Личният мозък на Onyx живее само на сървъра и не е в хранилището. Без него важи краткият текст.
BRAIN_PATH = Path("/opt/onyx/models/onyx-brain.txt")
FALLBACK_BRAIN = "Ти си Onyx 7.3 — локалният оперативен мозък на Миро."


def load_brain(path: Path = BRAIN_PATH, fallback: str = FALLBACK_BRAIN) -> str:
    try:
        text = path.read_text(encoding="utf-8").strip()
    except (OSError, UnicodeDecodeError):
        return fallback
    return text or fallback


_BRAIN = load_brain()

DEFAULT_AGENT = {
    "name": "Onyx 7.3",
    "slug": "onyx-7-3",
    "icon": "onyx",
    "role": "default",
    "system_prompt": _BRAIN,
    "default_mode": "ops",
    "default_depth": "auto",
    "allowed_tools": [],
    "memory_scope": "shared",
    "is_default": True,
    "default_effort": "",
    "min_effort": "",
}


def agent_prompt(agent: dict[str, Any] | None) -> str:
    """The agent's own instructions. The main agent uses the server brain until someone edits its prompt."""
    own = str((agent or {}).get("system_prompt") or "").strip()
    if not agent or (agent.get("is_default") and own in {"", FALLBACK_BRAIN}):
        return _BRAIN
    return own or f"Ти си {agent.get('name') or 'Onyx 7.3'}."


def is_isolated(agent: dict[str, Any] | None) -> bool:
    return bool(agent) and agent.get("memory_scope") == "isolated"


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
        wanted = str(agent_id or "").strip()
        if self._use_db():
            found = self.db.get_agent(wanted)
            if found:
                return found
            lookup = getattr(self.db, "get_agent_by_slug", None)
            return lookup(wanted) if callable(lookup) else None
        found = self._agents.get(wanted)
        if found:
            return found
        lowered = wanted.lower()
        slug = lowered.replace(" ", "-")
        for row in self._agents.values():
            if str(row.get("slug") or "").lower() in {lowered, slug}:
                return row
            if str(row.get("name") or "").lower() == lowered:
                return row
        return None

    def get_default(self) -> dict[str, Any] | None:
        for item in self.list_agents():
            if item.get("is_default"):
                return item
        return None

    def create_agent(self, payload: dict[str, Any]) -> dict[str, Any]:
        data = _normalize(payload)
        taken, wanted, number = {str(row.get("slug")) for row in self.list_agents()}, data["slug"], 2
        while data["slug"] in taken:
            data["slug"] = f"{wanted}-{number}"
            number += 1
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
        # Празно = без собствен избор: важи нивото от чата, после Pro.
        "default_effort": level_id(payload.get("default_effort")),
        "min_effort": level_id(payload.get("min_effort")),
    }
