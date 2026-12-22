"""psycopg3 pool, pgvector registration, and SQL migration runner."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import UUID

from pgvector.psycopg import register_vector
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from core.config import Settings


def _configure_connection(conn: Any) -> None:
    register_vector(conn)


class Database:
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
    ) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO sessions (title, mode, agent_id)
                VALUES (%s, %s, %s)
                RETURNING id, title, mode, agent_id, created_at, updated_at
                """,
                (title, mode, agent_id),
            ).fetchone()
        return dict(row)

    def get_session(self, session_id: UUID) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                "SELECT id, title, mode, agent_id, created_at, updated_at FROM sessions WHERE id = %s",
                (session_id,),
            ).fetchone()
        return dict(row) if row else None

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
    ) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO messages (session_id, role, content, model_used)
                VALUES (%s, %s, %s, %s)
                RETURNING id, session_id, role, content, model_used, created_at
                """,
                (session_id, role, content, model_used),
            ).fetchone()
        self.touch_session(session_id)
        return dict(row)

    def list_messages(self, session_id: UUID, limit: int = 16) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, session_id, role, content, model_used, created_at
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
    ) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO memories (category, content, importance, embedding, source_session_id)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING id, category, content, importance, source_session_id, created_at, updated_at
                """,
                (category, content, importance, embedding, source_session_id),
            ).fetchone()
        return dict(row)

    def search_memories(
        self,
        query: str,
        embedding: list[float] | None,
        limit: int = 5,
    ) -> list[dict[str, Any]]:
        like = f"%{query}%"
        with self.pool.connection() as conn:
            if embedding is None:
                rows = conn.execute(
                    """
                    SELECT id, category, content, importance, source_session_id, created_at,
                           0.0 AS cosine,
                           (importance::float / 5.0) AS score
                    FROM memories
                    WHERE content ILIKE %s OR category ILIKE %s
                    ORDER BY importance DESC, created_at DESC
                    LIMIT %s
                    """,
                    (like, like, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT id, category, content, importance, source_session_id, created_at,
                           CASE
                             WHEN embedding IS NULL THEN 0.0
                             ELSE 1 - (embedding <=> %s::vector)
                           END AS cosine,
                           (
                             0.70 * CASE
                               WHEN embedding IS NULL THEN 0.0
                               ELSE 1 - (embedding <=> %s::vector)
                             END
                             + 0.20 * (importance::float / 5.0)
                             + 0.10 * CASE WHEN content ILIKE %s THEN 1.0 ELSE 0.0 END
                           ) AS score
                    FROM memories
                    ORDER BY score DESC, importance DESC, created_at DESC
                    LIMIT %s
                    """,
                    (embedding, embedding, like, limit),
                ).fetchall()
        return [dict(row) for row in rows]

    def upsert_preference(self, key: str, value: str) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                """
                INSERT INTO preferences (key, value, updated_at)
                VALUES (%s, %s, now())
                ON CONFLICT (key) DO UPDATE
                SET value = EXCLUDED.value, updated_at = now()
                """,
                (key, value),
            )

    def list_preferences(self) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                "SELECT key, value, updated_at FROM preferences ORDER BY key"
            ).fetchall()
        return [dict(row) for row in rows]

    def upsert_project(
        self,
        name: str,
        status: str = "active",
        summary: str | None = None,
        next_steps: str | None = None,
    ) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                """
                INSERT INTO projects (name, status, summary, next_steps, updated_at)
                VALUES (%s, %s, %s, %s, now())
                ON CONFLICT (name) DO UPDATE
                SET status = EXCLUDED.status,
                    summary = COALESCE(EXCLUDED.summary, projects.summary),
                    next_steps = COALESCE(EXCLUDED.next_steps, projects.next_steps),
                    updated_at = now()
                """,
                (name, status, summary, next_steps),
            )

    def list_projects(self) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, name, status, summary, next_steps, updated_at
                FROM projects
                ORDER BY updated_at DESC, name
                """
            ).fetchall()
        return [dict(row) for row in rows]

    def add_decision(
        self,
        topic: str,
        decision: str,
        rationale: str | None = None,
    ) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                """
                INSERT INTO decisions (topic, decision, rationale)
                VALUES (%s, %s, %s)
                """,
                (topic, decision, rationale),
            )

    def list_decisions(self, limit: int = 50) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, topic, decision, rationale, created_at
                FROM decisions
                ORDER BY created_at DESC
                LIMIT %s
                """,
                (limit,),
            ).fetchall()
        return [dict(row) for row in rows]

    def list_recent_messages(self, since: Any) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, session_id, role, content, model_used, created_at
                FROM messages
                WHERE created_at >= %s
                ORDER BY created_at ASC
                """,
                (since,),
            ).fetchall()
        return [dict(row) for row in rows]

    def list_recent_memories(self, since: Any) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, category, content, importance, embedding, source_session_id, created_at, updated_at
                FROM memories
                WHERE created_at >= %s OR updated_at >= %s
                ORDER BY created_at ASC
                """,
                (since, since),
            ).fetchall()
        result = []
        for row in rows:
            item = dict(row)
            embedding = item.get("embedding")
            if embedding is not None and not isinstance(embedding, list):
                item["embedding"] = list(embedding)
            result.append(item)
        return result

    def delete_memory(self, memory_id: Any) -> bool:
        with self.pool.connection() as conn:
            row = conn.execute(
                "DELETE FROM memories WHERE id = %s RETURNING id",
                (memory_id,),
            ).fetchone()
        return bool(row)

    def list_memories(self, limit: int = 50) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, category, content, importance, source_session_id, created_at, updated_at
                FROM memories
                ORDER BY importance DESC, updated_at DESC
                LIMIT %s
                """,
                (limit,),
            ).fetchall()
        return [dict(row) for row in rows]

    def add_tool_audit(
        self,
        tool_name: str,
        arguments: dict[str, Any],
        ok: bool,
        result_preview: str | None = None,
        error: str | None = None,
    ) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                """
                INSERT INTO tool_audit_log (tool_name, arguments, ok, result_preview, error)
                VALUES (%s, %s::jsonb, %s, %s, %s)
                """,
                (tool_name, json.dumps(arguments, ensure_ascii=False), ok, result_preview, error),
            )

    def list_automations(self) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, name, description, trigger_type, trigger_config, prompt_template, mode,
                       enabled, max_retries, webhook_slug, webhook_secret, next_run_at,
                       created_at, updated_at
                FROM automations
                ORDER BY created_at DESC
                """
            ).fetchall()
        return [dict(row) for row in rows]

    def get_automation(self, automation_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, name, description, trigger_type, trigger_config, prompt_template, mode,
                       enabled, max_retries, webhook_slug, webhook_secret, next_run_at,
                       created_at, updated_at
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
                       created_at, updated_at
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
                    enabled, max_retries, webhook_slug, webhook_secret, next_run_at
                )
                VALUES (%s, %s, %s, %s::jsonb, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id, name, description, trigger_type, trigger_config, prompt_template, mode,
                          enabled, max_retries, webhook_slug, webhook_secret, next_run_at,
                          created_at, updated_at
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
            if value is not None and key in merged:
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
                          created_at, updated_at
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
    ) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO notifications (automation_id, source_run_id, title, body, severity)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING id, automation_id, source_run_id, title, body, severity, read, created_at
                """,
                (automation_id, source_run_id, title, body, severity),
            ).fetchone()
        return dict(row)

    def list_notifications(self, unread_only: bool = False, limit: int = 50) -> list[dict[str, Any]]:
        query = """
            SELECT id, automation_id, source_run_id, title, body, severity, read, created_at
            FROM notifications
        """
        if unread_only:
            query += " WHERE read = false"
        query += " ORDER BY created_at DESC LIMIT %s"
        with self.pool.connection() as conn:
            rows = conn.execute(query, (limit,)).fetchall()
        return [dict(row) for row in rows]

    def mark_notification_read(self, notification_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                UPDATE notifications SET read = true
                WHERE id = %s
                RETURNING id, automation_id, source_run_id, title, body, severity, read, created_at
                """,
                (notification_id,),
            ).fetchone()
        return dict(row) if row else None

    def list_agents(self) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """
                SELECT id, name, slug, icon, role, system_prompt, default_mode, default_depth,
                       allowed_tools, memory_scope, is_default, created_at, updated_at
                FROM agents
                ORDER BY is_default DESC, name
                """
            ).fetchall()
        return [dict(row) for row in rows]

    def get_agent(self, agent_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, name, slug, icon, role, system_prompt, default_mode, default_depth,
                       allowed_tools, memory_scope, is_default, created_at, updated_at
                FROM agents WHERE id = %s
                """,
                (agent_id,),
            ).fetchone()
        return dict(row) if row else None

    def create_agent(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO agents (
                    name, slug, icon, role, system_prompt, default_mode, default_depth,
                    allowed_tools, memory_scope, is_default
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, false)
                RETURNING id, name, slug, icon, role, system_prompt, default_mode, default_depth,
                          allowed_tools, memory_scope, is_default, created_at, updated_at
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
                    memory_scope = %s, updated_at = now()
                WHERE id = %s
                RETURNING id, name, slug, icon, role, system_prompt, default_mode, default_depth,
                          allowed_tools, memory_scope, is_default, created_at, updated_at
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
                INSERT INTO tool_approvals (tool_name, arguments, agent_id, policy, reason, status)
                VALUES (%s, %s::jsonb, %s, %s, %s, 'pending')
                RETURNING id, tool_name, arguments, agent_id, policy, reason, status, result, created_at, decided_at
                """,
                (
                    payload["tool_name"],
                    json.dumps(payload.get("arguments") or {}, ensure_ascii=False),
                    payload.get("agent_id"),
                    payload["policy"],
                    payload.get("reason"),
                ),
            ).fetchone()
        return dict(row)

    def list_tool_approvals(self, status: str | None = "pending") -> list[dict[str, Any]]:
        query = """
            SELECT id, tool_name, arguments, agent_id, policy, reason, status, result, created_at, decided_at
            FROM tool_approvals
        """
        params: tuple[Any, ...] = ()
        if status:
            query += " WHERE status = %s"
            params = (status,)
        query += " ORDER BY created_at DESC"
        with self.pool.connection() as conn:
            rows = conn.execute(query, params).fetchall()
        return [dict(row) for row in rows]

    def get_tool_approval(self, approval_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, tool_name, arguments, agent_id, policy, reason, status, result, created_at, decided_at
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
    ) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                UPDATE tool_approvals
                SET status = %s, result = %s::jsonb, decided_at = now()
                WHERE id = %s
                RETURNING id, tool_name, arguments, agent_id, policy, reason, status, result, created_at, decided_at
                """,
                (status, json.dumps(result, ensure_ascii=False) if result is not None else None, approval_id),
            ).fetchone()
        return dict(row) if row else None

    def get_agent_settings(self, agent_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT agent_id, skills, notifications_enabled, piper_voice, updated_at
                FROM agent_settings WHERE agent_id = %s
                """,
                (agent_id,),
            ).fetchone()
        return dict(row) if row else None

    def upsert_agent_settings(self, agent_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO agent_settings (agent_id, skills, notifications_enabled, piper_voice, updated_at)
                VALUES (%s, %s::jsonb, %s, %s, now())
                ON CONFLICT (agent_id) DO UPDATE
                SET skills = EXCLUDED.skills,
                    notifications_enabled = EXCLUDED.notifications_enabled,
                    piper_voice = EXCLUDED.piper_voice,
                    updated_at = now()
                RETURNING agent_id, skills, notifications_enabled, piper_voice, updated_at
                """,
                (
                    agent_id,
                    json.dumps(payload.get("skills") or [], ensure_ascii=False),
                    bool(payload.get("notifications_enabled", True)),
                    payload.get("piper_voice"),
                ),
            ).fetchone()
        return dict(row)

    def delete_agent(self, agent_id: str) -> bool:
        with self.pool.connection() as conn:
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
                INSERT INTO visual_cards (conversation_id, card_type, topic, payload)
                VALUES (%s, %s, %s, %s::jsonb)
                RETURNING id, conversation_id, card_type, topic, payload, created_at, updated_at
                """,
                (
                    payload.get("conversation_id"),
                    payload["card_type"],
                    payload["topic"],
                    json.dumps(payload["payload"], ensure_ascii=False),
                ),
            ).fetchone()
        return dict(row)

    def list_visual_cards(self, conversation_id: str | None = None) -> list[dict[str, Any]]:
        query = """
            SELECT id, conversation_id, card_type, topic, payload, created_at, updated_at
            FROM visual_cards
        """
        params: tuple[Any, ...] = ()
        if conversation_id:
            query += " WHERE conversation_id = %s"
            params = (conversation_id,)
        query += " ORDER BY created_at DESC"
        with self.pool.connection() as conn:
            rows = conn.execute(query, params).fetchall()
        return [dict(row) for row in rows]

    def get_visual_card(self, card_id: str) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                SELECT id, conversation_id, card_type, topic, payload, created_at, updated_at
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
                RETURNING id, conversation_id, card_type, topic, payload, created_at, updated_at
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
