"""psycopg3 pool, pgvector registration, and SQL migration runner."""

from __future__ import annotations

import json
from collections.abc import Callable
from contextlib import suppress
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import UUID

import psycopg
from pgvector.psycopg import register_vector
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from core.config import Settings
from core.memory.tables import MemoryTables, word_patterns
from core.textmatch import stems
from core.surface_db import SurfaceQueries


def _configure_connection(conn: Any) -> None:
    register_vector(conn)


_LEARNED_WRITABLE = (
    "topic", "summary", "facts_json", "source_url", "source_title", "confidence", "version",
    "history_json", "embedding", "origin", "ttl_days", "learned_at", "verified_at", "updated_at",
)
_LEARNED_COLUMNS = "id, agent_id, topic_key, " + ", ".join(
    name for name in _LEARNED_WRITABLE if name != "embedding"
)


def _memory_scope(agent_id: Any, isolated: bool) -> tuple[str, dict[str, Any]]:
    """SQL condition for the memories (alias m) one agent may read.

    An isolated agent sees its own rows and the neutral expert packs. A shared agent sees the common pool:
    rows without an owner, its own, and those of the other shared agents; never those of an isolated one.
    """
    if agent_id and isolated:
        return (
            "(m.agent_id = %(owner)s OR (m.agent_id IS NULL AND m.category = 'domain_expert'))",
            {"owner": str(agent_id)},
        )
    return (
        "(m.agent_id IS NULL OR EXISTS ("
        "SELECT 1 FROM agents a WHERE a.id = m.agent_id AND a.memory_scope = 'shared'))",
        {},
    )


