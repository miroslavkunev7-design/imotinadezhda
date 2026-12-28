"""Per-Dot infinite chat thread and long-term memory for Onyx 7.3.

Every Dot keeps one continuous, never-truncated conversation. Older turns stay
verbatim in storage; a rolling summary plus extracted facts keep the live prompt
bounded. Secrets from the Stage 1 site-login flow are redacted before anything
is written.
"""

from __future__ import annotations

import json
import logging
import math
import re
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from core.redact import hide_secrets
from core.textmatch import stems

log = logging.getLogger("onyx.dot_memory")

CATEGORIES = ("fact", "preference", "decision", "person", "task_context")
COMPACT_AFTER = 24
KEEP_RECENT = 12
DEFAULT_TENANT = "default"
PAGE_LIMIT = 50
RECALL_LIMIT = 8

_OTP = re.compile(
    r"(?i)((?:otp|2fa|totp|еднократ\w*(?:\s+код\w*)?|verification(?:\s+code)?|"
    r"код(?:ът)?(?:\s+за)?(?:\s+(?:потвърждение|вход|2fa|otp))?)\s*(?:е|:|=)?\s*)\d{4,8}\b"
)
_SITE_LOGIN = re.compile(
    r"(?i)((?:парола(?:та)?|password|passwd|username|потребител(?:ско)?\s+име)\s*(?:е|:|=)\s*)\S+"
)
_REMEMBER = re.compile(r"(?i)(?:запомни|remember|запиши)[:\s]+(.+)")
_PREFER = re.compile(r"(?i)(?:предпочитам|prefer(?:s|red)?|искам винаги)\s+(.+)")
_DECIDE = re.compile(r"(?i)(?:реших(?:ме)?|решение(?:то)?(?: е)?|decision)[:\s]+(.+)")
_PERSON = re.compile(
    r"(?i)(?:казвам се|името ми е|клиент(?:ът)?(?: се казва)?|колегата|г-н|г-жа)\s+([A-ZА-Я][\wА-Яа-я\-]+(?:\s+[A-ZА-Я][\wА-Яа-я\-]+)?)"
)
_LIVE = re.compile(r"(?i)(?:живея|работя|намирам се)\s+(?:в|във)\s+(.+)")
_TASK = re.compile(r"(?i)(?:задача(?:та)?|task|трябва да|следва(?:щата)? стъпка)[:\s]+(.+)")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def redact_secrets(text: str) -> str:
    """Strip passwords, OTP codes and other Stage 1 login secrets from stored text."""
    clean = hide_secrets(text or "")
    if not isinstance(clean, str):
        clean = str(clean)
    clean = _OTP.sub(rf"\g<1>[премахнато]", clean)
    clean = _SITE_LOGIN.sub(rf"\g<1>[премахнато]", clean)
    return clean


def sqlite_path(settings: Any) -> Path:
    workspace = Path(getattr(settings, "onyx_workspace_dir", "/opt/onyx/workspace"))
    preferred = Path("/opt/onyx/data") / "dot_memory.sqlite" if str(workspace).startswith("/opt/onyx") else workspace.parent / "data" / "dot_memory.sqlite"
    try:
        preferred.parent.mkdir(parents=True, exist_ok=True)
        return preferred
    except OSError:
        fallback = Path("/tmp") / "onyx-data" / "dot_memory.sqlite"
        fallback.parent.mkdir(parents=True, exist_ok=True)
        return fallback


def _use_postgres(db: Any) -> bool:
    return db is not None and hasattr(db, "pool") and type(db).__name__ == "Database"


class DotMemoryError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


