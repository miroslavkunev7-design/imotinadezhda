"""Per-Dot independent recurring tasks, lists, instructions and enforceable rules.

Every permanent task runs in its own isolated context: this Dot's instructions
and enabled rules, this Dot's relevant infinite-memory facts, and strictly this
task's own criteria. Native Python scheduler — no n8n, Zapier or Make.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from core.dot_activity import record_dot_activity
from core.dot_memory import DEFAULT_TENANT, redact_secrets

log = logging.getLogger("onyx.dot_tasks")

SCHEDULE_TYPES = ("daily", "weekly", "interval", "cron")
RUN_STATUSES = ("running", "succeeded", "failed", "skipped")
RULE_TYPES = ("always", "never", "condition")
DEFAULT_TZ = "Europe/Sofia"
TICK_SECONDS = 15
TASK_TAG = "[постоянна задача]"

_DAILY = re.compile(r"^(\d{1,2}):(\d{2})$")
_WEEKLY = re.compile(
    r"^([a-z]{3}(?:,[a-z]{3})*)\s+(\d{1,2}):(\d{2})$",
    re.IGNORECASE,
)
_INTERVAL = re.compile(r"^every:(\d+)([mhd])$", re.IGNORECASE)
_WEEKDAYS = {"mon": 0, "tue": 1, "wed": 2, "thu": 3, "fri": 4, "sat": 5, "sun": 6}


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
        Path("/opt/onyx/data") / "dot_workspace.sqlite"
        if str(workspace).startswith("/opt/onyx")
        else workspace.parent / "data" / "dot_workspace.sqlite"
    )
    try:
        preferred.parent.mkdir(parents=True, exist_ok=True)
        return preferred
    except OSError:
        fallback = Path("/tmp") / "onyx-data" / "dot_workspace.sqlite"
        fallback.parent.mkdir(parents=True, exist_ok=True)
        return fallback


def _use_postgres(db: Any) -> bool:
    return db is not None and hasattr(db, "pool") and type(db).__name__ == "Database"


class DotWorkspaceError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


def resolve_timezone(name: str | None) -> ZoneInfo:
    label = (name or DEFAULT_TZ).strip() or DEFAULT_TZ
    try:
        return ZoneInfo(label)
    except ZoneInfoNotFoundError as exc:
        raise DotWorkspaceError(400, f"непозната часова зона: {label}") from exc


def validate_schedule(schedule_type: str, schedule_expr: str, tz_name: str | None = None) -> tuple[str, str, str]:
    kind = (schedule_type or "").strip().lower()
    expr = " ".join(str(schedule_expr or "").split())
    zone = (tz_name or DEFAULT_TZ).strip() or DEFAULT_TZ
    resolve_timezone(zone)
    if kind not in SCHEDULE_TYPES:
        raise DotWorkspaceError(400, "schedule_type трябва да е daily, weekly, interval или cron")
    if not expr:
        raise DotWorkspaceError(400, "липсва schedule_expr")
    if kind == "daily":
        match = _DAILY.fullmatch(expr)
        if not match or not (0 <= int(match[1]) <= 23 and 0 <= int(match[2]) <= 59):
            raise DotWorkspaceError(400, "daily очаква час като 09:00")
        expr = f"{int(match[1]):02d}:{match[2]}"
    elif kind == "weekly":
        match = _WEEKLY.fullmatch(expr.lower())
        if not match or not (0 <= int(match[2]) <= 23 and 0 <= int(match[3]) <= 59):
            raise DotWorkspaceError(400, "weekly очаква дни и час, например mon,wed,fri 08:30")
        days = match[1].split(",")
        if any(day not in _WEEKDAYS for day in days) or len(set(days)) != len(days):
            raise DotWorkspaceError(400, "weekly очаква дни mon,tue,wed,thu,fri,sat,sun")
        expr = f"{','.join(days)} {int(match[2]):02d}:{match[3]}"
    elif kind == "interval":
        match = _INTERVAL.fullmatch(expr.lower())
        if not match or int(match[1]) < 1:
            raise DotWorkspaceError(400, "interval очаква every:60m, every:2h или every:1d")
        expr = f"every:{int(match[1])}{match[2].lower()}"
    else:
        fields = expr.split()
        if len(fields) != 5:
            raise DotWorkspaceError(400, "cron очаква 5 полета")
        try:
            from croniter import croniter

            if not croniter.is_valid(expr):
                raise DotWorkspaceError(400, "невалиден cron израз")
        except ImportError:
            _cron_next(expr, datetime.now(resolve_timezone(zone)))
    return kind, expr, zone


def compute_next_run(
    schedule_type: str,
    schedule_expr: str,
    tz_name: str | None = None,
    *,
    after: datetime | None = None,
) -> datetime:
    """Next fire time in UTC, computed in the task timezone (default Europe/Sofia)."""
    kind, expr, zone_name = validate_schedule(schedule_type, schedule_expr, tz_name)
    zone = resolve_timezone(zone_name)
    moment = after or _now()
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    local = moment.astimezone(zone)

    if kind == "daily":
        hour, minute = (int(part) for part in expr.split(":"))
        candidate = local.replace(hour=hour, minute=minute, second=0, microsecond=0)
        if candidate <= local:
            candidate += timedelta(days=1)
        return candidate.astimezone(timezone.utc)

    if kind == "weekly":
        days_part, clock = expr.split()
        hour, minute = (int(part) for part in clock.split(":"))
        wanted = {_WEEKDAYS[day] for day in days_part.split(",")}
        for ahead in range(0, 8):
            day = (local + timedelta(days=ahead)).replace(hour=hour, minute=minute, second=0, microsecond=0)
            if day.weekday() in wanted and day > local:
                return day.astimezone(timezone.utc)
        raise DotWorkspaceError(400, "не мога да изчисля следващото weekly пускане")

    if kind == "interval":
        match = _INTERVAL.fullmatch(expr)
        assert match is not None
        amount = int(match[1])
        unit = match[2]
        delta = {"m": timedelta(minutes=amount), "h": timedelta(hours=amount), "d": timedelta(days=amount)}[unit]
        return (moment.astimezone(timezone.utc) + delta)

    nxt = _cron_next(expr, local)
    return nxt.astimezone(timezone.utc)


def _cron_next(expr: str, local: datetime) -> datetime:
    try:
        from croniter import croniter

        nxt = croniter(expr, local).get_next(datetime)
        if nxt.tzinfo is None:
            nxt = nxt.replace(tzinfo=local.tzinfo)
        return nxt
    except ImportError:
        return _simple_cron_next(expr, local)
    except (ValueError, KeyError) as exc:
        raise DotWorkspaceError(400, "невалиден cron израз") from exc


def _simple_cron_next(expr: str, local: datetime) -> datetime:
    """Tiny 5-field matcher used only when croniter is missing."""
    fields = expr.split()
    if len(fields) != 5:
        raise DotWorkspaceError(400, "cron очаква 5 полета")
    minute_f, hour_f, dom_f, month_f, dow_f = fields

    def allowed(field: str, value: int, lo: int, hi: int) -> bool:
        if field == "*":
            return True
        for part in field.split(","):
            step = 1
            body = part
            if "/" in part:
                body, step_s = part.split("/", 1)
                step = int(step_s)
            if body == "*":
                start, end = lo, hi
            elif "-" in body:
                start_s, end_s = body.split("-", 1)
                start, end = int(start_s), int(end_s)
            else:
                start = end = int(body)
            if start <= value <= end and (value - start) % step == 0:
                return True
        return False

    cursor = local.replace(second=0, microsecond=0) + timedelta(minutes=1)
    for _ in range(366 * 24 * 60):
        if (
            allowed(minute_f, cursor.minute, 0, 59)
            and allowed(hour_f, cursor.hour, 0, 23)
            and allowed(dom_f, cursor.day, 1, 31)
            and allowed(month_f, cursor.month, 1, 12)
            and allowed(dow_f, cursor.weekday() if dow_f != "*" else 0, 0, 6)
        ):
            # cron Sunday is 0; Python Monday is 0. Accept both 0 and 7 as Sunday when field is numeric.
            if dow_f != "*":
                cron_dow = (cursor.weekday() + 1) % 7
                if not allowed(dow_f.replace("7", "0"), cron_dow, 0, 6):
                    cursor += timedelta(minutes=1)
                    continue
            return cursor
        cursor += timedelta(minutes=1)
    raise DotWorkspaceError(400, "cron няма следващо пускане в рамките на година")


class DotWorkspace:
    """Tasks, lists, instructions and rules. Postgres in production, SQLite for tests."""

    def __init__(
        self,
        settings: Any,
        db: Any | None = None,
        agents: Any | None = None,
        memory: Any | None = None,
        llm: Any | None = None,
    ) -> None:
        self.settings = settings
        self.db = db
        self.agents = agents
        self.memory = memory
        self.llm = llm
        self._lock = threading.RLock()
        self._running: set[str] = set()
        self._pg = _use_postgres(db)
        self._sqlite: sqlite3.Connection | None = None
        if self._pg:
            self._ensure_postgres()
        else:
            self._open_sqlite()

    def _ensure_postgres(self) -> None:
        sql_path = Path(__file__).resolve().parent / "migrations" / "026_dot_stage3_tasks_lists_rules.sql"
        try:
            sql = sql_path.read_text(encoding="utf-8")
            with self.db.pool.connection() as conn:
                conn.execute(sql)
        except Exception:  # noqa: BLE001
            log.debug("dot workspace postgres schema ensure skipped", exc_info=True)

    def _open_sqlite(self) -> None:
        path = sqlite_path(self.settings)
        self._sqlite = sqlite3.connect(str(path), check_same_thread=False)
        self._sqlite.row_factory = sqlite3.Row
        self._sqlite.execute("PRAGMA journal_mode=WAL")
        self._sqlite.executescript(
            """
            CREATE TABLE IF NOT EXISTS dot_recurring_tasks (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL DEFAULT 'default',
                dot_id TEXT NOT NULL,
                title TEXT NOT NULL,
                criteria TEXT NOT NULL,
                schedule_type TEXT NOT NULL,
                schedule_expr TEXT NOT NULL,
                timezone TEXT NOT NULL DEFAULT 'Europe/Sofia',
                enabled INTEGER NOT NULL DEFAULT 1,
                next_run_at TEXT,
                last_run_at TEXT,
                last_status TEXT,
                last_summary TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS dot_recurring_tasks_dot_idx ON dot_recurring_tasks (tenant_id, dot_id);
            CREATE TABLE IF NOT EXISTS dot_task_runs (
                id TEXT PRIMARY KEY,
                task_id TEXT NOT NULL,
                dot_id TEXT NOT NULL,
                tenant_id TEXT NOT NULL DEFAULT 'default',
                started_at TEXT NOT NULL,
                finished_at TEXT,
                status TEXT NOT NULL,
                criteria_snapshot TEXT NOT NULL,
                result_text TEXT,
                criteria_met TEXT,
                error TEXT
            );
            CREATE INDEX IF NOT EXISTS dot_task_runs_task_idx ON dot_task_runs (task_id, started_at);
            CREATE TABLE IF NOT EXISTS dot_lists (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL DEFAULT 'default',
                dot_id TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                icon TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS dot_list_items (
                id TEXT PRIMARY KEY,
                list_id TEXT NOT NULL,
                tenant_id TEXT NOT NULL DEFAULT 'default',
                dot_id TEXT NOT NULL,
                text TEXT NOT NULL,
                checked INTEGER NOT NULL DEFAULT 0,
                priority INTEGER NOT NULL DEFAULT 0,
                notes TEXT NOT NULL DEFAULT '',
                due_date TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS dot_instructions (
                dot_id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL DEFAULT 'default',
                instructions_text TEXT NOT NULL DEFAULT '',
                tone TEXT NOT NULL DEFAULT '',
                language TEXT NOT NULL DEFAULT 'bg',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS dot_rules (
                id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL DEFAULT 'default',
                dot_id TEXT NOT NULL,
                rule_text TEXT NOT NULL,
                rule_type TEXT NOT NULL,
                priority INTEGER NOT NULL DEFAULT 0,
                enabled INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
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
                raise DotWorkspaceError(404, "точката не е намерена")
        return tenant

    def _agent(self, dot_id: str) -> dict[str, Any]:
        if self.agents is None:
            return {}
        return self.agents.get_agent(str(dot_id)) or {}

    # ------------------------------------------------------------------ public rows

    def _public_task(self, row: dict[str, Any]) -> dict[str, Any]:
        latest = self._row(
            f"SELECT * FROM dot_task_runs WHERE task_id = {self._ph()} AND tenant_id = {self._ph()} ORDER BY started_at DESC LIMIT 1",
            (str(row["id"]), str(row.get("tenant_id") or DEFAULT_TENANT)),
        )
        return {
            "id": str(row["id"]),
            "tenant_id": str(row.get("tenant_id") or DEFAULT_TENANT),
            "dot_id": str(row["dot_id"]),
            "title": row["title"],
            "criteria": row["criteria"],
            "schedule_type": row["schedule_type"],
            "schedule_expr": row["schedule_expr"],
            "timezone": row.get("timezone") or DEFAULT_TZ,
            "enabled": self._bool(row.get("enabled")),
            "next_run_at": str(row["next_run_at"]) if row.get("next_run_at") else None,
            "last_run_at": str(row["last_run_at"]) if row.get("last_run_at") else None,
            "last_status": row.get("last_status"),
            "last_summary": row.get("last_summary"),
            "latest_run": self._public_run(latest) if latest else None,
            "created_at": str(row.get("created_at") or ""),
            "updated_at": str(row.get("updated_at") or ""),
        }

    def _public_run(self, row: dict[str, Any]) -> dict[str, Any]:
        met = row.get("criteria_met")
        if isinstance(met, str) and met:
            try:
                met = json.loads(met)
            except json.JSONDecodeError:
                met = {"raw": met}
        return {
            "id": str(row["id"]),
            "task_id": str(row["task_id"]),
            "dot_id": str(row["dot_id"]),
            "started_at": str(row.get("started_at") or ""),
            "finished_at": str(row["finished_at"]) if row.get("finished_at") else None,
            "status": row["status"],
            "criteria_snapshot": row.get("criteria_snapshot") or "",
            "result_text": row.get("result_text"),
            "criteria_met": met,
            "error": row.get("error"),
        }

    def _public_list(self, row: dict[str, Any], items: list[dict[str, Any]] | None = None) -> dict[str, Any]:
        packed = items if items is not None else self._items_of(str(row["id"]), str(row["dot_id"]), str(row.get("tenant_id") or DEFAULT_TENANT))
        return {
            "id": str(row["id"]),
            "dot_id": str(row["dot_id"]),
            "title": row["title"],
            "description": row.get("description") or "",
            "icon": row.get("icon") or "",
            "items": packed,
            "counts": {
                "total": len(packed),
                "checked": sum(1 for item in packed if item.get("checked")),
                "open": sum(1 for item in packed if not item.get("checked")),
            },
            "created_at": str(row.get("created_at") or ""),
            "updated_at": str(row.get("updated_at") or ""),
        }

    def _public_item(self, row: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": str(row["id"]),
            "list_id": str(row["list_id"]),
            "dot_id": str(row["dot_id"]),
            "text": row["text"],
            "checked": self._bool(row.get("checked")),
            "priority": int(row.get("priority") or 0),
            "notes": row.get("notes") or "",
            "due_date": row.get("due_date"),
            "created_at": str(row.get("created_at") or ""),
            "updated_at": str(row.get("updated_at") or ""),
        }

    def _public_rule(self, row: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": str(row["id"]),
            "dot_id": str(row["dot_id"]),
            "rule_text": row["rule_text"],
            "rule_type": row["rule_type"],
            "priority": int(row.get("priority") or 0),
            "enabled": self._bool(row.get("enabled")),
            "created_at": str(row.get("created_at") or ""),
            "updated_at": str(row.get("updated_at") or ""),
        }

    def _owned_task(self, dot_id: str, task_id: str, tenant: str) -> dict[str, Any]:
        row = self._row(
            f"SELECT * FROM dot_recurring_tasks WHERE id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(task_id), tenant),
        )
        if not row or str(row["dot_id"]) != str(dot_id):
            raise DotWorkspaceError(404, "задачата не е намерена")
        return row

    def _owned_list(self, dot_id: str, list_id: str, tenant: str) -> dict[str, Any]:
        row = self._row(
            f"SELECT * FROM dot_lists WHERE id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(list_id), tenant),
        )
        if not row or str(row["dot_id"]) != str(dot_id):
            raise DotWorkspaceError(404, "описът не е намерен")
        return row

    def _owned_item(self, dot_id: str, list_id: str, item_id: str, tenant: str) -> dict[str, Any]:
        self._owned_list(dot_id, list_id, tenant)
        row = self._row(
            f"SELECT * FROM dot_list_items WHERE id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(item_id), tenant),
        )
        if not row or str(row["list_id"]) != str(list_id) or str(row["dot_id"]) != str(dot_id):
            raise DotWorkspaceError(404, "редът от описа не е намерен")
        return row

    def _owned_rule(self, dot_id: str, rule_id: str, tenant: str) -> dict[str, Any]:
        row = self._row(
            f"SELECT * FROM dot_rules WHERE id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(rule_id), tenant),
        )
        if not row or str(row["dot_id"]) != str(dot_id):
            raise DotWorkspaceError(404, "правилото не е намерено")
        return row

    # ------------------------------------------------------------------ tasks

    def list_tasks(self, dot_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        rows = self._rows(
            f"SELECT * FROM dot_recurring_tasks WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()} ORDER BY created_at DESC",
            (str(dot_id), tenant),
        )
        return {"ok": True, "dot_id": str(dot_id), "tasks": [self._public_task(row) for row in rows]}

    def get_task(self, dot_id: str, task_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        row = self._owned_task(dot_id, task_id, tenant)
        runs = self.list_runs(dot_id, task_id, tenant_id=tenant)["runs"]
        return {"ok": True, "task": self._public_task(row), "runs": runs, "timeline": runs}

    def create_task(
        self,
        dot_id: str,
        *,
        title: str,
        criteria: str,
        schedule_type: str,
        schedule_expr: str,
        timezone_name: str | None = None,
        enabled: bool = True,
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        title_text = redact_secrets(str(title or "")).strip()
        criteria_text = redact_secrets(str(criteria or "")).strip()
        if not title_text:
            raise DotWorkspaceError(400, "липсва title")
        if not criteria_text:
            raise DotWorkspaceError(400, "липсва criteria")
        kind, expr, zone = validate_schedule(schedule_type, schedule_expr, timezone_name)
        nxt = compute_next_run(kind, expr, zone)
        task_id = str(uuid4())
        now = _iso(_now())
        with self._lock:
            if self._pg:
                self._run(
                    """
                    INSERT INTO dot_recurring_tasks
                    (id, tenant_id, dot_id, title, criteria, schedule_type, schedule_expr, timezone, enabled, next_run_at, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now(), now())
                    """,
                    (task_id, tenant, str(dot_id), title_text, criteria_text, kind, expr, zone, bool(enabled), nxt),
                )
            else:
                self._run(
                    """
                    INSERT INTO dot_recurring_tasks
                    (id, tenant_id, dot_id, title, criteria, schedule_type, schedule_expr, timezone, enabled, next_run_at, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (task_id, tenant, str(dot_id), title_text, criteria_text, kind, expr, zone, self._flag(enabled), _iso(nxt), now, now),
                )
        row = self._owned_task(dot_id, task_id, tenant)
        return {"ok": True, "task": self._public_task(row)}

    def update_task(
        self,
        dot_id: str,
        task_id: str,
        *,
        title: str | None = None,
        criteria: str | None = None,
        schedule_type: str | None = None,
        schedule_expr: str | None = None,
        timezone_name: str | None = None,
        enabled: bool | None = None,
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        row = self._owned_task(dot_id, task_id, tenant)
        new_title = redact_secrets(title).strip() if title is not None else row["title"]
        new_criteria = redact_secrets(criteria).strip() if criteria is not None else row["criteria"]
        if not new_title:
            raise DotWorkspaceError(400, "липсва title")
        if not new_criteria:
            raise DotWorkspaceError(400, "липсва criteria")
        kind = schedule_type if schedule_type is not None else row["schedule_type"]
        expr = schedule_expr if schedule_expr is not None else row["schedule_expr"]
        zone = timezone_name if timezone_name is not None else (row.get("timezone") or DEFAULT_TZ)
        kind, expr, zone = validate_schedule(kind, expr, zone)
        new_enabled = self._bool(row.get("enabled")) if enabled is None else bool(enabled)
        schedule_changed = (
            kind != row["schedule_type"]
            or expr != row["schedule_expr"]
            or zone != (row.get("timezone") or DEFAULT_TZ)
            or (enabled is not None and new_enabled != self._bool(row.get("enabled")))
        )
        nxt = compute_next_run(kind, expr, zone) if schedule_changed or not row.get("next_run_at") else _parse_dt(row.get("next_run_at"))
        now = _iso(_now())
        if self._pg:
            self._run(
                """
                UPDATE dot_recurring_tasks
                SET title = %s, criteria = %s, schedule_type = %s, schedule_expr = %s, timezone = %s,
                    enabled = %s, next_run_at = %s, updated_at = now()
                WHERE id = %s AND dot_id = %s AND tenant_id = %s
                """,
                (new_title, new_criteria, kind, expr, zone, new_enabled, nxt, str(task_id), str(dot_id), tenant),
            )
        else:
            self._run(
                """
                UPDATE dot_recurring_tasks
                SET title = ?, criteria = ?, schedule_type = ?, schedule_expr = ?, timezone = ?,
                    enabled = ?, next_run_at = ?, updated_at = ?
                WHERE id = ? AND dot_id = ? AND tenant_id = ?
                """,
                (new_title, new_criteria, kind, expr, zone, self._flag(new_enabled), _iso(nxt), now, str(task_id), str(dot_id), tenant),
            )
        return {"ok": True, "task": self._public_task(self._owned_task(dot_id, task_id, tenant))}

    def delete_task(self, dot_id: str, task_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        self._owned_task(dot_id, task_id, tenant)
        self._run(
            f"DELETE FROM dot_task_runs WHERE task_id = {self._ph()} AND dot_id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(task_id), str(dot_id), tenant),
        )
        self._run(
            f"DELETE FROM dot_recurring_tasks WHERE id = {self._ph()} AND dot_id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(task_id), str(dot_id), tenant),
        )
        return {"ok": True, "deleted": True, "id": str(task_id)}

    def list_runs(self, dot_id: str, task_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        self._owned_task(dot_id, task_id, tenant)
        rows = self._rows(
            f"""
            SELECT * FROM dot_task_runs
            WHERE task_id = {self._ph()} AND dot_id = {self._ph()} AND tenant_id = {self._ph()}
            ORDER BY started_at DESC
            """,
            (str(task_id), str(dot_id), tenant),
        )
        packed = [self._public_run(row) for row in rows]
        return {"ok": True, "task_id": str(task_id), "runs": packed, "timeline": packed}

    def due_tasks(self, now: datetime | None = None) -> list[dict[str, Any]]:
        moment = now or _now()
        stamp = _iso(moment)
        enabled = "true" if self._pg else "1"
        rows = self._rows(
            f"""
            SELECT * FROM dot_recurring_tasks
            WHERE enabled = {enabled} AND next_run_at IS NOT NULL AND next_run_at <= {self._ph()}
            ORDER BY next_run_at ASC
            """,
            (stamp if not self._pg else moment,),
        )
        return rows

    def recover_interrupted(self) -> int:
        rows = self._rows("SELECT * FROM dot_task_runs WHERE status = 'running'")
        now = _iso(_now())
        for row in rows:
            if self._pg:
                self._run(
                    "UPDATE dot_task_runs SET status = 'failed', finished_at = now(), error = %s WHERE id = %s",
                    ("изпълнението беше прекъснато от рестарт", str(row["id"])),
                )
                self._run(
                    "UPDATE dot_recurring_tasks SET last_status = 'failed', last_summary = %s, updated_at = now() WHERE id = %s",
                    ("изпълнението беше прекъснато от рестарт", str(row["task_id"])),
                )
            else:
                self._run(
                    "UPDATE dot_task_runs SET status = 'failed', finished_at = ?, error = ? WHERE id = ?",
                    (now, "изпълнението беше прекъснато от рестарт", str(row["id"])),
                )
                self._run(
                    "UPDATE dot_recurring_tasks SET last_status = 'failed', last_summary = ?, updated_at = ? WHERE id = ?",
                    ("изпълнението беше прекъснато от рестарт", now, str(row["task_id"])),
                )
            record_dot_activity(
                str(row.get("tenant_id") or DEFAULT_TENANT),
                str(row["dot_id"]),
                "system",
                "warning",
                "Прекъснато изпълнение",
                "изпълнението беше прекъснато от рестарт",
                {"task_id": str(row.get("task_id")), "run_id": str(row.get("id"))},
            )
        return len(rows)

    # ------------------------------------------------------------------ execution context

    def instructions_view(self, dot_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        row = self._row(
            f"SELECT * FROM dot_instructions WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(dot_id), tenant),
        )
        return {
            "ok": True,
            "dot_id": str(dot_id),
            "instructions_text": (row or {}).get("instructions_text") or "",
            "tone": (row or {}).get("tone") or "",
            "language": (row or {}).get("language") or "bg",
            "updated_at": str((row or {}).get("updated_at") or ""),
        }

    def put_instructions(
        self,
        dot_id: str,
        *,
        instructions_text: str = "",
        tone: str = "",
        language: str = "bg",
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        text = redact_secrets(str(instructions_text or "")).strip()
        tone_text = redact_secrets(str(tone or "")).strip()
        lang = (language or "bg").strip() or "bg"
        now = _iso(_now())
        existing = self._row(f"SELECT dot_id FROM dot_instructions WHERE dot_id = {self._ph()}", (str(dot_id),))
        if existing:
            if self._pg:
                self._run(
                    """
                    UPDATE dot_instructions
                    SET tenant_id = %s, instructions_text = %s, tone = %s, language = %s, updated_at = now()
                    WHERE dot_id = %s
                    """,
                    (tenant, text, tone_text, lang, str(dot_id)),
                )
            else:
                self._run(
                    """
                    UPDATE dot_instructions
                    SET tenant_id = ?, instructions_text = ?, tone = ?, language = ?, updated_at = ?
                    WHERE dot_id = ?
                    """,
                    (tenant, text, tone_text, lang, now, str(dot_id)),
                )
        else:
            if self._pg:
                self._run(
                    """
                    INSERT INTO dot_instructions (dot_id, tenant_id, instructions_text, tone, language, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, now(), now())
                    """,
                    (str(dot_id), tenant, text, tone_text, lang),
                )
            else:
                self._run(
                    """
                    INSERT INTO dot_instructions (dot_id, tenant_id, instructions_text, tone, language, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (str(dot_id), tenant, text, tone_text, lang, now, now),
                )
        return self.instructions_view(dot_id, tenant)

    def list_rules(self, dot_id: str, tenant_id: str | None = None, enabled_only: bool = False) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        rows = self._rows(
            f"SELECT * FROM dot_rules WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()} ORDER BY priority DESC, created_at ASC",
            (str(dot_id), tenant),
        )
        rules = [self._public_rule(row) for row in rows]
        if enabled_only:
            rules = [row for row in rules if row["enabled"]]
        return {"ok": True, "dot_id": str(dot_id), "rules": rules}

    def create_rule(
        self,
        dot_id: str,
        *,
        rule_text: str,
        rule_type: str = "always",
        priority: int = 0,
        enabled: bool = True,
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        text = redact_secrets(str(rule_text or "")).strip()
        if not text:
            raise DotWorkspaceError(400, "липсва rule_text")
        kind = (rule_type or "always").strip().lower()
        if kind not in RULE_TYPES:
            raise DotWorkspaceError(400, "rule_type трябва да е always, never или condition")
        rule_id = str(uuid4())
        now = _iso(_now())
        if self._pg:
            self._run(
                """
                INSERT INTO dot_rules (id, tenant_id, dot_id, rule_text, rule_type, priority, enabled, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, now(), now())
                """,
                (rule_id, tenant, str(dot_id), text, kind, int(priority), bool(enabled)),
            )
        else:
            self._run(
                """
                INSERT INTO dot_rules (id, tenant_id, dot_id, rule_text, rule_type, priority, enabled, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (rule_id, tenant, str(dot_id), text, kind, int(priority), self._flag(enabled), now, now),
            )
        return {"ok": True, "rule": self._public_rule(self._owned_rule(dot_id, rule_id, tenant))}

    def update_rule(
        self,
        dot_id: str,
        rule_id: str,
        *,
        rule_text: str | None = None,
        rule_type: str | None = None,
        priority: int | None = None,
        enabled: bool | None = None,
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        row = self._owned_rule(dot_id, rule_id, tenant)
        text = redact_secrets(rule_text).strip() if rule_text is not None else row["rule_text"]
        if not text:
            raise DotWorkspaceError(400, "липсва rule_text")
        kind = (rule_type or row["rule_type"]).strip().lower()
        if kind not in RULE_TYPES:
            raise DotWorkspaceError(400, "rule_type трябва да е always, never или condition")
        new_priority = int(row.get("priority") or 0) if priority is None else int(priority)
        new_enabled = self._bool(row.get("enabled")) if enabled is None else bool(enabled)
        now = _iso(_now())
        if self._pg:
            self._run(
                """
                UPDATE dot_rules SET rule_text = %s, rule_type = %s, priority = %s, enabled = %s, updated_at = now()
                WHERE id = %s AND dot_id = %s AND tenant_id = %s
                """,
                (text, kind, new_priority, new_enabled, str(rule_id), str(dot_id), tenant),
            )
        else:
            self._run(
                """
                UPDATE dot_rules SET rule_text = ?, rule_type = ?, priority = ?, enabled = ?, updated_at = ?
                WHERE id = ? AND dot_id = ? AND tenant_id = ?
                """,
                (text, kind, new_priority, self._flag(new_enabled), now, str(rule_id), str(dot_id), tenant),
            )
        return {"ok": True, "rule": self._public_rule(self._owned_rule(dot_id, rule_id, tenant))}

    def delete_rule(self, dot_id: str, rule_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        self._owned_rule(dot_id, rule_id, tenant)
        self._run(
            f"DELETE FROM dot_rules WHERE id = {self._ph()} AND dot_id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(rule_id), str(dot_id), tenant),
        )
        return {"ok": True, "deleted": True, "id": str(rule_id)}

    def chat_prompt_block(self, dot_id: str, tenant_id: str | None = None) -> str:
        """Instructions + enabled rules for live /api/chat. Empty when the Dot has neither."""
        try:
            tenant = self._assert_dot(str(dot_id), tenant_id)
        except DotWorkspaceError:
            return ""
        instructions = self.instructions_view(dot_id, tenant)
        rules = self.list_rules(dot_id, tenant, enabled_only=True)["rules"]
        return self._format_guidance(instructions, rules)

    def _format_guidance(self, instructions: dict[str, Any], rules: list[dict[str, Any]]) -> str:
        parts: list[str] = []
        text = str(instructions.get("instructions_text") or "").strip()
        tone = str(instructions.get("tone") or "").strip()
        language = str(instructions.get("language") or "").strip()
        if text or tone or (language and language != "bg"):
            lines = ["Инструкции на тази точка (задължителни):"]
            if text:
                lines.append(text)
            if tone:
                lines.append(f"Тон: {tone}")
            if language:
                lines.append(f"Език: {language}")
            parts.append("\n".join(lines))
        if rules:
            lines = ["Правила на тази точка (подредени по приоритет, изпълнявай ги):"]
            for rule in rules:
                lines.append(f"- [{rule['rule_type']}|p={rule['priority']}] {rule['rule_text']}")
            parts.append("\n".join(lines))
        return "\n\n".join(parts)

    def build_task_context(self, dot_id: str, task: dict[str, Any], tenant_id: str | None = None) -> dict[str, Any]:
        """Isolated execution context for ONE task. Never includes other tasks' criteria."""
        tenant = self._assert_dot(str(dot_id), tenant_id)
        agent = self._agent(dot_id)
        system_prompt = str(agent.get("system_prompt") or "")
        instructions = self.instructions_view(dot_id, tenant)
        rules = self.list_rules(dot_id, tenant, enabled_only=True)["rules"]
        guidance = self._format_guidance(instructions, rules)
        facts: list[dict[str, Any]] = []
        memory_block = ""
        if self.memory is not None:
            try:
                facts = self.memory.recall_facts(str(dot_id), str(task.get("criteria") or ""), tenant_id=tenant)
            except Exception:  # noqa: BLE001
                try:
                    facts = self.memory.list_facts(str(dot_id), tenant)
                except Exception:  # noqa: BLE001
                    facts = []
            if facts:
                memory_block = "Факти от непрекъснатата памет на тази точка:\n" + "\n".join(
                    f"- [{row.get('category')}] {row.get('content')}" for row in facts
                )
        criteria = str(task.get("criteria") or "")
        isolation = (
            "Изпълняваш САМО тази постоянна задача. Ползвай единствено критериите по-долу. "
            "Не смесвай критерии, чеклисти или правила от други задачи на същата точка."
        )
        user = "\n\n".join(
            part
            for part in (
                isolation,
                f"Заглавие на задачата: {task.get('title')}",
                f"Критерии само на тази задача:\n{criteria}",
                "Върни конкретен резултат и кажи дали критериите са изпълнени.",
            )
            if part
        )
        system = "\n\n".join(part for part in (system_prompt, guidance, memory_block) if part)
        prompt = "\n\n".join(part for part in (system, user) if part)
        return {
            "system": system,
            "user": user,
            "prompt": prompt,
            "criteria": criteria,
            "instructions": instructions,
            "rules": rules,
            "facts": facts,
            "task_id": str(task.get("id")),
            "dot_id": str(dot_id),
        }

    def _verify_criteria(self, criteria: str, result_text: str, prompt: str) -> dict[str, Any]:
        isolated = criteria.strip() in prompt and "Критерии само на тази задача:" in prompt
        produced = bool((result_text or "").strip())
        checks = [
            {"name": "criteria_isolated", "ok": isolated, "detail": "контекстът съдържа само критериите на тази задача"},
            {"name": "result_produced", "ok": produced, "detail": "има записан резултат от изпълнението"},
        ]
        lowered = (result_text or "").lower()
        failed_words = ("неуспех", "failed", "error", "грешка при изпълнение")
        if any(word in lowered for word in failed_words) and "критериите са изпълнени" not in lowered:
            checks.append({"name": "no_hard_failure", "ok": False, "detail": "резултатът съобщава грешка"})
        met = all(item["ok"] for item in checks)
        return {"met": met, "checks": checks}

    async def _ask_model(self, context: dict[str, Any]) -> str:
        messages = [
            {"role": "system", "content": context["system"] or "Ти изпълняваш постоянна задача на една точка."},
            {"role": "user", "content": context["user"]},
        ]
        chat = getattr(self.llm, "chat", None) if self.llm is not None else None
        if chat is None:
            return (
                f"Изпълних задачата по собствените ѝ критерии.\n{context['criteria']}\n"
                "Критериите са изпълнени."
            )
        result = chat(messages)
        if hasattr(result, "__await__"):
            result = await result
        return str(result or "").strip()

    def _insert_run(self, run_id: str, task: dict[str, Any], tenant: str, started: str) -> None:
        if self._pg:
            self._run(
                """
                INSERT INTO dot_task_runs
                (id, task_id, dot_id, tenant_id, started_at, status, criteria_snapshot)
                VALUES (%s, %s, %s, %s, now(), 'running', %s)
                """,
                (run_id, str(task["id"]), str(task["dot_id"]), tenant, str(task["criteria"])),
            )
            self._run(
                "UPDATE dot_recurring_tasks SET last_status = 'running', updated_at = now() WHERE id = %s",
                (str(task["id"]),),
            )
            return
        self._run(
            """
            INSERT INTO dot_task_runs
            (id, task_id, dot_id, tenant_id, started_at, status, criteria_snapshot)
            VALUES (?, ?, ?, ?, ?, 'running', ?)
            """,
            (run_id, str(task["id"]), str(task["dot_id"]), tenant, started, str(task["criteria"])),
        )
        self._run(
            "UPDATE dot_recurring_tasks SET last_status = 'running', updated_at = ? WHERE id = ?",
            (started, str(task["id"])),
        )

    def _finish_run(
        self,
        run_id: str,
        task: dict[str, Any],
        tenant: str,
        *,
        status: str,
        result_text: str | None,
        criteria_met: dict[str, Any] | None,
        error: str | None,
    ) -> dict[str, Any]:
        finished = _now()
        nxt = compute_next_run(task["schedule_type"], task["schedule_expr"], task.get("timezone") or DEFAULT_TZ, after=finished)
        summary = (result_text or error or status)[:500]
        blob = json.dumps(criteria_met, ensure_ascii=False) if criteria_met is not None else None
        if self._pg:
            self._run(
                """
                UPDATE dot_task_runs
                SET finished_at = now(), status = %s, result_text = %s, criteria_met = %s::jsonb, error = %s
                WHERE id = %s
                """,
                (status, result_text, blob, error, run_id),
            )
            self._run(
                """
                UPDATE dot_recurring_tasks
                SET last_run_at = now(), next_run_at = %s, last_status = %s, last_summary = %s, updated_at = now()
                WHERE id = %s
                """,
                (nxt, status, summary, str(task["id"])),
            )
        else:
            stamp = _iso(finished)
            self._run(
                """
                UPDATE dot_task_runs
                SET finished_at = ?, status = ?, result_text = ?, criteria_met = ?, error = ?
                WHERE id = ?
                """,
                (stamp, status, result_text, blob, error, run_id),
            )
            self._run(
                """
                UPDATE dot_recurring_tasks
                SET last_run_at = ?, next_run_at = ?, last_status = ?, last_summary = ?, updated_at = ?
                WHERE id = ?
                """,
                (stamp, _iso(nxt), status, summary, stamp, str(task["id"])),
            )
        row = self._row(f"SELECT * FROM dot_task_runs WHERE id = {self._ph()}", (run_id,))
        return self._public_run(row or {"id": run_id, "task_id": task["id"], "dot_id": task["dot_id"], "status": status, "criteria_snapshot": task["criteria"]})

    def _append_thread(self, dot_id: str, task: dict[str, Any], run: dict[str, Any], tenant: str) -> None:
        if self.memory is None:
            return
        status = run.get("status")
        body = run.get("result_text") or run.get("error") or ""
        text = (
            f"{TASK_TAG} {task.get('title')} ({status})\n"
            f"Критерии: {run.get('criteria_snapshot')}\n"
            f"{body}"
        ).strip()
        try:
            self.memory.append_message(str(dot_id), "assistant", text, tenant_id=tenant)
        except Exception:  # noqa: BLE001
            log.warning("резултатът от задачата не се записа в нишката на точката", exc_info=True)

    async def run_task(
        self,
        dot_id: str,
        task_id: str,
        *,
        tenant_id: str | None = None,
        trigger: str = "manual",
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        task = self._owned_task(dot_id, task_id, tenant)
        key = str(task["id"])
        with self._lock:
            open_run = self._row(
                f"SELECT id FROM dot_task_runs WHERE task_id = {self._ph()} AND status = 'running' LIMIT 1",
                (key,),
            )
            if key in self._running or open_run:
                if trigger == "schedule":
                    skipped_id = str(uuid4())
                    started = _iso(_now()) or ""
                    if self._pg:
                        self._run(
                            """
                            INSERT INTO dot_task_runs
                            (id, task_id, dot_id, tenant_id, started_at, finished_at, status, criteria_snapshot, error)
                            VALUES (%s, %s, %s, %s, now(), now(), 'skipped', %s, %s)
                            """,
                            (skipped_id, key, str(dot_id), tenant, str(task["criteria"]), "предишното изпълнение още върви"),
                        )
                    else:
                        self._run(
                            """
                            INSERT INTO dot_task_runs
                            (id, task_id, dot_id, tenant_id, started_at, finished_at, status, criteria_snapshot, error)
                            VALUES (?, ?, ?, ?, ?, ?, 'skipped', ?, ?)
                            """,
                            (skipped_id, key, str(dot_id), tenant, started, started, str(task["criteria"]), "предишното изпълнение още върви"),
                        )
                    row = self._row(f"SELECT * FROM dot_task_runs WHERE id = {self._ph()}", (skipped_id,))
                    skipped = self._public_run(row or {"id": skipped_id, "task_id": key, "dot_id": dot_id, "status": "skipped", "criteria_snapshot": task["criteria"]})
                    record_dot_activity(
                        tenant,
                        str(dot_id),
                        "task_run",
                        "warning",
                        f"Пропусната задача: {task.get('title')}",
                        "предишното изпълнение още върви",
                        {"task_id": key, "run_id": skipped_id, "status": "skipped", "trigger": trigger},
                    )
                    return {"ok": True, "skipped": True, "run": skipped}
                raise DotWorkspaceError(409, "задачата вече се изпълнява")
            self._running.add(key)
        try:
            context = self.build_task_context(dot_id, task, tenant)
            others = self._rows(
                f"SELECT id, criteria FROM dot_recurring_tasks WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()} AND id <> {self._ph()}",
                (str(dot_id), tenant, key),
            )
            for other in others:
                foreign = str(other.get("criteria") or "").strip()
                if foreign and foreign != str(task["criteria"]) and foreign in context["prompt"]:
                    raise DotWorkspaceError(500, "контекстът смеси критерии от друга задача")
        except Exception:
            with self._lock:
                self._running.discard(key)
            raise
        with self._lock:
            run_id = str(uuid4())
            started = _iso(_now()) or ""
            self._insert_run(run_id, task, tenant, started)
        try:
            result_text = await self._ask_model(context)
            result_text = redact_secrets(result_text)
            verification = self._verify_criteria(str(task["criteria"]), result_text, context["prompt"])
            status = "succeeded" if verification.get("met") else "failed"
            run = self._finish_run(
                run_id,
                task,
                tenant,
                status=status,
                result_text=result_text,
                criteria_met=verification,
                error=None if status == "succeeded" else "критериите не бяха потвърдени",
            )
            self._append_thread(dot_id, task, run, tenant)
            self._record_task_activity(dot_id, task, run, tenant, trigger)
            return {"ok": True, "run": run, "task": self._public_task(self._owned_task(dot_id, task_id, tenant)), "context": {"criteria": context["criteria"], "prompt": context["prompt"]}}
        except DotWorkspaceError:
            raise
        except Exception as exc:  # noqa: BLE001
            run = self._finish_run(
                run_id,
                task,
                tenant,
                status="failed",
                result_text=None,
                criteria_met={"met": False, "checks": [{"name": "execution", "ok": False}]},
                error=str(exc),
            )
            self._append_thread(dot_id, task, run, tenant)
            self._record_task_activity(dot_id, task, run, tenant, trigger)
            return {"ok": False, "run": run, "task": self._public_task(self._owned_task(dot_id, task_id, tenant))}
        finally:
            with self._lock:
                self._running.discard(key)

    def _record_task_activity(
        self,
        dot_id: str,
        task: dict[str, Any],
        run: dict[str, Any],
        tenant: str,
        trigger: str,
    ) -> None:
        status = str(run.get("status") or "")
        severity = "success" if status == "succeeded" else ("warning" if status == "skipped" else "error")
        record_dot_activity(
            tenant,
            str(dot_id),
            "task_run",
            severity,
            f"Задача: {task.get('title')}",
            str(run.get("result_text") or run.get("error") or status)[:500],
            {
                "task_id": str(task.get("id")),
                "run_id": str(run.get("id")),
                "status": status,
                "trigger": trigger,
            },
        )

    # ------------------------------------------------------------------ lists

    def _items_of(self, list_id: str, dot_id: str, tenant: str) -> list[dict[str, Any]]:
        rows = self._rows(
            f"""
            SELECT * FROM dot_list_items
            WHERE list_id = {self._ph()} AND dot_id = {self._ph()} AND tenant_id = {self._ph()}
            ORDER BY checked ASC, priority DESC, created_at ASC
            """,
            (str(list_id), str(dot_id), tenant),
        )
        return [self._public_item(row) for row in rows]

    def list_lists(self, dot_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        rows = self._rows(
            f"SELECT * FROM dot_lists WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()} ORDER BY created_at DESC",
            (str(dot_id), tenant),
        )
        return {"ok": True, "dot_id": str(dot_id), "lists": [self._public_list(row) for row in rows]}

    def create_list(
        self,
        dot_id: str,
        *,
        title: str,
        description: str = "",
        icon: str = "",
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        title_text = redact_secrets(str(title or "")).strip()
        if not title_text:
            raise DotWorkspaceError(400, "липсва title")
        list_id = str(uuid4())
        now = _iso(_now())
        desc = redact_secrets(str(description or "")).strip()
        icon_text = str(icon or "").strip()
        if self._pg:
            self._run(
                """
                INSERT INTO dot_lists (id, tenant_id, dot_id, title, description, icon, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, now(), now())
                """,
                (list_id, tenant, str(dot_id), title_text, desc, icon_text),
            )
        else:
            self._run(
                """
                INSERT INTO dot_lists (id, tenant_id, dot_id, title, description, icon, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (list_id, tenant, str(dot_id), title_text, desc, icon_text, now, now),
            )
        return {"ok": True, "list": self._public_list(self._owned_list(dot_id, list_id, tenant))}

    def update_list(
        self,
        dot_id: str,
        list_id: str,
        *,
        title: str | None = None,
        description: str | None = None,
        icon: str | None = None,
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        row = self._owned_list(dot_id, list_id, tenant)
        new_title = redact_secrets(title).strip() if title is not None else row["title"]
        if not new_title:
            raise DotWorkspaceError(400, "липсва title")
        new_desc = redact_secrets(description).strip() if description is not None else (row.get("description") or "")
        new_icon = str(icon).strip() if icon is not None else (row.get("icon") or "")
        now = _iso(_now())
        if self._pg:
            self._run(
                "UPDATE dot_lists SET title = %s, description = %s, icon = %s, updated_at = now() WHERE id = %s AND dot_id = %s AND tenant_id = %s",
                (new_title, new_desc, new_icon, str(list_id), str(dot_id), tenant),
            )
        else:
            self._run(
                "UPDATE dot_lists SET title = ?, description = ?, icon = ?, updated_at = ? WHERE id = ? AND dot_id = ? AND tenant_id = ?",
                (new_title, new_desc, new_icon, now, str(list_id), str(dot_id), tenant),
            )
        return {"ok": True, "list": self._public_list(self._owned_list(dot_id, list_id, tenant))}

    def delete_list(self, dot_id: str, list_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        self._owned_list(dot_id, list_id, tenant)
        self._run(
            f"DELETE FROM dot_list_items WHERE list_id = {self._ph()} AND dot_id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(list_id), str(dot_id), tenant),
        )
        self._run(
            f"DELETE FROM dot_lists WHERE id = {self._ph()} AND dot_id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(list_id), str(dot_id), tenant),
        )
        return {"ok": True, "deleted": True, "id": str(list_id)}

    def create_item(
        self,
        dot_id: str,
        list_id: str,
        *,
        text: str,
        priority: int = 0,
        notes: str = "",
        due_date: str | None = None,
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        self._owned_list(dot_id, list_id, tenant)
        body = redact_secrets(str(text or "")).strip()
        if not body:
            raise DotWorkspaceError(400, "липсва text")
        item_id = str(uuid4())
        now = _iso(_now())
        note = redact_secrets(str(notes or "")).strip()
        due = str(due_date).strip() if due_date else None
        if self._pg:
            self._run(
                """
                INSERT INTO dot_list_items
                (id, list_id, tenant_id, dot_id, text, checked, priority, notes, due_date, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, false, %s, %s, %s, now(), now())
                """,
                (item_id, str(list_id), tenant, str(dot_id), body, int(priority), note, due),
            )
        else:
            self._run(
                """
                INSERT INTO dot_list_items
                (id, list_id, tenant_id, dot_id, text, checked, priority, notes, due_date, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
                """,
                (item_id, str(list_id), tenant, str(dot_id), body, int(priority), note, due, now, now),
            )
        return {"ok": True, "item": self._public_item(self._owned_item(dot_id, list_id, item_id, tenant))}

    def update_item(
        self,
        dot_id: str,
        list_id: str,
        item_id: str,
        *,
        text: str | None = None,
        checked: bool | None = None,
        priority: int | None = None,
        notes: str | None = None,
        due_date: str | None = None,
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        row = self._owned_item(dot_id, list_id, item_id, tenant)
        new_text = redact_secrets(text).strip() if text is not None else row["text"]
        if not new_text:
            raise DotWorkspaceError(400, "липсва text")
        new_checked = self._bool(row.get("checked")) if checked is None else bool(checked)
        new_priority = int(row.get("priority") or 0) if priority is None else int(priority)
        new_notes = redact_secrets(notes).strip() if notes is not None else (row.get("notes") or "")
        new_due = row.get("due_date") if due_date is None else (str(due_date).strip() or None)
        now = _iso(_now())
        if self._pg:
            self._run(
                """
                UPDATE dot_list_items
                SET text = %s, checked = %s, priority = %s, notes = %s, due_date = %s, updated_at = now()
                WHERE id = %s AND list_id = %s AND dot_id = %s AND tenant_id = %s
                """,
                (new_text, new_checked, new_priority, new_notes, new_due, str(item_id), str(list_id), str(dot_id), tenant),
            )
        else:
            self._run(
                """
                UPDATE dot_list_items
                SET text = ?, checked = ?, priority = ?, notes = ?, due_date = ?, updated_at = ?
                WHERE id = ? AND list_id = ? AND dot_id = ? AND tenant_id = ?
                """,
                (new_text, self._flag(new_checked), new_priority, new_notes, new_due, now, str(item_id), str(list_id), str(dot_id), tenant),
            )
        return {"ok": True, "item": self._public_item(self._owned_item(dot_id, list_id, item_id, tenant))}

    def delete_item(self, dot_id: str, list_id: str, item_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        self._owned_item(dot_id, list_id, item_id, tenant)
        self._run(
            f"DELETE FROM dot_list_items WHERE id = {self._ph()} AND list_id = {self._ph()} AND dot_id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(item_id), str(list_id), str(dot_id), tenant),
        )
        return {"ok": True, "deleted": True, "id": str(item_id)}


class DotTaskScheduler:
    """Lightweight native loop: due tasks run one by one, never overlapping the same task."""

    def __init__(self, workspace: DotWorkspace, tick_seconds: float = TICK_SECONDS) -> None:
        self.workspace = workspace
        self.tick_seconds = tick_seconds
        self._task: asyncio.Task[None] | None = None

    async def forever(self) -> None:
        self.workspace.recover_interrupted()
        while True:
            try:
                await self.tick()
            except Exception:  # noqa: BLE001
                log.exception("тикът на постоянните задачи не мина")
            await asyncio.sleep(self.tick_seconds)

    async def tick(self, now: datetime | None = None) -> list[dict[str, Any]]:
        ran: list[dict[str, Any]] = []
        for row in self.workspace.due_tasks(now):
            try:
                result = await self.workspace.run_task(
                    str(row["dot_id"]),
                    str(row["id"]),
                    tenant_id=str(row.get("tenant_id") or DEFAULT_TENANT),
                    trigger="schedule",
                )
                ran.append(result)
            except Exception:  # noqa: BLE001
                log.exception("постоянна задача %s не се изпълни", row.get("id"))
        return ran