class Database(MemoryTables, SurfaceQueries):
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.pool = ConnectionPool(
            conninfo=settings.database_url,
            min_size=1,
            max_size=8,
            kwargs={"row_factory": dict_row, "autocommit": True},
            configure=_configure_connection,
            open=False,
        )

    def open(self) -> None:
        # Всяка връзка от пула регистрира типа vector. В чисто нова база го няма, докато не минат миграциите.
        with suppress(psycopg.Error), psycopg.connect(self.settings.database_url, autocommit=True, connect_timeout=5) as conn:
            conn.execute("CREATE EXTENSION IF NOT EXISTS vector")
        self.pool.open()

    def close(self) -> None:
        self.pool.close()

    def ping(self) -> bool:
        with self.pool.connection() as conn:
            conn.execute("SELECT 1")
        return True

    def apply_migrations(self, migrations_dir: Path | None = None) -> list[str]:
        directory = migrations_dir or self.settings.migrations_dir
        applied: list[str] = []
        for path in sorted(directory.glob("*.sql")):
            sql = path.read_text(encoding="utf-8")
            with self.pool.connection() as conn:
                conn.execute(sql)
            applied.append(path.name)
        return applied

    def create_session(
        self,
        title: str | None = None,
        mode: str = "ops",
        agent_id: str | UUID | None = None,
        project_id: str | UUID | None = None,
    ) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO sessions (title, mode, agent_id, project_id)
                VALUES (%s, %s, %s, %s)
                RETURNING id, title, mode, agent_id, project_id, created_at, updated_at
                """,
                (title, mode, agent_id, project_id),
            ).fetchone()
        return dict(row)

    def get_session(self, session_id: UUID) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                "SELECT id, title, mode, agent_id, project_id, created_at, updated_at FROM sessions WHERE id = %s",
                (session_id,),
            ).fetchone()
        return dict(row) if row else None

    def list_sessions(
        self,
        agent_id: str | UUID,
        include_unowned: bool = False,
        limit: int = 50,
        project_id: str | UUID | None = None,
    ) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT s.id, s.title, s.mode, s.agent_id, s.project_id, s.created_at, s.updated_at, count(m.id) AS messages
                FROM sessions s
                JOIN messages m ON m.session_id = s.id
                WHERE (s.agent_id = %(agent)s OR (%(unowned)s AND s.agent_id IS NULL))
                  AND (%(project)s::uuid IS NULL OR s.project_id = %(project)s::uuid)
                GROUP BY s.id
                ORDER BY s.updated_at DESC
                LIMIT %(limit)s
                """,
                {"agent": agent_id, "unowned": include_unowned, "project": project_id, "limit": limit},
            ).fetchall()
        return [dict(row) for row in rows]

    def set_session_title(self, session_id: UUID, title: str) -> None:
        with self.pool.connection() as conn:
            conn.execute("UPDATE sessions SET title = %s WHERE id = %s", (title, session_id))

    def delete_session(self, session_id: UUID) -> bool:
        with self.pool.connection() as conn:
            row = conn.execute("DELETE FROM sessions WHERE id = %s RETURNING id", (session_id,)).fetchone()
        return bool(row)

    def get_session_params(self, session_id: UUID) -> dict[str, Any]:
        """The numbers and units the conversation has settled so far."""
        with self.pool.connection() as conn:
            row = conn.execute("SELECT params FROM sessions WHERE id = %s", (session_id,)).fetchone()
        params = row["params"] if row else None
        return dict(params) if isinstance(params, dict) else {}

    def set_session_params(self, session_id: UUID, params: dict[str, Any]) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                "UPDATE sessions SET params = %s::jsonb WHERE id = %s",
                (json.dumps(params, ensure_ascii=False, default=str), session_id),
            )

    def touch_session(self, session_id: UUID) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                "UPDATE sessions SET updated_at = now() WHERE id = %s",
                (session_id,),
            )

    def add_message(
        self,
        session_id: UUID,
        role: str,
        content: str,
        model_used: str | None = None,
        payload: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """`payload` is the compact result of a command or a tool, see core/memory/payload.py."""
        stored = json.dumps(payload, ensure_ascii=False, default=str) if payload else None
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO messages (session_id, role, content, model_used, payload)
                VALUES (%s, %s, %s, %s, %s::jsonb)
                RETURNING id, session_id, role, content, model_used, payload, created_at
                """,
                (session_id, role, content, model_used, stored),
            ).fetchone()
        self.touch_session(session_id)
        return dict(row)

    def count_messages(self, session_id: UUID) -> int:
        with self.pool.connection() as conn:
            row = conn.execute("SELECT count(*) AS total FROM messages WHERE session_id = %s", (session_id,)).fetchone()
        return int(row["total"])

    def list_messages(self, session_id: UUID, limit: int = 16) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, session_id, role, content, model_used, payload, created_at
                FROM messages
                WHERE session_id = %s
                ORDER BY created_at DESC
                LIMIT %s
                """,
                (session_id, limit),
            ).fetchall()
        return [dict(row) for row in reversed(rows)]

    def add_memory(
        self,
        category: str,
        content: str,
        importance: int,
        embedding: list[float] | None,
        source_session_id: UUID | None = None,
        agent_id: str | UUID | None = None,
    ) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO memories (category, content, importance, embedding, source_session_id, agent_id)
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING id, category, content, importance, source_session_id, agent_id, created_at, updated_at
                """,
                (category, content, importance, embedding, source_session_id, agent_id),
            ).fetchone()
        return dict(row)

    def search_memories(
        self,
        query: str,
        embedding: list[float] | None,
        limit: int = 5,
        agent_id: str | UUID | None = None,
        isolated: bool = False,
    ) -> list[dict[str, Any]]:
        """The closest memories. A row without a vector, and every row when the question has none, is found by its words."""
        visible, owner = _memory_scope(agent_id, isolated)
        words = word_patterns(sorted(stems(query)))
        with self.pool.connection() as conn:
            rows = conn.execute(
                f"""
                SELECT id, category, content, importance, source_session_id, agent_id, created_at, updated_at,
                       COALESCE(near, 0.0) AS cosine,
                       (
                         0.70 * COALESCE(near, 0.7 * words)
                         + 0.20 * (importance::float / 5.0)
                         + 0.10 * CASE WHEN words > 0 THEN 1.0 ELSE 0.0 END
                       ) AS score
                FROM (
                    SELECT m.*,
                           CASE WHEN %(vector)s::vector IS NULL THEN NULL ELSE 1 - (m.embedding <=> %(vector)s::vector) END AS near,
                           (SELECT count(*) FROM unnest(%(words)s::text[]) w WHERE m.content ~* w)::float
                               / GREATEST(cardinality(%(words)s::text[]), 1) AS words
                    FROM memories m
                    WHERE {visible}
                ) found
                WHERE near IS NOT NULL OR words > 0 OR category = lower(%(query)s)
                ORDER BY score DESC, importance DESC, created_at DESC
                LIMIT %(limit)s
                """,
                {"vector": embedding, "words": words, "query": query.strip(), "limit": limit, **owner},
            ).fetchall()
        return [dict(row) for row in rows]

    def list_recent_messages(self, since: Any) -> list[dict[str, Any]]:
        """Messages for the common night summary. Conversations of isolated agents stay private."""
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT m.id, m.session_id, m.role, m.content, m.model_used, m.created_at
                FROM messages m
                JOIN sessions s ON s.id = m.session_id
                LEFT JOIN agents a ON a.id = s.agent_id
                WHERE m.created_at >= %s AND COALESCE(a.memory_scope, 'shared') = 'shared'
                ORDER BY m.created_at ASC
                """,
                (since,),
            ).fetchall()
        return [dict(row) for row in rows]

    def list_recent_memories(self, since: Any) -> list[dict[str, Any]]:
        visible, owner = _memory_scope(None, False)
        with self.pool.connection() as conn:
            rows = conn.execute(
                f"""
                SELECT id, category, content, importance, embedding, source_session_id, agent_id,
                       created_at, updated_at
                FROM memories m
                WHERE {visible} AND (created_at >= %(since)s OR updated_at >= %(since)s)
                ORDER BY created_at ASC
                """,
                {"since": since, **owner},
            ).fetchall()
        result = []
        for row in rows:
            item = dict(row)
            embedding = item.get("embedding")
            if embedding is not None and not isinstance(embedding, list):
                item["embedding"] = [float(value) for value in embedding]
            result.append(item)
        return result

    def get_memory(self, memory_id: Any) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, category, content, importance, source_session_id, agent_id, created_at, updated_at
                FROM memories WHERE id = %s
                """,
                (memory_id,),
            ).fetchone()
        return dict(row) if row else None

    def delete_memory(self, memory_id: Any) -> bool:
        with self.pool.connection() as conn:
            row = conn.execute(
                "DELETE FROM memories WHERE id = %s RETURNING id",
                (memory_id,),
            ).fetchone()
        return bool(row)

    def list_memories(
        self,
        limit: int = 50,
        agent_id: str | UUID | None = None,
        isolated: bool = False,
    ) -> list[dict[str, Any]]:
        visible, owner = _memory_scope(agent_id, isolated)
        with self.pool.connection() as conn:
            rows = conn.execute(
                f"""
                SELECT id, category, content, importance, source_session_id, agent_id, created_at, updated_at
                FROM memories m
                WHERE {visible}
                ORDER BY importance DESC, updated_at DESC
                LIMIT %(limit)s
                """,
                {"limit": limit, **owner},
            ).fetchall()
        return [dict(row) for row in rows]

    def list_own_memories(self, agent_id: str | UUID, limit: int | None = None) -> list[dict[str, Any]]:
        """Rows written by this agent only, for export and cloning."""
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, category, content, importance, embedding, agent_id, created_at, updated_at
                FROM memories WHERE agent_id = %s
                ORDER BY created_at ASC LIMIT %s
                """,
                (agent_id, limit),
            ).fetchall()
        return [dict(row) for row in rows]

    def add_tool_audit(
        self,
        tool_name: str,
        arguments: dict[str, Any],
        ok: bool,
        result_preview: str | None = None,
        error: str | None = None,
        agent_id: str | None = None,
    ) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                """
                INSERT INTO tool_audit_log (tool_name, arguments, ok, result_preview, error, agent_id)
                VALUES (%s, %s::jsonb, %s, %s, %s, %s)
                """,
                (tool_name, json.dumps(arguments, ensure_ascii=False), ok, result_preview, error, agent_id),
            )

    def list_automations(self, agent_id: str | None = None) -> list[dict[str, Any]]:
        where = "WHERE agent_id = %s" if agent_id else ""
        with self.pool.connection() as conn:
            rows = conn.execute(
                f"""
                SELECT id, name, description, trigger_type, trigger_config, prompt_template, mode,
                       enabled, max_retries, webhook_slug, webhook_secret, next_run_at,
                       agent_id, created_at, updated_at
                FROM automations
                {where}
                ORDER BY created_at DESC
                """,
                (agent_id,) if agent_id else (),
            ).fetchall()
        return [dict(row) for row in rows]

    def get_automation(self, automation_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, name, description, trigger_type, trigger_config, prompt_template, mode,
                       enabled, max_retries, webhook_slug, webhook_secret, next_run_at,
                       agent_id, created_at, updated_at
                FROM automations WHERE id = %s
                """,
                (automation_id,),
            ).fetchone()
        return dict(row) if row else None

    def get_automation_by_webhook_slug(self, webhook_slug: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, name, description, trigger_type, trigger_config, prompt_template, mode,
                       enabled, max_retries, webhook_slug, webhook_secret, next_run_at,
                       agent_id, created_at, updated_at
                FROM automations WHERE webhook_slug = %s
                """,
                (webhook_slug,),
            ).fetchone()
        return dict(row) if row else None

    def create_automation(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO automations (
                    name, description, trigger_type, trigger_config, prompt_template, mode,
                    enabled, max_retries, webhook_slug, webhook_secret, next_run_at, agent_id
                )
                VALUES (%s, %s, %s, %s::jsonb, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id, name, description, trigger_type, trigger_config, prompt_template, mode,
                          enabled, max_retries, webhook_slug, webhook_secret, next_run_at,
                          agent_id, created_at, updated_at
                """,
                (
                    payload["name"],
                    payload.get("description"),
                    payload["trigger_type"],
                    json.dumps(payload.get("trigger_config") or {}, ensure_ascii=False),
                    payload["prompt_template"],
                    payload.get("mode") or "ops",
                    bool(payload.get("enabled", True)),
                    int(payload.get("max_retries", 3)),
                    payload.get("webhook_slug"),
                    payload.get("webhook_secret"),
                    payload.get("next_run_at"),
                    payload.get("agent_id"),
                ),
            ).fetchone()
        return dict(row)

    def update_automation(self, automation_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        current = self.get_automation(automation_id)
        if not current:
            return None
        merged = dict(current)
        if patch.get("prompt") and not patch.get("prompt_template"):
            patch = {**patch, "prompt_template": patch["prompt"]}
        if patch.get("slug") and not patch.get("webhook_slug"):
            patch = {**patch, "webhook_slug": patch["slug"]}
        for key, value in patch.items():
            if value is not None and key in merged and key not in {"id", "agent_id"}:
                merged[key] = value
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                UPDATE automations
                SET name = %s, description = %s, trigger_type = %s, trigger_config = %s::jsonb,
                    prompt_template = %s, mode = %s, enabled = %s, max_retries = %s,
                    webhook_slug = %s, webhook_secret = %s, next_run_at = %s, updated_at = now()
                WHERE id = %s
                RETURNING id, name, description, trigger_type, trigger_config, prompt_template, mode,
                          enabled, max_retries, webhook_slug, webhook_secret, next_run_at,
                          agent_id, created_at, updated_at
                """,
                (
                    merged["name"],
                    merged.get("description"),
                    merged["trigger_type"],
                    json.dumps(merged.get("trigger_config") or {}, ensure_ascii=False),
                    merged["prompt_template"],
                    merged["mode"],
                    merged["enabled"],
                    merged["max_retries"],
                    merged.get("webhook_slug"),
                    merged.get("webhook_secret"),
                    merged.get("next_run_at"),
                    automation_id,
                ),
            ).fetchone()
        return dict(row) if row else None

    def delete_automation(self, automation_id: str) -> bool:
        with self.pool.connection() as conn:
            row = conn.execute(
                "DELETE FROM automations WHERE id = %s RETURNING id",
                (automation_id,),
            ).fetchone()
        return bool(row)

    def create_automation_run(
        self,
        automation_id: str,
        trigger_source: str,
        payload: dict[str, Any],
    ) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO automation_runs (automation_id, status, trigger_source, input)
                VALUES (%s, 'queued', %s, %s::jsonb)
                RETURNING id, automation_id, status, attempt, trigger_source, input, output, error,
                          started_at, finished_at, created_at
                """,
                (automation_id, trigger_source, json.dumps(payload or {}, ensure_ascii=False)),
            ).fetchone()
        return dict(row)

    def update_automation_run(self, run_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        current = None
        with self.pool.connection() as conn:
            current = conn.execute(
                """
                SELECT id, automation_id, status, attempt, trigger_source, input, output, error,
                       started_at, finished_at, created_at
                FROM automation_runs WHERE id = %s
                """,
                (run_id,),
            ).fetchone()
        if not current:
            return None
        merged = dict(current)
        merged.update(patch)
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                UPDATE automation_runs
                SET status = %s, attempt = %s, output = %s, error = %s,
                    started_at = %s, finished_at = %s
                WHERE id = %s
                RETURNING id, automation_id, status, attempt, trigger_source, input, output, error,
                          started_at, finished_at, created_at
                """,
                (
                    merged["status"],
                    merged["attempt"],
                    merged.get("output"),
                    merged.get("error"),
                    merged.get("started_at"),
                    merged.get("finished_at"),
                    run_id,
                ),
            ).fetchone()
        return dict(row) if row else None

    def get_automation_run(self, run_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, automation_id, status, attempt, trigger_source, input, output, error,
                       started_at, finished_at, created_at
                FROM automation_runs WHERE id = %s
                """,
                (run_id,),
            ).fetchone()
        return dict(row) if row else None

    def fail_interrupted_runs(self, error: str) -> int:
        """After a restart nothing works on these runs any more."""
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                UPDATE automation_runs SET status = 'failed', error = %s, finished_at = now()
                WHERE status IN ('queued', 'running') RETURNING id
                """,
                (error,),
            ).fetchall()
        return len(rows)

    def set_automation_next_run(self, automation_id: str, moment: Any) -> None:
        with self.pool.connection() as conn:
            conn.execute("UPDATE automations SET next_run_at = %s WHERE id = %s", (moment, automation_id))

    def list_automation_runs(self, automation_id: str, limit: int = 20) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, automation_id, status, attempt, trigger_source, input, output, error,
                       started_at, finished_at, created_at
                FROM automation_runs
                WHERE automation_id = %s
                ORDER BY created_at DESC
                LIMIT %s
                """,
                (automation_id, limit),
            ).fetchall()
        return [dict(row) for row in rows]

    def add_notification(
        self,
        title: str,
        body: str,
        severity: str = "info",
        automation_id: str | None = None,
        source_run_id: str | None = None,
        agent_id: str | None = None,
    ) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO notifications (automation_id, source_run_id, title, body, severity, agent_id)
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING id, automation_id, source_run_id, agent_id, title, body, severity, read, created_at
                """,
                (automation_id, source_run_id, title, body, severity, agent_id),
            ).fetchone()
        return dict(row)

    def list_notifications(
        self,
        unread_only: bool = False,
        limit: int = 50,
        agent_id: str | None = None,
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if unread_only:
            clauses.append("read = false")
        if agent_id:
            clauses.append("(agent_id = %s OR agent_id IS NULL)")
            params.append(agent_id)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self.pool.connection() as conn:
            rows = conn.execute(
                f"""
                SELECT id, automation_id, source_run_id, agent_id, title, body, severity, read, created_at
                FROM notifications {where}
                ORDER BY created_at DESC LIMIT %s
                """,
                (*params, limit),
            ).fetchall()
        return [dict(row) for row in rows]

    def get_notification(self, notification_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, automation_id, source_run_id, agent_id, title, body, severity, read, created_at
                FROM notifications WHERE id = %s
                """,
                (notification_id,),
            ).fetchone()
        return dict(row) if row else None

    def mark_notification_read(self, notification_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                UPDATE notifications SET read = true
                WHERE id = %s
                RETURNING id, automation_id, source_run_id, agent_id, title, body, severity, read, created_at
                """,
                (notification_id,),
            ).fetchone()
        return dict(row) if row else None

    def list_agents(self) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, name, slug, icon, role, system_prompt, default_mode, default_depth,
                       allowed_tools, memory_scope, is_default, default_effort, min_effort, created_at, updated_at
                FROM agents
                ORDER BY is_default DESC, name
                """
            ).fetchall()
        return [dict(row) for row in rows]

    def get_agent(self, agent_id: str) -> dict[str, Any] | None:
        try:
            UUID(str(agent_id))
        except (TypeError, ValueError, AttributeError):
            return self.get_agent_by_slug(str(agent_id))
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, name, slug, icon, role, system_prompt, default_mode, default_depth,
                       allowed_tools, memory_scope, is_default, default_effort, min_effort, created_at, updated_at
                FROM agents WHERE id = %s
                """,
                (agent_id,),
            ).fetchone()
        return dict(row) if row else None

    def get_agent_by_slug(self, slug: str) -> dict[str, Any] | None:
        wanted = str(slug or "").strip()
        if not wanted:
            return None
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, name, slug, icon, role, system_prompt, default_mode, default_depth,
                       allowed_tools, memory_scope, is_default, default_effort, min_effort, created_at, updated_at
                FROM agents WHERE slug = %s OR lower(name) = lower(%s)
                ORDER BY is_default DESC
                LIMIT 1
                """,
                (wanted, wanted),
            ).fetchone()
        return dict(row) if row else None

    def create_agent(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO agents (
                    name, slug, icon, role, system_prompt, default_mode, default_depth,
                    allowed_tools, memory_scope, is_default, default_effort, min_effort
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, false, %s, %s)
                RETURNING id, name, slug, icon, role, system_prompt, default_mode, default_depth,
                          allowed_tools, memory_scope, is_default, default_effort, min_effort, created_at, updated_at
                """,
                (
                    payload["name"],
                    payload["slug"],
                    payload.get("icon"),
                    payload.get("role"),
                    payload["system_prompt"],
                    payload.get("default_mode") or "ops",
                    payload.get("default_depth") or "auto",
                    json.dumps(payload.get("allowed_tools") or [], ensure_ascii=False),
                    payload.get("memory_scope") or "shared",
                    payload.get("default_effort") or "",
                    payload.get("min_effort") or "",
                ),
            ).fetchone()
        return dict(row)

    def update_agent(self, agent_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        current = self.get_agent(agent_id)
        if not current:
            return None
        merged = dict(current)
        for key, value in patch.items():
            if value is not None and key in merged and key not in {"id", "is_default", "created_at"}:
                merged[key] = value
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                UPDATE agents
                SET name = %s, slug = %s, icon = %s, role = %s, system_prompt = %s,
                    default_mode = %s, default_depth = %s, allowed_tools = %s::jsonb,
                    memory_scope = %s, default_effort = %s, min_effort = %s, updated_at = now()
                WHERE id = %s
                RETURNING id, name, slug, icon, role, system_prompt, default_mode, default_depth,
                          allowed_tools, memory_scope, is_default, default_effort, min_effort, created_at, updated_at
                """,
                (
                    merged["name"],
                    merged["slug"],
                    merged.get("icon"),
                    merged.get("role"),
                    merged["system_prompt"],
                    merged["default_mode"],
                    merged["default_depth"],
                    json.dumps(merged.get("allowed_tools") or [], ensure_ascii=False),
                    merged["memory_scope"],
                    merged["default_effort"],
                    merged["min_effort"],
                    agent_id,
                ),
            ).fetchone()
        return dict(row) if row else None

    def get_tool_permission(self, tool_name: str, agent_id: str | None = None) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            if agent_id:
                row = conn.execute(
                    """
                    SELECT id, tool_name, agent_id, policy, updated_at
                    FROM tool_permissions WHERE tool_name = %s AND agent_id = %s
                    """,
                    (tool_name, agent_id),
                ).fetchone()
            else:
                row = conn.execute(
                    """
                    SELECT id, tool_name, agent_id, policy, updated_at
                    FROM tool_permissions WHERE tool_name = %s AND agent_id IS NULL
                    """,
                    (tool_name,),
                ).fetchone()
        return dict(row) if row else None

    def upsert_tool_permission(self, tool_name: str, policy: str, agent_id: str | None = None) -> dict[str, Any]:
        with self.pool.connection() as conn:
            if agent_id:
                conn.execute(
                    "DELETE FROM tool_permissions WHERE tool_name = %s AND agent_id = %s",
                    (tool_name, agent_id),
                )
            else:
                conn.execute(
                    "DELETE FROM tool_permissions WHERE tool_name = %s AND agent_id IS NULL",
                    (tool_name,),
                )
            row = conn.execute(
                """
                INSERT INTO tool_permissions (tool_name, agent_id, policy)
                VALUES (%s, %s, %s)
                RETURNING id, tool_name, agent_id, policy, updated_at
                """,
                (tool_name, agent_id, policy),
            ).fetchone()
        return dict(row)

    def list_tool_permissions(self) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                "SELECT id, tool_name, agent_id, policy, updated_at FROM tool_permissions"
            ).fetchall()
        return [dict(row) for row in rows]

    def create_tool_approval(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO tool_approvals
                    (tool_name, arguments, agent_id, policy, reason, conversation_id, arguments_ciphertext, status)
                VALUES (%s, %s::jsonb, %s, %s, %s, %s, %s, 'pending')
                RETURNING id, tool_name, arguments, agent_id, conversation_id, policy, reason, status, result, created_at, decided_at
                """,
                (
                    payload["tool_name"],
                    json.dumps(payload.get("arguments") or {}, ensure_ascii=False, default=str),
                    payload.get("agent_id"),
                    payload["policy"],
                    payload.get("reason"),
                    payload.get("conversation_id"),
                    payload.get("arguments_ciphertext"),
                ),
            ).fetchone()
        return dict(row)

    def list_tool_approvals(
        self,
        status: str | None = "pending",
        agent_id: str | None = None,
    ) -> list[dict[str, Any]]:
        query = """
            SELECT id, tool_name, arguments, agent_id, conversation_id, policy, reason, status, result, created_at, decided_at
            FROM tool_approvals
        """
        clauses: list[str] = []
        params: list[Any] = []
        if status:
            clauses.append("status = %s")
            params.append(status)
        if agent_id:
            clauses.append("agent_id = %s")
            params.append(agent_id)
        if clauses:
            query += " WHERE " + " AND ".join(clauses)
        query += " ORDER BY created_at DESC"
        with self.pool.connection() as conn:
            rows = conn.execute(query, tuple(params)).fetchall()
        return [dict(row) for row in rows]

    def get_tool_approval(self, approval_id: str, sealed: bool = False) -> dict[str, Any] | None:
        """With sealed the encrypted call comes too. Only its execution needs it."""
        with self.pool.connection() as conn:
            row = conn.execute(
                f"""
                SELECT id, tool_name, arguments, agent_id, conversation_id, policy, reason, status, result, created_at, decided_at
                       {", arguments_ciphertext" if sealed else ""}
                FROM tool_approvals WHERE id = %s
                """,
                (approval_id,),
            ).fetchone()
        return dict(row) if row else None

    def decide_tool_approval(
        self,
        approval_id: str,
        status: str,
        result: dict[str, Any] | None = None,
        only_pending: bool = False,
    ) -> dict[str, Any] | None:
        """With only_pending the first caller takes the row and everyone after it gets None."""
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                UPDATE tool_approvals
                SET status = %s, result = %s::jsonb, decided_at = now(),
                    arguments_ciphertext = CASE WHEN %s THEN NULL ELSE arguments_ciphertext END
                WHERE id = %s AND (status = 'pending' OR NOT %s)
                RETURNING id, tool_name, arguments, agent_id, conversation_id, policy, reason, status, result, created_at, decided_at
                """,
                (
                    status,
                    # Резултатът на рутина съдържа идентификатори и дати, които JSON не познава.
                    json.dumps(result, ensure_ascii=False, default=str) if result is not None else None,
                    result is not None,
                    approval_id,
                    only_pending,
                ),
            ).fetchone()
        return dict(row) if row else None

    def get_agent_settings(self, agent_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT agent_id, skills, notifications_enabled, piper_voice, safety_level, updated_at
                FROM agent_settings WHERE agent_id = %s
                """,
                (agent_id,),
            ).fetchone()
        return dict(row) if row else None

    def upsert_agent_settings(self, agent_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO agent_settings (agent_id, skills, notifications_enabled, piper_voice, safety_level, updated_at)
                VALUES (%s, %s::jsonb, %s, %s, %s, now())
                ON CONFLICT (agent_id) DO UPDATE
                SET skills = EXCLUDED.skills,
                    notifications_enabled = EXCLUDED.notifications_enabled,
                    piper_voice = EXCLUDED.piper_voice,
                    safety_level = EXCLUDED.safety_level,
                    updated_at = now()
                RETURNING agent_id, skills, notifications_enabled, piper_voice, safety_level, updated_at
                """,
                (
                    agent_id,
                    json.dumps(payload.get("skills") or [], ensure_ascii=False),
                    bool(payload.get("notifications_enabled", True)),
                    payload.get("piper_voice"),
                    payload.get("safety_level") or "standard",
                ),
            ).fetchone()
        return dict(row)

    def delete_agent(self, agent_id: str) -> bool:
        """Remove an agent with its private data. What a shared agent gave to the common memory stays."""
        with self.pool.connection() as conn, conn.transaction():
            conn.execute(
                """
                UPDATE memories SET agent_id = NULL
                WHERE agent_id = (
                    SELECT id FROM agents WHERE id = %s AND is_default = false AND memory_scope = 'shared'
                )
                """,
                (agent_id,),
            )
            row = conn.execute(
                "DELETE FROM agents WHERE id = %s AND is_default = false RETURNING id",
                (agent_id,),
            ).fetchone()
        return bool(row)

    def create_skill_proposal(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO skill_proposals (
                    agent_id, conversation_id, kind, slug, title, description, skill_markdown, tool_name, status
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'pending')
                RETURNING id, agent_id, conversation_id, kind, slug, title, description,
                          skill_markdown, tool_name, status, created_at, resolved_at
                """,
                (
                    payload.get("agent_id"),
                    payload.get("conversation_id"),
                    payload["kind"],
                    payload["slug"],
                    payload["title"],
                    payload["description"],
                    payload.get("skill_markdown"),
                    payload.get("tool_name"),
                ),
            ).fetchone()
        return dict(row)

    def list_skill_proposals(self, agent_id: str | None = None, status: str | None = None) -> list[dict[str, Any]]:
        query = """
            SELECT id, agent_id, conversation_id, kind, slug, title, description,
                   skill_markdown, tool_name, status, created_at, resolved_at
            FROM skill_proposals
        """
        clauses: list[str] = []
        params: list[Any] = []
        if agent_id:
            clauses.append("agent_id = %s")
            params.append(agent_id)
        if status:
            clauses.append("status = %s")
            params.append(status)
        if clauses:
            query += " WHERE " + " AND ".join(clauses)
        query += " ORDER BY created_at DESC"
        with self.pool.connection() as conn:
            rows = conn.execute(query, tuple(params)).fetchall()
        return [dict(row) for row in rows]

    def get_skill_proposal(self, proposal_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, agent_id, conversation_id, kind, slug, title, description,
                       skill_markdown, tool_name, status, created_at, resolved_at
                FROM skill_proposals WHERE id = %s
                """,
                (proposal_id,),
            ).fetchone()
        return dict(row) if row else None

    def resolve_skill_proposal(self, proposal_id: str, status: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                UPDATE skill_proposals
                SET status = %s, resolved_at = now()
                WHERE id = %s
                RETURNING id, agent_id, conversation_id, kind, slug, title, description,
                          skill_markdown, tool_name, status, created_at, resolved_at
                """,
                (status, proposal_id),
            ).fetchone()
        return dict(row) if row else None

    def create_visual_card(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO visual_cards (conversation_id, agent_id, card_type, topic, payload)
                VALUES (%s, %s, %s, %s, %s::jsonb)
                RETURNING id, conversation_id, agent_id, card_type, topic, payload, created_at, updated_at
                """,
                (
                    payload.get("conversation_id"),
                    payload.get("agent_id"),
                    payload["card_type"],
                    payload["topic"],
                    json.dumps(payload["payload"], ensure_ascii=False),
                ),
            ).fetchone()
        return dict(row)

    def list_visual_cards(
        self,
        conversation_id: str | None = None,
        agent_id: str | None = None,
    ) -> list[dict[str, Any]]:
        query = """
            SELECT id, conversation_id, agent_id, card_type, topic, payload, created_at, updated_at
            FROM visual_cards
        """
        clauses: list[str] = []
        params: list[Any] = []
        if conversation_id:
            clauses.append("conversation_id = %s")
            params.append(conversation_id)
        if agent_id:
            clauses.append("agent_id = %s")
            params.append(agent_id)
        if clauses:
            query += " WHERE " + " AND ".join(clauses)
        query += " ORDER BY created_at DESC"
        with self.pool.connection() as conn:
            rows = conn.execute(query, tuple(params)).fetchall()
        return [dict(row) for row in rows]

    def get_visual_card(self, card_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, conversation_id, agent_id, card_type, topic, payload, created_at, updated_at
                FROM visual_cards WHERE id = %s
                """,
                (card_id,),
            ).fetchone()
        return dict(row) if row else None

    def update_visual_card(self, card_id: str, payload: dict[str, Any]) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                UPDATE visual_cards
                SET payload = %s::jsonb, updated_at = now()
                WHERE id = %s
                RETURNING id, conversation_id, agent_id, card_type, topic, payload, created_at, updated_at
                """,
                (json.dumps(payload, ensure_ascii=False), card_id),
            ).fetchone()
        return dict(row) if row else None

    def list_teachings(self, agent_id: str) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, agent_id, topic_key, title, content, version, history, created_at, updated_at
                FROM agent_teachings
                WHERE agent_id = %s
                ORDER BY updated_at DESC
                """,
                (agent_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def upsert_teaching(self, agent_id: str, topic_key: str, title: str, content: str) -> dict[str, Any]:
        current = None
        with self.pool.connection() as conn:
            current = conn.execute(
                """
                SELECT id, agent_id, topic_key, title, content, version, history, created_at, updated_at
                FROM agent_teachings WHERE agent_id = %s AND topic_key = %s
                """,
                (agent_id, topic_key),
            ).fetchone()
        if current:
            history = list(current.get("history") or [])
            history.append(
                {
                    "version": current["version"],
                    "content": current["content"],
                    "archived_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            with self.pool.connection() as conn:
                row = conn.execute(
                    """
                    UPDATE agent_teachings
                    SET title = %s, content = %s, version = %s, history = %s::jsonb, updated_at = now()
                    WHERE id = %s
                    RETURNING id, agent_id, topic_key, title, content, version, history, created_at, updated_at
                    """,
                    (title, content, int(current["version"]) + 1, json.dumps(history, ensure_ascii=False), current["id"]),
                ).fetchone()
            result = dict(row)
            result["upgraded"] = True
            return result
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO agent_teachings (agent_id, topic_key, title, content)
                VALUES (%s, %s, %s, %s)
                RETURNING id, agent_id, topic_key, title, content, version, history, created_at, updated_at
                """,
                (agent_id, topic_key, title, content),
            ).fetchone()
        result = dict(row)
        result["upgraded"] = False
        return result

    def delete_teaching(self, agent_id: str, teaching_id: str) -> bool:
        with self.pool.connection() as conn:
            row = conn.execute(
                "DELETE FROM agent_teachings WHERE id = %s AND agent_id = %s RETURNING id",
                (teaching_id, agent_id),
            ).fetchone()
        return bool(row)

    def list_learned(self, agent_id: str, limit: int | None = None) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                f"""
                SELECT {_LEARNED_COLUMNS}
                FROM agent_learned_knowledge
                WHERE agent_id = %s
                ORDER BY updated_at DESC
                LIMIT %s
                """,
                (agent_id, limit),
            ).fetchall()
        return [dict(row) for row in rows]

    def get_learned(self, agent_id: str, knowledge_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                f"SELECT {_LEARNED_COLUMNS} FROM agent_learned_knowledge WHERE id = %s AND agent_id = %s",
                (knowledge_id, agent_id),
            ).fetchone()
        return dict(row) if row else None

    def search_learned(self, agent_id: str, embedding: list[float], limit: int = 5) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                f"""
                SELECT {_LEARNED_COLUMNS}, 1 - (embedding <=> %s::vector) AS cosine
                FROM agent_learned_knowledge
                WHERE agent_id = %s AND embedding IS NOT NULL
                ORDER BY cosine DESC
                LIMIT %s
                """,
                (embedding, agent_id, limit),
            ).fetchall()
        return [dict(row) for row in rows]

    def save_learned(
        self,
        agent_id: str,
        topic_key: str,
        change: Callable[[dict[str, Any] | None], dict[str, Any]],
    ) -> dict[str, Any]:
        """Read, decide and write one topic under a lock, so parallel research cannot lose a version."""
        with self.pool.connection() as conn, conn.transaction():
            conn.execute(
                "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
                (f"learned:{agent_id}:{topic_key}",),
            )
            found = conn.execute(
                f"SELECT {_LEARNED_COLUMNS} FROM agent_learned_knowledge WHERE agent_id = %s AND topic_key = %s",
                (agent_id, topic_key),
            ).fetchone()
            values = change(dict(found) if found else None)
            columns = [name for name in _LEARNED_WRITABLE if name in values]
            params = [
                json.dumps(values[name], ensure_ascii=False) if name in {"facts_json", "history_json"} else values[name]
                for name in columns
            ]
            marks = ["%s::jsonb" if name in {"facts_json", "history_json"} else "%s" for name in columns]
            if found:
                assignments = ", ".join(f"{name} = {mark}" for name, mark in zip(columns, marks, strict=True))
                row = conn.execute(
                    f"""
                    UPDATE agent_learned_knowledge SET {assignments}
                    WHERE id = %s AND agent_id = %s
                    RETURNING {_LEARNED_COLUMNS}
                    """,
                    (*params, found["id"], agent_id),
                ).fetchone()
            else:
                row = conn.execute(
                    f"""
                    INSERT INTO agent_learned_knowledge (agent_id, topic_key, {", ".join(columns)})
                    VALUES (%s, %s, {", ".join(marks)})
                    RETURNING {_LEARNED_COLUMNS}
                    """,
                    (agent_id, topic_key, *params),
                ).fetchone()
        return dict(row)

    def delete_learned(self, agent_id: str, knowledge_id: str) -> bool:
        with self.pool.connection() as conn:
            row = conn.execute(
                "DELETE FROM agent_learned_knowledge WHERE id = %s AND agent_id = %s RETURNING id",
                (knowledge_id, agent_id),
            ).fetchone()
        return bool(row)

    # ------------------------------------------------------------------ library of files (core/library.py)
    # ``owner`` е изолираният агент или None за общата папка. „IS NOT DISTINCT FROM“ пази и двете страни отделени.

    def library_index(self, owner: str | None) -> dict[str, dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT path, bytes, modified, complete, embedding IS NOT NULL AS has_vector
                FROM library_files WHERE agent_id IS NOT DISTINCT FROM %s::uuid
                """,
                (owner,),
            ).fetchall()
        return {row["path"]: dict(row) for row in rows}

    def save_library_file(self, owner: str | None, row: dict[str, Any]) -> None:
        columns = ("path", "name", "kind", "bytes", "modified", "sha256", "body", "complete", "name_words", "body_words")
        with self.pool.connection() as conn:
            conn.execute(
                f"""
                INSERT INTO library_files (agent_id, {", ".join(columns)})
                VALUES (%s, {", ".join(["%s"] * len(columns))})
                ON CONFLICT (COALESCE(agent_id, '00000000-0000-0000-0000-000000000000'::uuid), path) DO UPDATE
                SET {", ".join(f"{name} = EXCLUDED.{name}" for name in columns[1:])}, updated_at = NOW(),
                    embedding = CASE WHEN library_files.sha256 = EXCLUDED.sha256 THEN library_files.embedding END
                """,
                (owner, *(row[name] for name in columns)),
            )

    def drop_library_files(self, owner: str | None, paths: list[str]) -> None:
        with self.pool.connection() as conn:
            conn.execute("DELETE FROM library_files WHERE agent_id IS NOT DISTINCT FROM %s::uuid AND path = ANY(%s)", (owner, paths))

    def match_library(self, owner: str | None, words: list[str], kinds: list[str]) -> list[dict[str, Any]]:
        """Files with any of the words, and which words are in the name and which in the text. Without words: all files."""
        # Късата основа е начало на дума: „наем“ стои и в „наемна“.
        short = "CASE WHEN length(w) < 5 AND w !~ '^[0-9]' THEN ':*' ELSE ':' END"
        with self.pool.connection() as conn:
            rows = conn.execute(
                f"""
                SELECT f.path, f.name, f.kind, f.bytes, f.modified,
                       ARRAY(SELECT w FROM unnest(%(words)s::text[]) w WHERE f.tsv @@ (quote_literal(w) || {short} || 'A')::tsquery) AS in_name,
                       ARRAY(SELECT w FROM unnest(%(words)s::text[]) w WHERE f.tsv @@ (quote_literal(w) || {short} || 'B')::tsquery) AS in_body
                FROM library_files f
                WHERE f.agent_id IS NOT DISTINCT FROM %(owner)s::uuid
                  AND (cardinality(%(kinds)s::text[]) = 0 OR f.kind = ANY(%(kinds)s::text[]))
                  AND (cardinality(%(words)s::text[]) = 0 OR f.tsv @@ (
                      SELECT string_agg(quote_literal(w) || {short} || 'AB', ' | ')::tsquery FROM unnest(%(words)s::text[]) w))
                ORDER BY f.modified DESC
                LIMIT 2000
                """,
                {"owner": owner, "words": words, "kinds": kinds},
            ).fetchall()
        return [dict(row) for row in rows]

    def near_library(self, owner: str | None, vector: list[float], kinds: list[str], limit: int = 10) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT path, name, kind, bytes, modified, 1 - (embedding <=> %(vector)s::vector) AS cosine
                FROM library_files
                WHERE agent_id IS NOT DISTINCT FROM %(owner)s::uuid AND embedding IS NOT NULL
                  AND (cardinality(%(kinds)s::text[]) = 0 OR kind = ANY(%(kinds)s::text[]))
                ORDER BY cosine DESC LIMIT %(limit)s
                """,
                {"owner": owner, "vector": vector, "kinds": kinds, "limit": limit},
            ).fetchall()
        return [dict(row) for row in rows]

    def library_bodies(self, owner: str | None, paths: list[str]) -> dict[str, str]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                "SELECT path, body FROM library_files WHERE agent_id IS NOT DISTINCT FROM %s::uuid AND path = ANY(%s)", (owner, paths)
            ).fetchall()
        return {row["path"]: row["body"] for row in rows}

    def set_library_vector(self, owner: str | None, path: str, vector: list[float]) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                "UPDATE library_files SET embedding = %s::vector WHERE agent_id IS NOT DISTINCT FROM %s::uuid AND path = %s", (vector, owner, path)
            )

    def list_property_watches(self, agent_id: str) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, agent_id, source_url, city, property_type, start_price, deposit,
                       starts_at, ends_at, case_number, encumbrances, payload, created_at, updated_at
                FROM property_watches
                WHERE agent_id = %s
                ORDER BY created_at DESC
                """,
                (agent_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def create_property_watch(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO property_watches (
                    agent_id, source_url, city, property_type, start_price, deposit,
                    starts_at, ends_at, case_number, encumbrances, payload
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb)
                RETURNING id, agent_id, source_url, city, property_type, start_price, deposit,
                          starts_at, ends_at, case_number, encumbrances, payload, created_at, updated_at
                """,
                (
                    payload["agent_id"],
                    payload["source_url"],
                    payload.get("city"),
                    payload.get("property_type"),
                    payload.get("start_price"),
                    payload.get("deposit"),
                    payload.get("starts_at"),
                    payload.get("ends_at"),
                    payload.get("case_number"),
                    json.dumps(payload.get("encumbrances") or [], ensure_ascii=False),
                    json.dumps(payload.get("payload") or {}, ensure_ascii=False),
                ),
            ).fetchone()
        return dict(row)

    def delete_property_watch(self, agent_id: str, watch_id: str) -> bool:
        with self.pool.connection() as conn:
            row = conn.execute(
                "DELETE FROM property_watches WHERE id = %s AND agent_id = %s RETURNING id",
                (watch_id, agent_id),
            ).fetchone()
        return bool(row)

    def schema_report(self) -> dict[str, Any]:
        with self.pool.connection() as conn:
            tables = conn.execute(
                """
                SELECT tablename
                FROM pg_tables
                WHERE schemaname = 'public'
                ORDER BY tablename
                """
            ).fetchall()
            embedding = conn.execute(
                """
                SELECT format_type(a.atttypid, a.atttypmod) AS typ
                FROM pg_attribute a
                JOIN pg_class c ON c.oid = a.attrelid
                WHERE c.relname = 'memories' AND a.attname = 'embedding'
                """
            ).fetchone()
            index = conn.execute(
                """
                SELECT indexname, indexdef
                FROM pg_indexes
                WHERE tablename = 'memories' AND indexname = 'memories_embedding_hnsw'
                """
            ).fetchone()
        return {
            "tables": [row["tablename"] for row in tables],
            "embedding_type": embedding["typ"] if embedding else None,
            "hnsw_index": dict(index) if index else None,
        }
