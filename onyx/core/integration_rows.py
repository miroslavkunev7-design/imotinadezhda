"""Rows of the integration tables. Every read and write names the agent, so one agent never meets another's rows."""

from __future__ import annotations

import copy
import json
import threading
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from psycopg import sql

from core.db import Database

# Колоните JSONB и редът, по който две записвания са едно и също нещо.
JSON_COLUMNS = {
    "agent_plugins": {"manifest_json", "tools_json"},
    "agent_sync_runs": {"summary_json"},
    "agent_sync_records": {"meta", "share_with", "previous"},
    "agent_sync_conflicts": {"local_json", "remote_json"},
}
KEYS = {
    "agent_plugins": ("agent_id", "plugin_id"),
    "agent_connectors": ("agent_id", "provider"),
    "agent_sync_state": ("agent_id", "provider", "resource"),
    "agent_sync_links": ("agent_id", "provider", "record_id"),
}
TABLES = (
    "agent_plugins", "agent_plugin_calls", "agent_connectors", "agent_oauth_states", "agent_sync_state", "agent_sync_runs",
    "agent_sync_records", "agent_sync_links", "agent_sync_conflicts", "safety_events",
)
_UPDATED = {"agent_plugins", "agent_connectors", "agent_sync_state"}
_NO_ID = {"agent_oauth_states"}


class IntegrationRows:
    """Postgres is the store. Tests without it keep the same rows in memory, with the same filters."""

    def __init__(self, db: Any | None = None, main_agent: Callable[[], str | None] | None = None) -> None:
        self.db = db
        self.main_agent = main_agent or (lambda: None)
        self._rows: dict[str, list[dict[str, Any]]] = {table: [] for table in TABLES}
        self._lock = threading.RLock()

    def owner(self, agent_id: str | None) -> str | None:
        """Without an agent the rows are those of the main one."""
        return str(agent_id) if agent_id else self.main_agent()

    def _use_db(self) -> bool:
        return isinstance(self.db, Database)

    def find(
        self, table: str, agent_id: str | None, order: str = "created_at", newest: bool = True, limit: int | None = None, **where: Any
    ) -> list[dict[str, Any]]:
        where = {"agent_id": self.owner(agent_id), **where}
        if self._use_db():
            query = sql.SQL("SELECT * FROM {} WHERE {} ORDER BY {} {} LIMIT %s").format(
                sql.Identifier(table), _filter(where), sql.Identifier(order), sql.SQL("DESC" if newest else "ASC")
            )
            with self.db.pool.connection() as conn:
                return [_plain(dict(row)) for row in conn.execute(query, (*_given(table, where), limit)).fetchall()]
        with self._lock:
            rows = [copy.deepcopy(row) for row in self._rows[table] if _matches(row, where)]
        rows.sort(key=lambda row: (row.get(order) is not None, row.get(order)), reverse=newest)
        return rows[:limit]

    def one(self, table: str, agent_id: str | None, **where: Any) -> dict[str, Any] | None:
        order = "id" if table not in _NO_ID else "state"
        return next(iter(self.find(table, agent_id, order=order, limit=1, **where)), None)

    def put(self, table: str, agent_id: str | None, **values: Any) -> dict[str, Any]:
        """Insert, or change the row with the same key."""
        values = {"agent_id": self.owner(agent_id), **values}
        keys = KEYS[table]
        if self._use_db():
            changes = [name for name in values if name not in keys]
            assignments = [sql.SQL("{0} = EXCLUDED.{0}").format(sql.Identifier(name)) for name in changes]
            if table in _UPDATED:
                assignments.append(sql.SQL("updated_at = now()"))
            query = sql.SQL("INSERT INTO {} ({}) VALUES ({}) ON CONFLICT ({}) DO UPDATE SET {} RETURNING *").format(
                sql.Identifier(table),
                sql.SQL(", ").join(map(sql.Identifier, values)),
                sql.SQL(", ").join(sql.Placeholder() for _ in values),
                sql.SQL(", ").join(map(sql.Identifier, keys)),
                sql.SQL(", ").join(assignments),
            )
            with self.db.pool.connection() as conn:
                return _plain(dict(conn.execute(query, _values(table, values)).fetchone()))
        with self._lock:
            rest = {name: value for name, value in values.items() if name != "agent_id"}
            found = self.change(table, agent_id, {name: values[name] for name in keys if name != "agent_id"}, **rest)
            return found[0] if found else self.add(table, agent_id, **rest)

    def add(self, table: str, agent_id: str | None, **values: Any) -> dict[str, Any]:
        values = {"agent_id": self.owner(agent_id), **values}
        if self._use_db():
            query = sql.SQL("INSERT INTO {} ({}) VALUES ({}) RETURNING *").format(
                sql.Identifier(table),
                sql.SQL(", ").join(map(sql.Identifier, values)),
                sql.SQL(", ").join(sql.Placeholder() for _ in values),
            )
            with self.db.pool.connection() as conn:
                return _plain(dict(conn.execute(query, _values(table, values)).fetchone()))
        now = datetime.now(timezone.utc)
        row = {**_DEFAULTS.get(table, {}), "created_at": now, "updated_at": now, **values}
        if table not in _NO_ID:
            row.setdefault("id", str(uuid4()))
        with self._lock:
            self._rows[table].append(copy.deepcopy(row))
        return copy.deepcopy(row)

    def change(self, table: str, agent_id: str | None, where: dict[str, Any], **values: Any) -> list[dict[str, Any]]:
        where = {"agent_id": self.owner(agent_id), **where}
        if self._use_db():
            assignments = [sql.SQL("{} = %s").format(sql.Identifier(name)) for name in values]
            if table in _UPDATED:
                assignments.append(sql.SQL("updated_at = now()"))
            query = sql.SQL("UPDATE {} SET {} WHERE {} RETURNING *").format(
                sql.Identifier(table), sql.SQL(", ").join(assignments), _filter(where)
            )
            with self.db.pool.connection() as conn:
                rows = conn.execute(query, (*_values(table, values), *_given(table, where))).fetchall()
            return [_plain(dict(row)) for row in rows]
        with self._lock:
            found = [row for row in self._rows[table] if _matches(row, where)]
            for row in found:
                row.update(copy.deepcopy(values))
                if table in _UPDATED:
                    row["updated_at"] = datetime.now(timezone.utc)
            return copy.deepcopy(found)

    def drop(self, table: str, agent_id: str | None, **where: Any) -> int:
        where = {"agent_id": self.owner(agent_id), **where}
        if self._use_db():
            query = sql.SQL("DELETE FROM {} WHERE {}").format(sql.Identifier(table), _filter(where))
            with self.db.pool.connection() as conn:
                return conn.execute(query, _given(table, where)).rowcount
        with self._lock:
            gone = [row for row in self._rows[table] if _matches(row, where)]
            self._rows[table] = [row for row in self._rows[table] if row not in gone]
            if table == "agent_sync_records":
                # В Postgres това го прави външният ключ.
                ids = {str(row["id"]) for row in gone}
                for child in ("agent_sync_links", "agent_sync_conflicts"):
                    self._rows[child] = [row for row in self._rows[child] if str(row["record_id"]) not in ids]
        return len(gone)

    def take_state(self, state: str) -> dict[str, Any] | None:
        """A sign-in comes back without an agent in its address: only the secret state says whose it is. It works once."""
        if self._use_db():
            with self.db.pool.connection() as conn:
                row = conn.execute(
                    "DELETE FROM agent_oauth_states WHERE state = %s AND created_at > now() - interval '10 minutes' RETURNING *",
                    (state,),
                ).fetchone()
            return _plain(dict(row)) if row else None
        with self._lock:
            row = next((row for row in self._rows["agent_oauth_states"] if row["state"] == state), None)
            if row:
                self._rows["agent_oauth_states"].remove(row)
        fresh = row and (datetime.now(timezone.utc) - row["created_at"]).total_seconds() < 600
        return copy.deepcopy(row) if fresh else None

    def forget_agent(self, agent_id: str) -> None:
        """In Postgres the foreign keys do this."""
        with self._lock:
            for table in TABLES:
                self._rows[table] = [row for row in self._rows[table] if row.get("agent_id") != str(agent_id)]


