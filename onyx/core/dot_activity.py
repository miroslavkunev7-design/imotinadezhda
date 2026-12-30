"""Per-Dot activity feed and native proactivity preferences for Onyx 7.3.

Every meaningful autonomous action is stored as a durable activity event.
Proactive alerts are gated locally: proactivity level, quiet hours in the Dot
timezone (default Europe/Sofia), and a daily cap. No n8n or paid notifier.
"""

from __future__ import annotations

import json
import logging
import re
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from core.dot_memory import DEFAULT_TENANT, redact_secrets

log = logging.getLogger("onyx.dot_activity")

EVENT_TYPES = (
    "task_run",
    "handoff_in",
    "handoff_out",
    "memory_compact",
    "plugin_event",
    "proactive_alert",
    "system",
)
SEVERITIES = ("info", "success", "warning", "error")
LEVELS = ("off", "low", "balanced", "high")
DEFAULT_TZ = "Europe/Sofia"
DEFAULT_QUIET_START = "22:00"
DEFAULT_QUIET_END = "08:00"
DEFAULT_LEVEL = "balanced"
DEFAULT_CAP = 10
PAGE_LIMIT = 50

_HHMM = re.compile(r"^(\d{1,2}):(\d{2})$")
_STORE: DotActivity | None = None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat()


def _parse_dt(value: Any) -> datetime | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    text = str(value).strip()
    if not text:
        return None
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def sqlite_path(settings: Any) -> Path:
    workspace = Path(getattr(settings, "onyx_workspace_dir", "/opt/onyx/workspace"))
    preferred = (
        Path("/opt/onyx/data") / "dot_activity.sqlite"
        if str(workspace).startswith("/opt/onyx")
        else workspace.parent / "data" / "dot_activity.sqlite"
    )
    try:
        preferred.parent.mkdir(parents=True, exist_ok=True)
        return preferred
    except OSError:
        fallback = Path("/tmp") / "onyx-data" / "dot_activity.sqlite"
        fallback.parent.mkdir(parents=True, exist_ok=True)
        return fallback


def _use_postgres(db: Any) -> bool:
    return db is not None and hasattr(db, "pool") and type(db).__name__ == "Database"


class DotActivityError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


def resolve_timezone(name: str | None) -> ZoneInfo:
    label = (name or DEFAULT_TZ).strip() or DEFAULT_TZ
    try:
        return ZoneInfo(label)
    except ZoneInfoNotFoundError as exc:
        raise DotActivityError(400, f"непозната часова зона: {label}") from exc


def parse_hhmm(value: str | None, fallback: str) -> str:
    text = str(value or fallback).strip() or fallback
    match = _HHMM.fullmatch(text)
    if not match or not (0 <= int(match[1]) <= 23 and 0 <= int(match[2]) <= 59):
        raise DotActivityError(400, "часът трябва да е във формат HH:MM")
    return f"{int(match[1]):02d}:{match[2]}"


def _minutes(hhmm: str) -> int:
    hour, minute = (int(part) for part in hhmm.split(":"))
    return hour * 60 + minute


def in_quiet_hours(
    now: datetime,
    start: str = DEFAULT_QUIET_START,
    end: str = DEFAULT_QUIET_END,
    tz_name: str = DEFAULT_TZ,
) -> bool:
    """True when local time is inside [start, end). Overnight windows wrap midnight."""
    zone = resolve_timezone(tz_name)
    moment = now if now.tzinfo else now.replace(tzinfo=timezone.utc)
    local = moment.astimezone(zone)
    current = local.hour * 60 + local.minute
    begin = _minutes(parse_hhmm(start, DEFAULT_QUIET_START))
    finish = _minutes(parse_hhmm(end, DEFAULT_QUIET_END))
    if begin == finish:
        return False
    if begin < finish:
        return begin <= current < finish
    return current >= begin or current < finish


def bind_activity(store: DotActivity | None) -> None:
    global _STORE
    _STORE = store


def current_activity() -> DotActivity | None:
    return _STORE


