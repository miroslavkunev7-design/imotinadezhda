"""Create, install, and decline local skill/tool proposals."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from core.agent_files import own_skills_dir
from core.cognitive.skills import SkillRegistry
from core.config import Settings
from core.db import Database
from core.memory.markdown_sync import atomic_write

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


class ProposalError(RuntimeError):
    pass


def safe_slug(value: str) -> str:
    raw = (value or "").strip().lower().replace(" ", "-")
    if not raw or ".." in raw or "/" in raw or "\\" in raw or not SLUG_RE.match(raw):
        raise ProposalError("невалиден slug")
    return raw


def skill_registry(settings: Settings) -> SkillRegistry:
    """Built-in skills and those added before the agents had their own folders are common. New ones have one owner."""
    return SkillRegistry(
        settings.onyx_skills_dir,
        extra_dirs=[settings.onyx_workspace_dir / "skills"],
        own_dir=lambda agent_id: own_skills_dir(settings, agent_id),
    )


def free_slug(slug: str, taken: set[str]) -> str:
    candidate, number = slug, 2
    while candidate in taken:
        candidate, number = f"{slug}-{number}", number + 1
    return candidate


class ProposalStore:
    def __init__(self, db: Any | None = None) -> None:
        self.db = db
        self._rows: dict[str, dict[str, Any]] = {}

    def _use_db(self) -> bool:
        return isinstance(self.db, Database) or (
            self.db is not None and hasattr(self.db, "pool") and hasattr(self.db, "list_skill_proposals")
        )

    def create(self, payload: dict[str, Any]) -> dict[str, Any]:
        kind = str(payload.get("kind") or "skill")
        if kind not in {"skill", "tool"}:
            raise ProposalError("kind трябва да е skill или tool")
        slug = safe_slug(str(payload.get("slug") or payload.get("tool_name") or ""))
        title = str(payload.get("title") or slug).strip()
        description = str(payload.get("description") or "").strip() or title
        row = {
            "agent_id": str(payload["agent_id"]) if payload.get("agent_id") else None,
            "conversation_id": str(payload["conversation_id"]) if payload.get("conversation_id") else None,
            "kind": kind,
            "slug": slug,
            "title": title,
            "description": description,
            "skill_markdown": payload.get("skill_markdown") if kind == "skill" else None,
            "tool_name": payload.get("tool_name") if kind == "tool" else None,
            "status": "pending",
        }
        if kind == "skill" and not str(row["skill_markdown"] or "").strip():
            row["skill_markdown"] = f"# {title}\n\n{description}\n"
        if kind == "tool" and not row["tool_name"]:
            row["tool_name"] = slug.replace("-", "_")
        if self._use_db():
            return self.db.create_skill_proposal(row)
        stored = {
            "id": str(uuid4()),
            **row,
            "created_at": datetime.now(timezone.utc),
            "resolved_at": None,
        }
        self._rows[stored["id"]] = stored
        return stored

    def list(self, agent_id: str | None = None, status: str | None = None) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_skill_proposals(agent_id, status)
        rows = list(self._rows.values())
        if agent_id:
            rows = [row for row in rows if str(row.get("agent_id") or "") == str(agent_id)]
        if status:
            rows = [row for row in rows if row.get("status") == status]
        return rows

    def get(self, proposal_id: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.get_skill_proposal(proposal_id)
        return self._rows.get(str(proposal_id))

    def resolve(self, proposal_id: str, status: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.resolve_skill_proposal(proposal_id, status)
        row = self._rows.get(str(proposal_id))
        if not row:
            return None
        row["status"] = status
        row["resolved_at"] = datetime.now(timezone.utc)
        return row


def install_proposal(
    settings: Settings,
    store: ProposalStore,
    permissions: Any,
    proposal_id: str,
    main_agent: str | None = None,
) -> dict[str, Any]:
    """Give the proposal to its agent, or to the main one when nobody is named."""
    row = store.get(proposal_id)
    if not row or row.get("status") != "pending":
        raise ProposalError("предложението не е намерено")
    agent_id = str(row.get("agent_id") or main_agent or "")
    if not agent_id:
        raise ProposalError("няма агент за това предложение")
    if row["kind"] == "skill":
        wanted = safe_slug(str(row["slug"]))
        # Общото умение остава за всички както е. Агентът получава своя версия до него.
        slug = free_slug(wanted, {skill.slug for skill in skill_registry(settings).load_all()})
        skill_path = own_skills_dir(settings, agent_id) / slug / "SKILL.md"
        atomic_write(skill_path, str(row.get("skill_markdown") or f"# {row['title']}\n"))
        skills = [item for item in permissions.get_settings(agent_id).get("skills") or [] if item not in {wanted, slug}]
        permissions.save_settings(agent_id, {"skills": [*skills, slug]})
        store.resolve(proposal_id, "installed")
        return {"ok": True, "status": "installed", "skill_path": str(skill_path)}
    tool_name = str(row.get("tool_name") or "")
    if not tool_name:
        raise ProposalError("липсва tool_name")
    permissions.set_policy(tool_name, "always_allow", agent_id)
    store.resolve(proposal_id, "installed")
    return {"ok": True, "status": "installed", "tool_name": tool_name}


def decline_proposal(store: ProposalStore, proposal_id: str) -> dict[str, Any]:
    row = store.get(proposal_id)
    if not row or row.get("status") != "pending":
        raise ProposalError("предложението не е намерено")
    store.resolve(proposal_id, "declined")
    return {"ok": True, "status": "declined"}
