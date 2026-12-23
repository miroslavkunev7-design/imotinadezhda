"""Automation persistence. Production uses Postgres; tests may use memory."""

from __future__ import annotations

import secrets
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from core.automation.triggers import PASSED, TRIGGER_TYPES, build_trigger, once_at
from core.db import Database


INTERRUPTED = "прекъсната от рестарт на сървъра"


def _now() -> datetime:
    return datetime.now(timezone.utc)


class AutomationStore:
    def __init__(self, db: Any | None = None) -> None:
        self.db = db
        self._automations: dict[str, dict[str, Any]] = {}
        self._runs: dict[str, dict[str, Any]] = {}
        self._notifications: dict[str, dict[str, Any]] = {}

    def uses_postgres(self) -> bool:
        return isinstance(self.db, Database) and hasattr(self.db, "list_automations")

    def _use_db(self) -> bool:
        # Real Database in production. Test doubles without Postgres stay in memory.
        if self.uses_postgres():
            return True
        return self.db is not None and hasattr(self.db, "pool") and hasattr(self.db, "list_automations")

    def list_automations(self, agent_id: str | None = None) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_automations(agent_id) if agent_id else self.db.list_automations()
        rows = list(self._automations.values())
        if agent_id:
            rows = [row for row in rows if str(row.get("agent_id") or "") == str(agent_id)]
        return rows

    def get_automation(self, automation_id: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.get_automation(str(automation_id))
        return self._automations.get(str(automation_id))

    def get_by_slug(self, slug: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.get_automation_by_webhook_slug(slug)
        for item in self._automations.values():
            if item.get("webhook_slug") == slug:
                return item
        return None

    def create_automation(self, payload: dict[str, Any]) -> dict[str, Any]:
        normalized = _normalize_automation(payload)
        # Адресът за извикване е един за целия сървър, а две рутини може да са с еднакъв текст.
        slug, number = normalized["webhook_slug"], 2
        while slug and self.get_by_slug(normalized["webhook_slug"]):
            normalized["webhook_slug"], number = f"{slug}-{number}", number + 1
        if self._use_db():
            return self.db.create_automation(normalized)
        row = {
            "id": str(uuid4()),
            **normalized,
            "created_at": _now(),
            "updated_at": _now(),
        }
        self._automations[row["id"]] = row
        return row

    def update_automation(self, automation_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        row = self.get_automation(automation_id)
        if not row:
            return None
        mapped = _normalize_patch(patch)
        _check_trigger({**row, **{key: value for key, value in mapped.items() if value is not None}})
        if self._use_db():
            return self.db.update_automation(str(automation_id), patch)
        for key, value in mapped.items():
            if value is not None and key in row:
                row[key] = value
        row["updated_at"] = _now()
        return row

    def delete_automation(self, automation_id: str) -> bool:
        if self._use_db():
            return self.db.delete_automation(str(automation_id))
        self._runs = {key: row for key, row in self._runs.items() if row["automation_id"] != str(automation_id)}
        return self._automations.pop(str(automation_id), None) is not None

    def create_run(self, automation_id: str, trigger_source: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        if self._use_db():
            return self.db.create_automation_run(str(automation_id), trigger_source, payload or {})
        row = {
            "id": str(uuid4()),
            "automation_id": str(automation_id),
            "status": "queued",
            "attempt": 1,
            "trigger_source": trigger_source,
            "input": payload or {},
            "output": None,
            "error": None,
            "started_at": None,
            "finished_at": None,
            "created_at": _now(),
        }
        self._runs[row["id"]] = row
        return row

    def update_run(self, run_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.update_automation_run(str(run_id), patch)
        row = self._runs.get(str(run_id))
        if not row:
            return None
        row.update(patch)
        return row

    def get_run(self, run_id: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.get_automation_run(str(run_id))
        return self._runs.get(str(run_id))

    def fail_interrupted(self) -> int:
        """Called once when the server starts: what was running then will not finish by itself."""
        if self._use_db():
            return self.db.fail_interrupted_runs(INTERRUPTED)
        rows = [row for row in self._runs.values() if row["status"] in {"queued", "running"}]
        for row in rows:
            row.update(status="failed", error=INTERRUPTED, finished_at=_now())
        return len(rows)

    def set_next_run(self, automation_id: str, moment: datetime | None) -> None:
        if self._use_db():
            self.db.set_automation_next_run(str(automation_id), moment)
        elif row := self._automations.get(str(automation_id)):
            row["next_run_at"] = moment

    def list_runs(self, automation_id: str, limit: int = 20) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_automation_runs(str(automation_id), limit)
        rows = [row for row in self._runs.values() if row["automation_id"] == str(automation_id)]
        rows.sort(key=lambda item: str(item.get("created_at")), reverse=True)
        return rows[:limit]

    def add_notification(
        self,
        title: str,
        body: str,
        severity: str = "info",
        automation_id: str | None = None,
        source_run_id: str | None = None,
        agent_id: str | None = None,
    ) -> dict[str, Any]:
        if self._use_db():
            return self.db.add_notification(title, body, severity, automation_id, source_run_id, agent_id)
        row = {
            "id": str(uuid4()),
            "automation_id": automation_id,
            "source_run_id": source_run_id,
            "agent_id": agent_id,
            "title": title,
            "body": body,
            "severity": severity,
            "read": False,
            "created_at": _now(),
        }
        self._notifications[row["id"]] = row
        return row

    def list_notifications(
        self,
        unread_only: bool = False,
        limit: int = 50,
        agent_id: str | None = None,
    ) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_notifications(unread_only, limit, agent_id)
        rows = list(self._notifications.values())
        if agent_id:
            rows = [row for row in rows if row.get("agent_id") in {None, str(agent_id)}]
        if unread_only:
            rows = [row for row in rows if not row.get("read")]
        rows.sort(key=lambda item: str(item.get("created_at")), reverse=True)
        return rows[:limit]

    def get_notification(self, notification_id: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.get_notification(str(notification_id))
        return self._notifications.get(str(notification_id))

    def mark_notification_read(self, notification_id: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.mark_notification_read(str(notification_id))
        row = self._notifications.get(str(notification_id))
        if not row:
            return None
        row["read"] = True
        return row


def _normalize_automation(payload: dict[str, Any]) -> dict[str, Any]:
    webhook_slug = payload.get("webhook_slug") or payload.get("slug")
    prompt = payload.get("prompt_template") or payload.get("prompt")
    if not payload.get("name") or not prompt or not payload.get("trigger_type"):
        raise ValueError("за рутината трябват име, задача и кога да тръгва")
    row = {
        "name": payload["name"],
        "description": payload.get("description"),
        "trigger_type": payload["trigger_type"],
        "trigger_config": payload.get("trigger_config") or {},
        "prompt_template": prompt,
        "mode": payload.get("mode") or "ops",
        "enabled": bool(payload.get("enabled", True)),
        "max_retries": int(payload.get("max_retries", 3)),
        "webhook_slug": webhook_slug,
        # Който знае само адреса на рутината, не може да я пусне: за това е нейният собствен ключ.
        "webhook_secret": payload.get("webhook_secret")
        or (secrets.token_urlsafe(24) if payload["trigger_type"] == "webhook" else None),
        "next_run_at": payload.get("next_run_at"),
        "agent_id": str(payload["agent_id"]) if payload.get("agent_id") else None,
    }
    _check_trigger(row)
    return row


def _check_trigger(row: dict[str, Any]) -> None:
    """A routine that is on must be possible to schedule. A paused one is checked when it is switched on."""
    if row.get("enabled") or row["trigger_type"] not in TRIGGER_TYPES:
        build_trigger(row)
        if row["trigger_type"] == "once" and once_at(row) <= _now():
            raise ValueError(PASSED)


def _normalize_patch(patch: dict[str, Any]) -> dict[str, Any]:
    mapped = {key: value for key, value in patch.items() if key != "agent_id"}
    if "prompt" in mapped and "prompt_template" not in mapped:
        mapped["prompt_template"] = mapped.pop("prompt")
    if "slug" in mapped and "webhook_slug" not in mapped:
        mapped["webhook_slug"] = mapped.pop("slug")
    return mapped
