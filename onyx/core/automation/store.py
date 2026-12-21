"""Automation persistence with Postgres or in-memory fallback for tests."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4


def _now() -> datetime:
    return datetime.now(timezone.utc)


class AutomationStore:
    def __init__(self, db: Any | None = None) -> None:
        self.db = db
        self._automations: dict[str, dict[str, Any]] = {}
        self._runs: dict[str, dict[str, Any]] = {}
        self._notifications: dict[str, dict[str, Any]] = {}

    def _use_db(self) -> bool:
        return self.db is not None and hasattr(self.db, "list_automations") and hasattr(self.db, "pool")

    def list_automations(self) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_automations()
        return list(self._automations.values())

    def get_automation(self, automation_id: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.get_automation(automation_id)
        return self._automations.get(str(automation_id))

    def get_by_slug(self, slug: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.get_automation_by_slug(slug)
        for item in self._automations.values():
            if item.get("slug") == slug:
                return item
        return None

    def create_automation(self, payload: dict[str, Any]) -> dict[str, Any]:
        if self._use_db():
            return self.db.create_automation(payload)
        row = {
            "id": str(uuid4()),
            "name": payload["name"],
            "slug": payload["slug"],
            "enabled": bool(payload.get("enabled", True)),
            "trigger_type": payload["trigger_type"],
            "trigger_config": payload.get("trigger_config") or {},
            "prompt": payload["prompt"],
            "mode": payload.get("mode") or "ops",
            "depth": payload.get("depth") or "auto",
            "timezone": payload.get("timezone") or "Europe/Sofia",
            "max_retries": int(payload.get("max_retries", 3)),
            "webhook_secret": payload.get("webhook_secret"),
            "created_at": _now(),
            "updated_at": _now(),
        }
        self._automations[row["id"]] = row
        return row

    def update_automation(self, automation_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.update_automation(automation_id, patch)
        row = self._automations.get(str(automation_id))
        if not row:
            return None
        for key, value in patch.items():
            if value is not None and key in row:
                row[key] = value
        row["updated_at"] = _now()
        return row

    def delete_automation(self, automation_id: str) -> bool:
        if self._use_db():
            return self.db.delete_automation(automation_id)
        return self._automations.pop(str(automation_id), None) is not None

    def create_run(self, automation_id: str, trigger_source: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        if self._use_db():
            return self.db.create_automation_run(automation_id, trigger_source, payload or {})
        row = {
            "id": str(uuid4()),
            "automation_id": str(automation_id),
            "status": "pending",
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
            return self.db.update_automation_run(run_id, patch)
        row = self._runs.get(str(run_id))
        if not row:
            return None
        row.update(patch)
        return row

    def list_runs(self, automation_id: str, limit: int = 20) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_automation_runs(automation_id, limit)
        rows = [row for row in self._runs.values() if row["automation_id"] == str(automation_id)]
        rows.sort(key=lambda item: str(item.get("created_at")), reverse=True)
        return rows[:limit]

    def add_notification(
        self,
        title: str,
        body: str,
        level: str = "info",
        automation_id: str | None = None,
        run_id: str | None = None,
    ) -> dict[str, Any]:
        if self._use_db():
            return self.db.add_notification(title, body, level, automation_id, run_id)
        row = {
            "id": str(uuid4()),
            "automation_id": automation_id,
            "run_id": run_id,
            "title": title,
            "body": body,
            "level": level,
            "read": False,
            "created_at": _now(),
        }
        self._notifications[row["id"]] = row
        return row

    def list_notifications(self, unread_only: bool = False, limit: int = 50) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_notifications(unread_only, limit)
        rows = list(self._notifications.values())
        if unread_only:
            rows = [row for row in rows if not row.get("read")]
        rows.sort(key=lambda item: str(item.get("created_at")), reverse=True)
        return rows[:limit]

    def mark_notification_read(self, notification_id: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.mark_notification_read(notification_id)
        row = self._notifications.get(str(notification_id))
        if not row:
            return None
        row["read"] = True
        return row