_DEFAULTS: dict[str, dict[str, Any]] = {
    "agent_plugins": {"enabled": True, "source": "catalog", "tools_json": []},
    "agent_connectors": {"account_label": None, "last_health": None, "last_error": None, "permission_mode": "always_allow"},
    "agent_sync_state": {"cursor": None, "watermark": None, "policy": "newest_wins", "schedule_seconds": None, "last_sync_at": None},
    "agent_sync_records": {"kind": "note", "body": "", "meta": {}, "origin": "local", "share_with": [], "previous": [], "deleted_at": None},
    "agent_sync_conflicts": {"status": "open", "resolved_at": None},
    "safety_events": {"conversation_id": None, "excerpt": ""},
}


def _filter(where: dict[str, Any]) -> sql.Composed:
    return sql.SQL(" AND ").join(
        sql.SQL("{} IS NULL" if value is None else "{} = %s").format(sql.Identifier(name)) for name, value in where.items()
    )


def _given(table: str, where: dict[str, Any]) -> list[Any]:
    return _values(table, {name: value for name, value in where.items() if value is not None})


def _values(table: str, values: dict[str, Any]) -> list[Any]:
    structured = JSON_COLUMNS.get(table, set())
    return [json.dumps(value, ensure_ascii=False, default=str) if name in structured else value for name, value in values.items()]


def _matches(row: dict[str, Any], where: dict[str, Any]) -> bool:
    return all(_text_id(row.get(name)) == _text_id(value) for name, value in where.items())


def _text_id(value: Any) -> Any:
    return str(value) if type(value).__name__ == "UUID" else value


def _plain(row: dict[str, Any]) -> dict[str, Any]:
    return {name: _text_id(value) for name, value in row.items()}
