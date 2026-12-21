"""psycopg3 pool, pgvector registration, and SQL migration runner."""

from __future__ import annotations

import json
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

    def create_session(self, title: str | None = None, mode: str = "ops") -> dict[str, Any]:
        with self.pool.connection() as conn:
            row = conn.execute(
                """
                INSERT INTO sessions (title, mode)
                VALUES (%s, %s)
                RETURNING id, title, mode, created_at, updated_at
                """,
                (title, mode),
            ).fetchone()
        return dict(row)

    def get_session(self, session_id: UUID) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(
                "SELECT id, title, mode, created_at, updated_at FROM sessions WHERE id = %s",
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
                             ELSE 1 - (embedding <=> %s)
                           END AS cosine,
                           (
                             0.70 * CASE
                               WHEN embedding IS NULL THEN 0.0
                               ELSE 1 - (embedding <=> %s)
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