def record_dot_activity(
    tenant_id: str,
    dot_id: str,
    event_type: str,
    severity: str,
    title: str,
    summary: str = "",
    metadata_json: dict[str, Any] | str | None = None,
) -> dict[str, Any] | None:
    """Persist one activity event. No-ops when the Stage 4 store is not bound."""
    store = _STORE
    if store is None or not dot_id:
        return None
    try:
        return store.record(
            tenant_id or DEFAULT_TENANT,
            str(dot_id),
            event_type,
            severity,
            title,
            summary,
            metadata_json,
        )
    except Exception:  # noqa: BLE001 - activity must never break the originating action
        log.warning("записът в активността на точката не мина", exc_info=True)
        return None


def can_emit_proactive_alert(tenant_id: str, dot_id: str, now: datetime | None = None) -> bool:
    """Native gate: level, quiet hours in the Dot timezone, and daily_cap."""
    store = _STORE
    if store is None:
        return False
    return bool(store.can_emit(tenant_id or DEFAULT_TENANT, str(dot_id), now or _now()).get("allowed"))


class DotActivity:
    """Activity events and proactivity prefs. Postgres in production, SQLite for tests."""

    def __init__(
        self,
        settings: Any,
        db: Any | None = None,
        agents: Any | None = None,
        workspace: Any | None = None,
    ) -> None:
        self.settings = settings
        self.db = db
        self.agents = agents
        self.workspace = workspace
        self._lock = threading.RLock()
        self._pg = _use_postgres(db)
        self._sqlite: sqlite3.Connection | None = None
        if self._pg:
            self._ensure_postgres()
        else:
            self._open_sqlite()

    def _ensure_postgres(self) -> None:
        sql_path = Path(__file__).resolve().parent / "migrations" / "027_dot_stage4_activity_proactivity.sql"
        try:
            sql = sql_path.read_text(encoding="utf-8")
            with self.db.pool.connection() as conn:
                conn.execute(sql)
        except Exception:  # noqa: BLE001
            log.debug("dot activity postgres schema ensure skipped", exc_info=True)

    def _open_sqlite(self) -> None:
        path = sqlite_path(self.settings)
        self._sqlite = sqlite3.connect(str(path), check_same_thread=False)
        self._sqlite.row_factory = sqlite3.Row
        self._sqlite.execute("PRAGMA journal_mode=WAL")
        self._sqlite.executescript(
            """
            CREATE TABLE IF NOT EXISTS dot_activity_events (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL DEFAULT 'default',
                dot_id TEXT NOT NULL,
                event_type TEXT NOT NULL,
                severity TEXT NOT NULL,
                title TEXT NOT NULL,
                summary TEXT NOT NULL DEFAULT '',
                metadata_json TEXT NOT NULL DEFAULT '{}',
                read_at TEXT,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS dot_activity_events_dot_idx
                ON dot_activity_events (tenant_id, dot_id, created_at);
            CREATE TABLE IF NOT EXISTS dot_proactivity_prefs (
                tenant_id TEXT NOT NULL DEFAULT 'default',
                dot_id TEXT NOT NULL,
                proactivity_level TEXT NOT NULL DEFAULT 'balanced',
                quiet_hours_start TEXT NOT NULL DEFAULT '22:00',
                quiet_hours_end TEXT NOT NULL DEFAULT '08:00',
                timezone TEXT NOT NULL DEFAULT 'Europe/Sofia',
                allow_task_alerts INTEGER NOT NULL DEFAULT 1,
                allow_handoff_alerts INTEGER NOT NULL DEFAULT 1,
                allow_suggestions INTEGER NOT NULL DEFAULT 1,
                daily_cap INTEGER NOT NULL DEFAULT 10,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (tenant_id, dot_id)
            );
            """
        )
        self._sqlite.commit()

    def close(self) -> None:
        if self._sqlite is not None:
            self._sqlite.close()
            self._sqlite = None

    def _ph(self) -> str:
        return "%s" if self._pg else "?"

    def _rows(self, sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        if self._pg:
            with self.db.pool.connection() as conn:
                return [dict(row) for row in conn.execute(sql, params).fetchall()]
        assert self._sqlite is not None
        return [dict(row) for row in self._sqlite.execute(sql, params).fetchall()]

    def _row(self, sql: str, params: tuple[Any, ...] = ()) -> dict[str, Any] | None:
        rows = self._rows(sql, params)
        return rows[0] if rows else None

    def _run(self, sql: str, params: tuple[Any, ...] = ()) -> None:
        if self._pg:
            with self.db.pool.connection() as conn:
                conn.execute(sql, params)
            return
        assert self._sqlite is not None
        self._sqlite.execute(sql, params)
        self._sqlite.commit()

    def _bool(self, value: Any) -> bool:
        return bool(value) and value != 0 and value != "0"

    def _flag(self, value: bool) -> Any:
        if self._pg:
            return bool(value)
        return 1 if value else 0

    def _assert_dot(self, dot_id: str, tenant_id: str | None = None) -> str:
        tenant = tenant_id or DEFAULT_TENANT
        if self.agents is not None:
            agent = self.agents.get_agent(str(dot_id))
            if not agent:
                raise DotActivityError(404, "точката не е намерена")
        return tenant

    def _meta(self, value: Any) -> dict[str, Any]:
        if isinstance(value, dict):
            return value
        if isinstance(value, str) and value.strip():
            try:
                parsed = json.loads(value)
            except json.JSONDecodeError:
                return {"raw": value}
            return parsed if isinstance(parsed, dict) else {"value": parsed}
        return {}

    def _public_event(self, row: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": str(row["id"]),
            "tenant_id": str(row.get("tenant_id") or DEFAULT_TENANT),
            "dot_id": str(row["dot_id"]),
            "event_type": row["event_type"],
            "severity": row["severity"],
            "title": row["title"],
            "summary": row.get("summary") or "",
            "metadata_json": self._meta(row.get("metadata_json")),
            "read_at": str(row["read_at"]) if row.get("read_at") else None,
            "created_at": str(row.get("created_at") or ""),
            "unread": not row.get("read_at"),
        }

    def default_prefs(self, tenant_id: str, dot_id: str) -> dict[str, Any]:
        return {
            "tenant_id": tenant_id,
            "dot_id": str(dot_id),
            "proactivity_level": DEFAULT_LEVEL,
            "quiet_hours_start": DEFAULT_QUIET_START,
            "quiet_hours_end": DEFAULT_QUIET_END,
            "timezone": DEFAULT_TZ,
            "allow_task_alerts": True,
            "allow_handoff_alerts": True,
            "allow_suggestions": True,
            "daily_cap": DEFAULT_CAP,
            "updated_at": "",
        }

    def _public_prefs(self, row: dict[str, Any] | None, tenant_id: str, dot_id: str) -> dict[str, Any]:
        if not row:
            return self.default_prefs(tenant_id, dot_id)
        return {
            "tenant_id": str(row.get("tenant_id") or tenant_id),
            "dot_id": str(row.get("dot_id") or dot_id),
            "proactivity_level": row.get("proactivity_level") or DEFAULT_LEVEL,
            "quiet_hours_start": row.get("quiet_hours_start") or DEFAULT_QUIET_START,
            "quiet_hours_end": row.get("quiet_hours_end") or DEFAULT_QUIET_END,
            "timezone": row.get("timezone") or DEFAULT_TZ,
            "allow_task_alerts": self._bool(row.get("allow_task_alerts")),
            "allow_handoff_alerts": self._bool(row.get("allow_handoff_alerts")),
            "allow_suggestions": self._bool(row.get("allow_suggestions")),
            "daily_cap": int(row.get("daily_cap") if row.get("daily_cap") is not None else DEFAULT_CAP),
            "updated_at": str(row.get("updated_at") or ""),
        }

    def record(
        self,
        tenant_id: str,
        dot_id: str,
        event_type: str,
        severity: str,
        title: str,
        summary: str = "",
        metadata_json: dict[str, Any] | str | None = None,
    ) -> dict[str, Any]:
        tenant = tenant_id or DEFAULT_TENANT
        kind = (event_type or "system").strip()
        if kind not in EVENT_TYPES:
            kind = "system"
        level = (severity or "info").strip()
        if level not in SEVERITIES:
            level = "info"
        heading = redact_secrets(str(title or "")).strip() or "Събитие"
        body = redact_secrets(str(summary or "")).strip()
        meta = self._meta(metadata_json)
        blob = json.dumps(meta, ensure_ascii=False)
        event_id = str(uuid4())
        now = _iso(_now()) or ""
        with self._lock:
            if self._pg:
                self._run(
                    """
                    INSERT INTO dot_activity_events
                    (id, tenant_id, dot_id, event_type, severity, title, summary, metadata_json, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, now())
                    """,
                    (event_id, tenant, str(dot_id), kind, level, heading, body, blob),
                )
            else:
                self._run(
                    """
                    INSERT INTO dot_activity_events
                    (id, tenant_id, dot_id, event_type, severity, title, summary, metadata_json, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (event_id, tenant, str(dot_id), kind, level, heading, body, blob, now),
                )
        row = self._row(f"SELECT * FROM dot_activity_events WHERE id = {self._ph()}", (event_id,))
        return self._public_event(row or {"id": event_id, "dot_id": dot_id, "tenant_id": tenant, "event_type": kind, "severity": level, "title": heading, "summary": body, "metadata_json": meta, "created_at": now})

    def unread_count(self, tenant_id: str, dot_id: str | None = None, dot_ids: list[str] | None = None) -> int:
        tenant = tenant_id or DEFAULT_TENANT
        if dot_id:
            row = self._row(
                f"""
                SELECT count(*) AS n FROM dot_activity_events
                WHERE tenant_id = {self._ph()} AND dot_id = {self._ph()} AND read_at IS NULL
                """,
                (tenant, str(dot_id)),
            )
        elif dot_ids is not None:
            ids = [str(item) for item in dot_ids if str(item).strip()]
            if not ids:
                return 0
            marks = ", ".join(self._ph() for _ in ids)
            row = self._row(
                f"""
                SELECT count(*) AS n FROM dot_activity_events
                WHERE tenant_id = {self._ph()} AND read_at IS NULL AND dot_id IN ({marks})
                """,
                (tenant, *ids),
            )
        else:
            row = self._row(
                f"SELECT count(*) AS n FROM dot_activity_events WHERE tenant_id = {self._ph()} AND read_at IS NULL",
                (tenant,),
            )
        return int((row or {}).get("n") or 0)

    def list_events(
        self,
        dot_id: str,
        *,
        tenant_id: str | None = None,
        limit: int = PAGE_LIMIT,
        unread_only: bool = False,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        limit = max(1, min(int(limit or PAGE_LIMIT), 200))
        unread_sql = " AND read_at IS NULL" if unread_only else ""
        rows = self._rows(
            f"""
            SELECT * FROM dot_activity_events
            WHERE tenant_id = {self._ph()} AND dot_id = {self._ph()}{unread_sql}
            ORDER BY created_at DESC
            LIMIT {self._ph()}
            """,
            (tenant, str(dot_id), limit),
        )
        return {
            "ok": True,
            "dot_id": str(dot_id),
            "events": [self._public_event(row) for row in rows],
            "unread_count": self.unread_count(tenant, str(dot_id)),
        }

    def list_all(
        self,
        *,
        tenant_id: str | None = None,
        limit: int = PAGE_LIMIT,
        unread_only: bool = False,
        dot_ids: list[str] | None = None,
    ) -> dict[str, Any]:
        tenant = tenant_id or DEFAULT_TENANT
        limit = max(1, min(int(limit or PAGE_LIMIT), 200))
        unread_sql = " AND read_at IS NULL" if unread_only else ""
        ids = [str(item) for item in (dot_ids or []) if str(item).strip()] if dot_ids is not None else None
        if ids is not None and self._pg:
            from core.dot_access import is_uuid

            ids = [item for item in ids if is_uuid(item)]
        if ids is not None and not ids:
            return {"ok": True, "events": [], "unread_count": 0}
        scope_sql = ""
        params: tuple[Any, ...] = (tenant, limit)
        if ids is not None:
            marks = ", ".join(self._ph() for _ in ids)
            scope_sql = f" AND dot_id IN ({marks})"
            params = (tenant, *ids, limit)
        rows = self._rows(
            f"""
            SELECT * FROM dot_activity_events
            WHERE tenant_id = {self._ph()}{unread_sql}{scope_sql}
            ORDER BY created_at DESC
            LIMIT {self._ph()}
            """,
            params,
        )
        return {
            "ok": True,
            "events": [self._public_event(row) for row in rows],
            "unread_count": self.unread_count(tenant, dot_ids=ids),
        }

    def mark_read(
        self,
        dot_id: str,
        event_ids: list[str] | None = None,
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        stamp = _iso(_now()) or ""
        ids = [str(item) for item in (event_ids or []) if str(item).strip()]
        with self._lock:
            if ids:
                marked = 0
                for event_id in ids:
                    row = self._row(
                        f"""
                        SELECT id FROM dot_activity_events
                        WHERE id = {self._ph()} AND tenant_id = {self._ph()} AND dot_id = {self._ph()}
                        """,
                        (event_id, tenant, str(dot_id)),
                    )
                    if not row:
                        continue
                    if self._pg:
                        self._run(
                            """
                            UPDATE dot_activity_events SET read_at = now()
                            WHERE id = %s AND tenant_id = %s AND dot_id = %s AND read_at IS NULL
                            """,
                            (event_id, tenant, str(dot_id)),
                        )
                    else:
                        self._run(
                            """
                            UPDATE dot_activity_events SET read_at = ?
                            WHERE id = ? AND tenant_id = ? AND dot_id = ? AND read_at IS NULL
                            """,
                            (stamp, event_id, tenant, str(dot_id)),
                        )
                    marked += 1
            else:
                if self._pg:
                    self._run(
                        """
                        UPDATE dot_activity_events SET read_at = now()
                        WHERE tenant_id = %s AND dot_id = %s AND read_at IS NULL
                        """,
                        (tenant, str(dot_id)),
                    )
                else:
                    self._run(
                        """
                        UPDATE dot_activity_events SET read_at = ?
                        WHERE tenant_id = ? AND dot_id = ? AND read_at IS NULL
                        """,
                        (stamp, tenant, str(dot_id)),
                    )
                marked = 0
        feed = self.list_events(dot_id, tenant_id=tenant, limit=PAGE_LIMIT)
        return {
            "ok": True,
            "dot_id": str(dot_id),
            "marked": marked if ids else None,
            "unread_count": feed["unread_count"],
            "events": feed["events"],
        }

    def get_prefs(self, dot_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        row = self._row(
            f"SELECT * FROM dot_proactivity_prefs WHERE tenant_id = {self._ph()} AND dot_id = {self._ph()}",
            (tenant, str(dot_id)),
        )
        return {"ok": True, "prefs": self._public_prefs(row, tenant, str(dot_id))}

    def put_prefs(
        self,
        dot_id: str,
        *,
        tenant_id: str | None = None,
        proactivity_level: str | None = None,
        quiet_hours_start: str | None = None,
        quiet_hours_end: str | None = None,
        timezone_name: str | None = None,
        allow_task_alerts: bool | None = None,
        allow_handoff_alerts: bool | None = None,
        allow_suggestions: bool | None = None,
        daily_cap: int | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        current = self.get_prefs(dot_id, tenant)["prefs"]
        level = (proactivity_level if proactivity_level is not None else current["proactivity_level"]).strip().lower()
        if level not in LEVELS:
            raise DotActivityError(400, "proactivity_level трябва да е off, low, balanced или high")
        start = parse_hhmm(quiet_hours_start if quiet_hours_start is not None else current["quiet_hours_start"], DEFAULT_QUIET_START)
        end = parse_hhmm(quiet_hours_end if quiet_hours_end is not None else current["quiet_hours_end"], DEFAULT_QUIET_END)
        zone = (timezone_name if timezone_name is not None else current["timezone"]).strip() or DEFAULT_TZ
        resolve_timezone(zone)
        task_alerts = current["allow_task_alerts"] if allow_task_alerts is None else bool(allow_task_alerts)
        handoff_alerts = current["allow_handoff_alerts"] if allow_handoff_alerts is None else bool(allow_handoff_alerts)
        suggestions = current["allow_suggestions"] if allow_suggestions is None else bool(allow_suggestions)
        cap = current["daily_cap"] if daily_cap is None else int(daily_cap)
        if cap < 0:
            raise DotActivityError(400, "daily_cap не може да е отрицателен")
        now = _iso(_now()) or ""
        existing = self._row(
            f"SELECT dot_id FROM dot_proactivity_prefs WHERE tenant_id = {self._ph()} AND dot_id = {self._ph()}",
            (tenant, str(dot_id)),
        )
        if existing:
            if self._pg:
                self._run(
                    """
                    UPDATE dot_proactivity_prefs
                    SET proactivity_level = %s, quiet_hours_start = %s, quiet_hours_end = %s, timezone = %s,
                        allow_task_alerts = %s, allow_handoff_alerts = %s, allow_suggestions = %s,
                        daily_cap = %s, updated_at = now()
                    WHERE tenant_id = %s AND dot_id = %s
                    """,
                    (level, start, end, zone, task_alerts, handoff_alerts, suggestions, cap, tenant, str(dot_id)),
                )
            else:
                self._run(
                    """
                    UPDATE dot_proactivity_prefs
                    SET proactivity_level = ?, quiet_hours_start = ?, quiet_hours_end = ?, timezone = ?,
                        allow_task_alerts = ?, allow_handoff_alerts = ?, allow_suggestions = ?,
                        daily_cap = ?, updated_at = ?
                    WHERE tenant_id = ? AND dot_id = ?
                    """,
                    (
                        level,
                        start,
                        end,
                        zone,
                        self._flag(task_alerts),
                        self._flag(handoff_alerts),
                        self._flag(suggestions),
                        cap,
                        now,
                        tenant,
                        str(dot_id),
                    ),
                )
        else:
            if self._pg:
                self._run(
                    """
                    INSERT INTO dot_proactivity_prefs
                    (tenant_id, dot_id, proactivity_level, quiet_hours_start, quiet_hours_end, timezone,
                     allow_task_alerts, allow_handoff_alerts, allow_suggestions, daily_cap, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now())
                    """,
                    (tenant, str(dot_id), level, start, end, zone, task_alerts, handoff_alerts, suggestions, cap),
                )
            else:
                self._run(
                    """
                    INSERT INTO dot_proactivity_prefs
                    (tenant_id, dot_id, proactivity_level, quiet_hours_start, quiet_hours_end, timezone,
                     allow_task_alerts, allow_handoff_alerts, allow_suggestions, daily_cap, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        tenant,
                        str(dot_id),
                        level,
                        start,
                        end,
                        zone,
                        self._flag(task_alerts),
                        self._flag(handoff_alerts),
                        self._flag(suggestions),
                        cap,
                        now,
                    ),
                )
        return self.get_prefs(dot_id, tenant)

    def _today_bounds(self, now: datetime, tz_name: str) -> tuple[datetime, datetime]:
        zone = resolve_timezone(tz_name)
        moment = now if now.tzinfo else now.replace(tzinfo=timezone.utc)
        local = moment.astimezone(zone)
        start_local = local.replace(hour=0, minute=0, second=0, microsecond=0)
        end_local = start_local.replace(hour=23, minute=59, second=59, microsecond=999999)
        return start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc)

    def proactive_count_today(self, tenant_id: str, dot_id: str, now: datetime, tz_name: str) -> int:
        start, end = self._today_bounds(now, tz_name)
        if self._pg:
            row = self._row(
                """
                SELECT count(*) AS n FROM dot_activity_events
                WHERE tenant_id = %s AND dot_id = %s AND event_type = 'proactive_alert'
                  AND created_at >= %s AND created_at <= %s
                """,
                (tenant_id, str(dot_id), start, end),
            )
            return int((row or {}).get("n") or 0)
        rows = self._rows(
            """
            SELECT created_at FROM dot_activity_events
            WHERE tenant_id = ? AND dot_id = ? AND event_type = 'proactive_alert'
            """,
            (tenant_id, str(dot_id)),
        )
        count = 0
        for row in rows:
            stamp = _parse_dt(row.get("created_at"))
            if stamp is not None and start <= stamp <= end:
                count += 1
        return count

    def can_emit(self, tenant_id: str, dot_id: str, now: datetime | None = None) -> dict[str, Any]:
        moment = now or _now()
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
        try:
            prefs = self.get_prefs(dot_id, tenant_id)["prefs"]
        except DotActivityError:
            prefs = self.default_prefs(tenant_id or DEFAULT_TENANT, str(dot_id))
        level = prefs["proactivity_level"]
        if level == "off":
            return {"allowed": False, "reason": "проактивността е изключена", "prefs": prefs}
        if in_quiet_hours(moment, prefs["quiet_hours_start"], prefs["quiet_hours_end"], prefs["timezone"]):
            return {"allowed": False, "reason": "тихи часове", "prefs": prefs}
        used = self.proactive_count_today(tenant_id or DEFAULT_TENANT, str(dot_id), moment, prefs["timezone"])
        if used >= int(prefs["daily_cap"]):
            return {"allowed": False, "reason": "достигнат дневен лимит", "prefs": prefs, "used_today": used}
        return {"allowed": True, "reason": "разрешено", "prefs": prefs, "used_today": used}

    def build_digest(self, dot_id: str, tenant_id: str, prefs: dict[str, Any]) -> dict[str, Any]:
        due_tasks: list[dict[str, Any]] = []
        recent_runs: list[dict[str, Any]] = []
        unchecked: list[dict[str, Any]] = []
        workspace = self.workspace
        if workspace is not None:
            try:
                tasks = workspace.list_tasks(str(dot_id), tenant_id).get("tasks") or []
            except Exception:  # noqa: BLE001
                tasks = []
            now = _now()
            for task in tasks:
                latest = task.get("latest_run")
                if latest:
                    recent_runs.append(
                        {
                            "task_id": task.get("id"),
                            "title": task.get("title"),
                            "status": latest.get("status"),
                            "finished_at": latest.get("finished_at"),
                            "summary": (latest.get("result_text") or latest.get("error") or "")[:240],
                        }
                    )
                nxt = _parse_dt(task.get("next_run_at"))
                if task.get("enabled") and nxt is not None and nxt <= now:
                    due_tasks.append({"task_id": task.get("id"), "title": task.get("title"), "next_run_at": task.get("next_run_at")})
            try:
                lists = workspace.list_lists(str(dot_id), tenant_id).get("lists") or []
            except Exception:  # noqa: BLE001
                lists = []
            for listing in lists:
                for item in listing.get("items") or []:
                    if not item.get("checked"):
                        unchecked.append(
                            {
                                "list_id": listing.get("id"),
                                "list_title": listing.get("title"),
                                "item_id": item.get("id"),
                                "text": item.get("text"),
                                "due_date": item.get("due_date"),
                            }
                        )
        if not prefs.get("allow_task_alerts"):
            due_tasks = []
            recent_runs = []
        return {
            "due_tasks": due_tasks,
            "recent_runs": recent_runs[:12],
            "unchecked_items": unchecked[:40],
            "counts": {
                "due_tasks": len(due_tasks),
                "recent_runs": len(recent_runs[:12]),
                "unchecked_items": len(unchecked),
            },
        }

    def check_proactivity(
        self,
        dot_id: str,
        *,
        tenant_id: str | None = None,
        emit: bool = True,
        now: datetime | None = None,
        kind: str = "checkin",
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        moment = now or _now()
        gate = self.can_emit(tenant, str(dot_id), moment)
        prefs = gate["prefs"]
        digest = self.build_digest(str(dot_id), tenant, prefs)
        allowed = bool(gate.get("allowed"))
        reason = str(gate.get("reason") or "")
        if allowed and not prefs.get("allow_suggestions") and kind in {"checkin", "suggestion", "digest"}:
            allowed = False
            reason = "предложенията са изключени"
        if allowed and prefs.get("proactivity_level") == "low":
            actionable = digest["counts"]["due_tasks"] or digest["counts"]["unchecked_items"] or any(
                row.get("status") == "failed" for row in digest["recent_runs"]
            )
            if not actionable:
                allowed = False
                reason = "ниво low изисква дължима задача или отворен ред"
        event = None
        if allowed and emit:
            lines = ["Проактивен преглед на тази точка."]
            if digest["due_tasks"]:
                lines.append("Дължими задачи: " + ", ".join(str(row.get("title") or "") for row in digest["due_tasks"]))
            if digest["recent_runs"]:
                lines.append(
                    "Последни изпълнения: "
                    + ", ".join(f"{row.get('title')} ({row.get('status')})" for row in digest["recent_runs"][:6])
                )
            if digest["unchecked_items"]:
                lines.append(
                    "Отворени редове: " + ", ".join(str(row.get("text") or "") for row in digest["unchecked_items"][:8])
                )
            if len(lines) == 1:
                lines.append("Няма дължими задачи и няма отворени редове.")
            event = self.record(
                tenant,
                str(dot_id),
                "proactive_alert",
                "info",
                "Проактивен преглед",
                "\n".join(lines),
                {"kind": kind, "digest": digest, "timezone": prefs.get("timezone")},
            )
        return {
            "ok": True,
            "dot_id": str(dot_id),
            "allowed": allowed,
            "reason": reason,
            "prefs": prefs,
            "digest": digest,
            "emitted": event,
            "used_today": gate.get("used_today", 0),
        }