class DotMemory:
    """Infinite chat + memory for every Dot. Postgres in production, SQLite for tests and local fallback."""

    def __init__(
        self,
        settings: Any,
        db: Any | None = None,
        embeddings: Any | None = None,
        agents: Any | None = None,
        compact_after: int = COMPACT_AFTER,
        keep_recent: int = KEEP_RECENT,
    ) -> None:
        self.settings = settings
        self.db = db
        self.embeddings = embeddings
        self.agents = agents
        self.compact_after = compact_after
        self.keep_recent = keep_recent
        self._lock = threading.RLock()
        self._pg = _use_postgres(db)
        self._sqlite: sqlite3.Connection | None = None
        if self._pg:
            self._ensure_postgres()
        else:
            self._open_sqlite()

    # ------------------------------------------------------------------ schema

    def _ensure_postgres(self) -> None:
        sql_path = Path(__file__).resolve().parent / "migrations" / "025_dot_infinite_memory.sql"
        try:
            sql = sql_path.read_text(encoding="utf-8")
            with self.db.pool.connection() as conn:
                conn.execute(sql)
        except Exception:  # noqa: BLE001 - tables may already exist from apply_migrations
            log.debug("dot memory postgres schema ensure skipped", exc_info=True)

    def _open_sqlite(self) -> None:
        path = sqlite_path(self.settings)
        self._sqlite = sqlite3.connect(str(path), check_same_thread=False)
        self._sqlite.row_factory = sqlite3.Row
        self._sqlite.execute("PRAGMA journal_mode=WAL")
        self._sqlite.executescript(
            """
            CREATE TABLE IF NOT EXISTS dot_threads (
                dot_id TEXT PRIMARY KEY,
                tenant_id TEXT NOT NULL DEFAULT 'default',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS dot_messages (
                seq INTEGER PRIMARY KEY AUTOINCREMENT,
                id TEXT NOT NULL UNIQUE,
                dot_id TEXT NOT NULL,
                tenant_id TEXT NOT NULL DEFAULT 'default',
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                session_id TEXT,
                source_dot_id TEXT,
                compacted INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS dot_messages_dot_seq_idx ON dot_messages (dot_id, seq);
            CREATE TABLE IF NOT EXISTS dot_memory_summaries (
                id TEXT PRIMARY KEY,
                dot_id TEXT NOT NULL,
                tenant_id TEXT NOT NULL DEFAULT 'default',
                content TEXT NOT NULL,
                covers_until_id TEXT,
                covers_count INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS dot_memory_facts (
                id TEXT PRIMARY KEY,
                dot_id TEXT NOT NULL,
                tenant_id TEXT NOT NULL DEFAULT 'default',
                category TEXT NOT NULL,
                content TEXT NOT NULL,
                confidence REAL NOT NULL DEFAULT 0.7,
                pinned INTEGER NOT NULL DEFAULT 0,
                source_message_id TEXT,
                source_dot_id TEXT,
                embedding_json TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS dot_memory_facts_dot_idx ON dot_memory_facts (dot_id, pinned, updated_at);
            """
        )
        self._sqlite.commit()

    def close(self) -> None:
        if self._sqlite is not None:
            self._sqlite.close()
            self._sqlite = None

    # ------------------------------------------------------------------ SQL helpers

    def _rows(self, sql: str, params: tuple[Any, ...] | dict[str, Any] = ()) -> list[dict[str, Any]]:
        if self._pg:
            with self.db.pool.connection() as conn:
                return [dict(row) for row in conn.execute(sql, params).fetchall()]
        assert self._sqlite is not None
        cur = self._sqlite.execute(sql, params if not isinstance(params, dict) else params)
        return [dict(row) for row in cur.fetchall()]

    def _row(self, sql: str, params: tuple[Any, ...] | dict[str, Any] = ()) -> dict[str, Any] | None:
        rows = self._rows(sql, params)
        return rows[0] if rows else None

    def _run(self, sql: str, params: tuple[Any, ...] | dict[str, Any] = ()) -> None:
        if self._pg:
            with self.db.pool.connection() as conn:
                conn.execute(sql, params)
            return
        assert self._sqlite is not None
        self._sqlite.execute(sql, params if not isinstance(params, dict) else params)
        self._sqlite.commit()

    def _ph(self) -> str:
        return "%s" if self._pg else "?"

    def _ensure_thread(self, dot_id: str, tenant_id: str) -> None:
        now = _now()
        if self._pg:
            self._run(
                """
                INSERT INTO dot_threads (dot_id, tenant_id, created_at, updated_at)
                VALUES (%s, %s, now(), now())
                ON CONFLICT (dot_id) DO UPDATE SET updated_at = now()
                """,
                (dot_id, tenant_id),
            )
            return
        existing = self._row("SELECT dot_id FROM dot_threads WHERE dot_id = ?", (dot_id,))
        if existing:
            self._run("UPDATE dot_threads SET updated_at = ? WHERE dot_id = ?", (now, dot_id))
        else:
            self._run(
                "INSERT INTO dot_threads (dot_id, tenant_id, created_at, updated_at) VALUES (?, ?, ?, ?)",
                (dot_id, tenant_id, now, now),
            )

    def _tenant_of(self, dot_id: str) -> str:
        row = self._row(
            f"SELECT tenant_id FROM dot_threads WHERE dot_id = {self._ph()}",
            (dot_id,),
        )
        return str((row or {}).get("tenant_id") or DEFAULT_TENANT)

    def _assert_dot(self, dot_id: str, tenant_id: str | None = None) -> str:
        tenant = tenant_id or DEFAULT_TENANT
        if self.agents is not None:
            agent = self.agents.get_agent(str(dot_id))
            if not agent:
                raise DotMemoryError(404, "точката не е намерена")
        thread = self._row(f"SELECT tenant_id FROM dot_threads WHERE dot_id = {self._ph()}", (str(dot_id),))
        if thread and str(thread.get("tenant_id") or DEFAULT_TENANT) != tenant:
            raise DotMemoryError(404, "точката не е намерена")
        return tenant

    def _public_message(self, row: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": str(row["id"]),
            "seq": int(row["seq"]),
            "dot_id": str(row["dot_id"]),
            "role": row["role"],
            "content": row["content"],
            "session_id": str(row["session_id"]) if row.get("session_id") else None,
            "source_dot_id": str(row["source_dot_id"]) if row.get("source_dot_id") else None,
            "compacted": bool(row.get("compacted")),
            "created_at": str(row.get("created_at") or ""),
        }

    def _public_fact(self, row: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": str(row["id"]),
            "dot_id": str(row["dot_id"]),
            "category": row["category"],
            "content": row["content"],
            "confidence": float(row.get("confidence") or 0),
            "pinned": bool(row.get("pinned")),
            "source_message_id": str(row["source_message_id"]) if row.get("source_message_id") else None,
            "source_dot_id": str(row["source_dot_id"]) if row.get("source_dot_id") else None,
            "created_at": str(row.get("created_at") or ""),
            "updated_at": str(row.get("updated_at") or ""),
        }

    def _public_summary(self, row: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": str(row["id"]),
            "dot_id": str(row["dot_id"]),
            "content": row["content"],
            "covers_until_id": str(row["covers_until_id"]) if row.get("covers_until_id") else None,
            "covers_count": int(row.get("covers_count") or 0),
            "created_at": str(row.get("created_at") or ""),
            "updated_at": str(row.get("updated_at") or ""),
        }

    # ------------------------------------------------------------------ history

    def append_message(
        self,
        dot_id: str,
        role: str,
        content: str,
        *,
        session_id: Any = None,
        source_dot_id: str | None = None,
        tenant_id: str | None = None,
        compact: bool = True,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        text = redact_secrets(str(content or "")).strip()
        if not text:
            raise DotMemoryError(400, "празно съобщение")
        if role not in {"user", "assistant", "system", "handoff"}:
            role = "user"
        with self._lock:
            self._ensure_thread(str(dot_id), tenant)
            message_id = str(uuid4())
            now = _now()
            session = str(session_id) if session_id else None
            if self._pg:
                row = self._row(
                    """
                    INSERT INTO dot_messages (id, dot_id, tenant_id, role, content, session_id, source_dot_id, compacted, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, false, now())
                    RETURNING id, seq, dot_id, tenant_id, role, content, session_id, source_dot_id, compacted, created_at
                    """,
                    (message_id, str(dot_id), tenant, role, text, session, source_dot_id),
                )
            else:
                self._run(
                    """
                    INSERT INTO dot_messages (id, dot_id, tenant_id, role, content, session_id, source_dot_id, compacted, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
                    """,
                    (message_id, str(dot_id), tenant, role, text, session, source_dot_id, now),
                )
                row = self._row("SELECT * FROM dot_messages WHERE id = ?", (message_id,))
        stored = self._public_message(row or {"id": message_id, "seq": 0, "dot_id": dot_id, "role": role, "content": text})
        if compact:
            self.maybe_compact(str(dot_id), tenant_id=tenant)
        return stored

    def append_turn(
        self,
        dot_id: str,
        user_text: str,
        assistant_text: str,
        *,
        session_id: Any = None,
        tenant_id: str | None = None,
    ) -> list[dict[str, Any]]:
        user = self.append_message(dot_id, "user", user_text, session_id=session_id, tenant_id=tenant_id, compact=False)
        assistant = self.append_message(
            dot_id, "assistant", assistant_text, session_id=session_id, tenant_id=tenant_id, compact=True
        )
        return [user, assistant]

    def history(
        self,
        dot_id: str,
        *,
        before_id: str | None = None,
        limit: int = PAGE_LIMIT,
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        limit = max(1, min(int(limit or PAGE_LIMIT), 200))
        ph = self._ph()
        total_row = self._row(f"SELECT count(*) AS n FROM dot_messages WHERE dot_id = {ph} AND tenant_id = {ph}", (str(dot_id), tenant))
        total = int((total_row or {}).get("n") or 0)
        summaries = self._row(
            f"SELECT count(*) AS n FROM dot_memory_summaries WHERE dot_id = {ph} AND tenant_id = {ph}",
            (str(dot_id), tenant),
        )
        cursor_seq = None
        if before_id:
            cursor = self._row(
                f"SELECT seq FROM dot_messages WHERE id = {ph} AND dot_id = {ph} AND tenant_id = {ph}",
                (str(before_id), str(dot_id), tenant),
            )
            if not cursor:
                raise DotMemoryError(404, "курсорът не е намерен")
            cursor_seq = int(cursor["seq"])
        if cursor_seq is None:
            rows = self._rows(
                f"""
                SELECT * FROM dot_messages
                WHERE dot_id = {ph} AND tenant_id = {ph}
                ORDER BY seq DESC
                LIMIT {ph}
                """,
                (str(dot_id), tenant, limit),
            )
        else:
            rows = self._rows(
                f"""
                SELECT * FROM dot_messages
                WHERE dot_id = {ph} AND tenant_id = {ph} AND seq < {ph}
                ORDER BY seq DESC
                LIMIT {ph}
                """,
                (str(dot_id), tenant, cursor_seq, limit),
            )
        chronological = list(reversed(rows))
        oldest = chronological[0] if chronological else None
        has_more = False
        if oldest:
            older = self._row(
                f"SELECT id FROM dot_messages WHERE dot_id = {ph} AND tenant_id = {ph} AND seq < {ph} LIMIT 1",
                (str(dot_id), tenant, int(oldest["seq"])),
            )
            has_more = older is not None
        return {
            "ok": True,
            "dot_id": str(dot_id),
            "messages": [self._public_message(row) for row in chronological],
            "has_more": has_more,
            "next_cursor": str(oldest["id"]) if oldest and has_more else None,
            "total_messages": total,
            "active_summary_count": int((summaries or {}).get("n") or 0),
        }

    def recent_messages(self, dot_id: str, limit: int = KEEP_RECENT, tenant_id: str | None = None) -> list[dict[str, Any]]:
        tenant = tenant_id or self._tenant_of(str(dot_id))
        ph = self._ph()
        rows = self._rows(
            f"""
            SELECT * FROM dot_messages
            WHERE dot_id = {ph} AND tenant_id = {ph}
            ORDER BY seq DESC
            LIMIT {ph}
            """,
            (str(dot_id), tenant, max(1, limit)),
        )
        return [self._public_message(row) for row in reversed(rows)]

    def unsummarized_count(self, dot_id: str, tenant_id: str | None = None) -> int:
        tenant = tenant_id or self._tenant_of(str(dot_id))
        flag = "false" if self._pg else "0"
        row = self._row(
            f"SELECT count(*) AS n FROM dot_messages WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()} AND compacted = {flag}",
            (str(dot_id), tenant),
        )
        return int((row or {}).get("n") or 0)

    # ------------------------------------------------------------------ facts

    def list_facts(self, dot_id: str, tenant_id: str | None = None) -> list[dict[str, Any]]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        rows = self._rows(
            f"SELECT * FROM dot_memory_facts WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()} ORDER BY pinned DESC, updated_at DESC",
            (str(dot_id), tenant),
        )
        return [self._public_fact(row) for row in rows]

    def list_summaries(self, dot_id: str, tenant_id: str | None = None) -> list[dict[str, Any]]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        rows = self._rows(
            f"SELECT * FROM dot_memory_summaries WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()} ORDER BY created_at DESC",
            (str(dot_id), tenant),
        )
        return [self._public_summary(row) for row in rows]

    def memory_view(self, dot_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        facts = self.list_facts(dot_id, tenant)
        summaries = self.list_summaries(dot_id, tenant)
        total = self._row(
            f"SELECT count(*) AS n FROM dot_messages WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(dot_id), tenant),
        )
        return {
            "ok": True,
            "facts": facts,
            "summaries": summaries,
            "stats": {
                "total_messages": int((total or {}).get("n") or 0),
                "total_facts": len(facts),
                "total_summaries": len(summaries),
            },
        }

    async def aembed(self, text: str) -> list[float] | None:
        if not text:
            return None
        embed = getattr(self.embeddings, "embed", None) if self.embeddings is not None else None
        if embed is None:
            return _hash_embed(text)
        try:
            result = embed(text)
            if hasattr(result, "__await__"):
                result = await result
            if isinstance(result, list) and result:
                return [float(value) for value in result]
        except Exception:  # noqa: BLE001
            return _hash_embed(text)
        return _hash_embed(text)

    def add_fact(
        self,
        dot_id: str,
        content: str,
        category: str = "fact",
        pinned: bool = False,
        *,
        confidence: float = 0.9,
        source_message_id: str | None = None,
        source_dot_id: str | None = None,
        tenant_id: str | None = None,
        embedding: list[float] | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        text = redact_secrets(str(content or "")).strip()
        if not text or "[премахнато]" in text and len(text) < 24:
            raise DotMemoryError(400, "фактът е празен или съдържа само тайна")
        if category not in CATEGORIES:
            category = "fact"
        existing = self._row(
            f"SELECT * FROM dot_memory_facts WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()} AND content = {self._ph()}",
            (str(dot_id), tenant, text),
        )
        if existing:
            return self._public_fact(existing)
        fact_id = str(uuid4())
        now = _now()
        embedding = embedding or self._embed_sync(text)
        blob = json.dumps(embedding) if embedding else None
        with self._lock:
            self._ensure_thread(str(dot_id), tenant)
            if self._pg:
                self._run(
                    """
                    INSERT INTO dot_memory_facts
                    (id, dot_id, tenant_id, category, content, confidence, pinned, source_message_id, source_dot_id, embedding_json, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now(), now())
                    """,
                    (fact_id, str(dot_id), tenant, category, text, float(confidence), bool(pinned), source_message_id, source_dot_id, blob),
                )
                row = self._row("SELECT * FROM dot_memory_facts WHERE id = %s", (fact_id,))
            else:
                self._run(
                    """
                    INSERT INTO dot_memory_facts
                    (id, dot_id, tenant_id, category, content, confidence, pinned, source_message_id, source_dot_id, embedding_json, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (fact_id, str(dot_id), tenant, category, text, float(confidence), 1 if pinned else 0, source_message_id, source_dot_id, blob, now, now),
                )
                row = self._row("SELECT * FROM dot_memory_facts WHERE id = ?", (fact_id,))
        return self._public_fact(row or {"id": fact_id, "dot_id": dot_id, "category": category, "content": text, "pinned": pinned})

    def update_fact(
        self,
        dot_id: str,
        fact_id: str,
        *,
        content: str | None = None,
        category: str | None = None,
        pinned: bool | None = None,
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        row = self._owned_fact(dot_id, fact_id, tenant)
        new_content = redact_secrets(content).strip() if content is not None else row["content"]
        new_category = category if category in CATEGORIES else row["category"]
        new_pinned = bool(row["pinned"]) if pinned is None else bool(pinned)
        blob = row.get("embedding_json")
        if content is not None:
            embedding = self._embed_sync(new_content)
            blob = json.dumps(embedding) if embedding else blob
        now = _now()
        if self._pg:
            self._run(
                """
                UPDATE dot_memory_facts
                SET content = %s, category = %s, pinned = %s, embedding_json = %s, updated_at = now()
                WHERE id = %s AND dot_id = %s
                """,
                (new_content, new_category, new_pinned, blob, str(fact_id), str(dot_id)),
            )
            updated = self._row("SELECT * FROM dot_memory_facts WHERE id = %s", (str(fact_id),))
        else:
            self._run(
                """
                UPDATE dot_memory_facts
                SET content = ?, category = ?, pinned = ?, embedding_json = ?, updated_at = ?
                WHERE id = ? AND dot_id = ?
                """,
                (new_content, new_category, 1 if new_pinned else 0, blob, now, str(fact_id), str(dot_id)),
            )
            updated = self._row("SELECT * FROM dot_memory_facts WHERE id = ?", (str(fact_id),))
        return self._public_fact(updated or row)

    def delete_fact(self, dot_id: str, fact_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        self._owned_fact(dot_id, fact_id, tenant)
        self._run(
            f"DELETE FROM dot_memory_facts WHERE id = {self._ph()} AND dot_id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(fact_id), str(dot_id), tenant),
        )
        return {"ok": True, "deleted": True, "id": str(fact_id)}

    def _owned_fact(self, dot_id: str, fact_id: str, tenant: str) -> dict[str, Any]:
        row = self._row(
            f"SELECT * FROM dot_memory_facts WHERE id = {self._ph()} AND tenant_id = {self._ph()}",
            (str(fact_id), tenant),
        )
        if not row or str(row["dot_id"]) != str(dot_id):
            raise DotMemoryError(404, "фактът не е намерен")
        return row

    # ------------------------------------------------------------------ compaction

    def maybe_compact(self, dot_id: str, tenant_id: str | None = None, force: bool = False) -> dict[str, Any]:
        tenant = tenant_id or DEFAULT_TENANT
        try:
            tenant = self._assert_dot(str(dot_id), tenant_id)
        except DotMemoryError:
            return {"ok": False, "compacted": 0}
        pending = self.unsummarized_count(dot_id, tenant)
        if not force and pending <= self.compact_after:
            return {"ok": True, "compacted": 0, "pending": pending}
        return self.compact(dot_id, tenant_id=tenant)

    def compact(self, dot_id: str, tenant_id: str | None = None) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        ph = self._ph()
        flag = "false" if self._pg else "0"
        pending = self._rows(
            f"""
            SELECT * FROM dot_messages
            WHERE dot_id = {ph} AND tenant_id = {ph} AND compacted = {flag}
            ORDER BY seq ASC
            """,
            (str(dot_id), tenant),
        )
        if len(pending) <= self.keep_recent:
            extracted = self._extract_from_rows(dot_id, pending, tenant)
            return {"ok": True, "compacted": 0, "facts": extracted, "pending": len(pending)}
        older = pending[: -self.keep_recent]
        previous = self.list_summaries(dot_id, tenant)
        prior = previous[0]["content"] if previous else ""
        summary_text = self._roll_summary(prior, older)
        covers_until = str(older[-1]["id"])
        covers_count = (previous[0]["covers_count"] if previous else 0) + len(older)
        summary_id = str(uuid4())
        now = _now()
        with self._lock:
            if self._pg:
                self._run(
                    """
                    INSERT INTO dot_memory_summaries (id, dot_id, tenant_id, content, covers_until_id, covers_count, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, now(), now())
                    """,
                    (summary_id, str(dot_id), tenant, summary_text, covers_until, covers_count),
                )
                ids = tuple(str(row["id"]) for row in older)
                if ids:
                    placeholders = ",".join(["%s"] * len(ids))
                    self._run(
                        f"UPDATE dot_messages SET compacted = true WHERE id IN ({placeholders})",
                        ids,
                    )
            else:
                self._run(
                    """
                    INSERT INTO dot_memory_summaries (id, dot_id, tenant_id, content, covers_until_id, covers_count, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (summary_id, str(dot_id), tenant, summary_text, covers_until, covers_count, now, now),
                )
                for row in older:
                    self._run("UPDATE dot_messages SET compacted = 1 WHERE id = ?", (str(row["id"]),))
        facts = self._extract_from_rows(dot_id, older, tenant)
        try:
            from core.dot_activity import record_dot_activity

            record_dot_activity(
                tenant,
                str(dot_id),
                "memory_compact",
                "info",
                "Уплътняване на паметта",
                f"Обобщени {len(older)} по-ранни съобщения.",
                {"summary_id": summary_id, "compacted": len(older), "covers_count": covers_count, "facts": len(facts)},
            )
        except Exception:  # noqa: BLE001
            log.debug("memory compact activity skipped", exc_info=True)
        return {
            "ok": True,
            "compacted": len(older),
            "summary_id": summary_id,
            "facts": facts,
            "covers_count": covers_count,
        }

    def _roll_summary(self, previous: str, rows: list[dict[str, Any]]) -> str:
        lines = ["Обобщение на по-ранния непрекъснат разговор на тази точка:"]
        if previous:
            lines.append(previous.strip())
        for row in rows:
            role = {"user": "човек", "assistant": "точка", "handoff": "предаване", "system": "система"}.get(row["role"], row["role"])
            snippet = re.sub(r"\s+", " ", str(row["content"]))[:220]
            lines.append(f"- {role}: {snippet}")
        text = "\n".join(lines)
        return text[-6000:]

    def _extract_from_rows(self, dot_id: str, rows: list[dict[str, Any]], tenant: str) -> list[dict[str, Any]]:
        stored: list[dict[str, Any]] = []
        for row in rows:
            if row.get("role") not in {"user", "handoff"}:
                continue
            for item in extract_facts(str(row.get("content") or "")):
                try:
                    stored.append(
                        self.add_fact(
                            dot_id,
                            item["content"],
                            item["category"],
                            pinned=False,
                            confidence=item["confidence"],
                            source_message_id=str(row["id"]),
                            source_dot_id=str(row["source_dot_id"]) if row.get("source_dot_id") else None,
                            tenant_id=tenant,
                        )
                    )
                except DotMemoryError:
                    continue
        return stored

    # ------------------------------------------------------------------ search + prompt

    def search(
        self,
        dot_id: str,
        query: str,
        limit: int = 10,
        tenant_id: str | None = None,
        query_vec: list[float] | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        q = (query or "").strip()
        if not q:
            raise DotMemoryError(400, "липсва заявка")
        limit = max(1, min(int(limit or 10), 50))
        facts = self._rows(
            f"SELECT * FROM dot_memory_facts WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()} ORDER BY pinned DESC, updated_at DESC",
            (str(dot_id), tenant),
        )
        messages = self._rows(
            f"SELECT * FROM dot_messages WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()} ORDER BY seq ASC",
            (str(dot_id), tenant),
        )
        query_vec = query_vec or self._embed_sync(q)
        ranked_facts = self._rank(q, facts, query_vec, text_key="content")
        ranked_messages = self._rank(q, messages, query_vec, text_key="content")
        results = []
        for score, row in ranked_facts[:limit]:
            results.append({"kind": "fact", "score": round(score, 4), **self._public_fact(row)})
        for score, row in ranked_messages[:limit]:
            results.append({"kind": "message", "score": round(score, 4), **self._public_message(row)})
        results.sort(key=lambda item: item["score"], reverse=True)
        return {"ok": True, "query": q, "results": results[:limit]}

    def recall_facts(self, dot_id: str, query: str, limit: int = RECALL_LIMIT, tenant_id: str | None = None) -> list[dict[str, Any]]:
        tenant = tenant_id or self._tenant_of(str(dot_id))
        raw = self._rows(
            f"SELECT * FROM dot_memory_facts WHERE dot_id = {self._ph()} AND tenant_id = {self._ph()} ORDER BY pinned DESC, updated_at DESC",
            (str(dot_id), tenant),
        )
        facts = [self._public_fact(row) | {"embedding_json": row.get("embedding_json"), "pinned": bool(row.get("pinned"))} for row in raw]
        pinned = [row for row in facts if row.get("pinned")]
        query_vec = self._embed_sync(query)
        ranked = [row for _score, row in self._rank(query, facts, query_vec, text_key="content")]
        seen = {row["id"] for row in pinned}
        merged = [*pinned]
        for row in ranked:
            if row["id"] not in seen:
                merged.append(row)
                seen.add(row["id"])
            if len(merged) >= limit + len(pinned):
                break
        cleaned = []
        for row in merged[: max(limit, len(pinned))]:
            item = dict(row)
            item.pop("embedding_json", None)
            cleaned.append(item)
        return cleaned

    def latest_summary(self, dot_id: str, tenant_id: str | None = None) -> str:
        rows = self.list_summaries(dot_id, tenant_id)
        return rows[0]["content"] if rows else ""

    def build_prompt_context(
        self,
        dot_id: str,
        query: str,
        *,
        system: str = "",
        tenant_id: str | None = None,
        recent_limit: int | None = None,
    ) -> dict[str, Any]:
        tenant = self._assert_dot(str(dot_id), tenant_id)
        agent = self.agents.get_agent(str(dot_id)) if self.agents is not None else None
        instructions = system or str((agent or {}).get("system_prompt") or "")
        facts = self.list_facts(dot_id, tenant)
        pinned = [row for row in facts if row.get("pinned")]
        recalled = [row for row in self.recall_facts(dot_id, query, tenant_id=tenant) if not row.get("pinned")]
        summary = self.latest_summary(dot_id, tenant)
        recent = self.recent_messages(dot_id, recent_limit or self.keep_recent, tenant)
        pinned_block = "\n".join(f"- [{row['category']}] {row['content']}" for row in pinned)
        recalled_block = "\n".join(f"- [{row['category']}|{row['confidence']:.2f}] {row['content']}" for row in recalled)
        recent_block = "\n".join(f"{row['role']}: {row['content']}" for row in recent)
        parts = [
            instructions.strip(),
            f"Закачени факти:\n{pinned_block}" if pinned_block else "",
            f"Припомнени факти:\n{recalled_block}" if recalled_block else "",
            f"Обобщение на по-ранния разговор:\n{summary}" if summary else "",
            f"Последни съобщения:\n{recent_block}" if recent_block else "",
        ]
        prompt = "\n\n".join(part for part in parts if part)
        return {
            "system": instructions,
            "pinned_facts": pinned,
            "recalled_facts": recalled,
            "summary": summary,
            "recent_messages": recent,
            "prompt": prompt,
        }

    def prompt_block(self, dot_id: str, query: str, tenant_id: str | None = None) -> str:
        ctx = self.build_prompt_context(dot_id, query, tenant_id=tenant_id)
        # Live Studio prompts already carry session history and the older memory stack.
        # Infinite memory adds pinned facts and the rolling summary so a new session keeps
        # durable knowledge without repeating every earlier verbatim turn.
        parts = [
            "Непрекъсната памет на тази точка (не изпускай по-ранни решения):",
            f"Закачени факти:\n" + "\n".join(f"- {row['content']}" for row in ctx["pinned_facts"]) if ctx["pinned_facts"] else "",
            f"Обобщение:\n{ctx['summary']}" if ctx["summary"] else "",
        ]
        return "\n\n".join(part for part in parts if part)

    # ------------------------------------------------------------------ handoff

    def handoff(
        self,
        from_dot_id: str,
        to_dot_id: str,
        content: str,
        *,
        facts: list[dict[str, Any]] | None = None,
        share_facts: bool = True,
        tenant_id: str | None = None,
    ) -> dict[str, Any]:
        if str(from_dot_id) == str(to_dot_id):
            raise DotMemoryError(400, "точката не може да предаде памет на себе си")
        tenant = self._assert_dot(str(to_dot_id), tenant_id)
        self._assert_dot(str(from_dot_id), tenant)
        text = redact_secrets(content)
        recorded = self.append_message(
            to_dot_id,
            "handoff",
            f"Предаване от {from_dot_id}: {text}",
            source_dot_id=str(from_dot_id),
            tenant_id=tenant,
        )
        stored_facts: list[dict[str, Any]] = []
        if share_facts:
            incoming = list(facts or [])
            if not incoming:
                incoming = extract_facts(text) or [{"content": text, "category": "task_context", "confidence": 0.75}]
            for item in incoming:
                stored_facts.append(
                    self.add_fact(
                        to_dot_id,
                        str(item.get("content") or ""),
                        str(item.get("category") or "task_context"),
                        pinned=bool(item.get("pinned")),
                        confidence=float(item.get("confidence") or 0.8),
                        source_message_id=recorded["id"],
                        source_dot_id=str(from_dot_id),
                        tenant_id=tenant,
                    )
                )
        self.append_message(
            from_dot_id,
            "handoff",
            f"Изпратено към {to_dot_id}: {text}",
            source_dot_id=str(to_dot_id),
            tenant_id=tenant,
            compact=False,
        )
        try:
            from core.dot_activity import record_dot_activity

            snippet = text[:240]
            record_dot_activity(
                tenant,
                str(from_dot_id),
                "handoff_out",
                "info",
                "Предаване към друга точка",
                snippet,
                {"from_dot_id": str(from_dot_id), "to_dot_id": str(to_dot_id), "facts": len(stored_facts)},
            )
            record_dot_activity(
                tenant,
                str(to_dot_id),
                "handoff_in",
                "info",
                "Получено предаване",
                snippet,
                {"from_dot_id": str(from_dot_id), "to_dot_id": str(to_dot_id), "facts": len(stored_facts)},
            )
        except Exception:  # noqa: BLE001
            log.debug("handoff activity skipped", exc_info=True)
        return {"ok": True, "message": recorded, "facts": stored_facts, "from_dot_id": str(from_dot_id), "to_dot_id": str(to_dot_id)}

    # ------------------------------------------------------------------ ranking

    def _rank(
        self,
        query: str,
        rows: list[dict[str, Any]],
        query_vec: list[float] | None,
        text_key: str,
    ) -> list[tuple[float, dict[str, Any]]]:
        if not rows:
            return []
        docs = [stems(str(row.get(text_key) or "")) for row in rows]
        query_terms = stems(query)
        df: dict[str, int] = {}
        for doc in docs:
            for term in doc:
                df[term] = df.get(term, 0) + 1
        avgdl = sum(len(doc) for doc in docs) / max(len(docs), 1)
        scored: list[tuple[float, dict[str, Any]]] = []
        total = len(rows)
        for index, row in enumerate(rows):
            bm25 = _bm25(query_terms, docs[index], df, total, avgdl)
            vector = 0.0
            blob = row.get("embedding_json")
            if query_vec:
                try:
                    other = json.loads(blob) if isinstance(blob, str) and blob else blob
                    if not other:
                        other = _hash_embed(str(row.get(text_key) or ""))
                    vector = _cosine(query_vec, other)
                except (TypeError, ValueError, json.JSONDecodeError):
                    vector = 0.0
            recency = (index + 1) / total
            pin = 0.25 if row.get("pinned") else 0.0
            score = 0.55 * bm25 + 0.25 * max(vector, 0.0) + 0.15 * recency + pin
            if score > 0 or query.lower() in str(row.get(text_key) or "").lower():
                scored.append((score if score > 0 else 0.05, row))
        scored.sort(key=lambda item: item[0], reverse=True)
        return scored

    def _embed_sync(self, text: str) -> list[float] | None:
        if not text:
            return None
        embed = getattr(self.embeddings, "embed", None) if self.embeddings is not None else None
        if embed is None:
            return _hash_embed(text)
        try:
            import asyncio
            import inspect

            result = embed(text)
            if inspect.isawaitable(result):
                try:
                    asyncio.get_running_loop()
                except RuntimeError:
                    result = asyncio.run(result)
                else:
                    result.close()
                    return _hash_embed(text)
            if isinstance(result, list) and result:
                return [float(value) for value in result]
        except Exception:  # noqa: BLE001 - keyword search still works without a vector
            return _hash_embed(text)
        return _hash_embed(text)


def extract_facts(text: str) -> list[dict[str, Any]]:
    """Durable facts from one utterance. Heuristic so compaction works without a paid model."""
    clean = redact_secrets(text or "").strip()
    if not clean or "[премахнато]" in clean and len(stems(clean)) <= 2:
        return []
    found: list[dict[str, Any]] = []

    def add(category: str, content: str, confidence: float) -> None:
        value = redact_secrets(content).strip(" .;,-")
        if len(value) < 4:
            return
        if any(item["content"].lower() == value.lower() for item in found):
            return
        found.append({"category": category, "content": value, "confidence": confidence})

    if match := _REMEMBER.search(clean):
        add("fact", match.group(1), 0.95)
    if match := _PREFER.search(clean):
        add("preference", match.group(1), 0.9)
    if match := _DECIDE.search(clean):
        add("decision", match.group(1), 0.9)
    if match := _PERSON.search(clean):
        add("person", match.group(0), 0.85)
    if match := _LIVE.search(clean):
        add("fact", match.group(0), 0.88)
    if match := _TASK.search(clean):
        add("task_context", match.group(1), 0.8)
    if not found and len(clean) >= 24 and not clean.endswith("?"):
        add("fact", clean[:240], 0.55)
    return found


def _bm25(query: set[str], doc: set[str], df: dict[str, int], n_docs: int, avgdl: float, k1: float = 1.2, b: float = 0.75) -> float:
    if not query or not doc:
        return 0.0
    score = 0.0
    dl = max(len(doc), 1)
    for term in query:
        if term not in doc:
            continue
        freq = 1.0
        denom_df = df.get(term, 0) or 1
        idf = math.log(1 + (n_docs - denom_df + 0.5) / (denom_df + 0.5))
        score += idf * (freq * (k1 + 1)) / (freq + k1 * (1 - b + b * dl / max(avgdl, 1.0)))
    return score


def _hash_embed(text: str, dim: int = 32) -> list[float]:
    """Tiny local vector so hybrid ranking still works when the embedding model is busy."""
    vector = [0.0] * dim
    for token in stems(text) or {text.lower()}:
        vector[hash(token) % dim] += 1.0
    norm = math.sqrt(sum(value * value for value in vector)) or 1.0
    return [value / norm for value in vector]


def _cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return dot / (na * nb)
