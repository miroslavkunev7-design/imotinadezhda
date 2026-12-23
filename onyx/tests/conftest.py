from __future__ import annotations

import json
import math
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import bcrypt
import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.errors import UniqueViolation

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.app import create_app
from core.config import Settings
from core.db import Database
from core.memory.manager import MemoryManager
from core.textmatch import stems
from core.computer.session import ComputerRuntime, FakeDriver
from core.voice.stt import SpeechToText, safe_audio_filename
from core.voice.tts import TextToSpeech, silent_wav
from fake_surfaces import FakeSurfaces

TEST_PASSWORD = "studio-secret"
TEST_PASSWORD_HASH = bcrypt.hashpw(TEST_PASSWORD.encode("utf-8"), bcrypt.gensalt(rounds=4)).decode("utf-8")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return dot / (na * nb)


def _starts(text: str, term: str) -> bool:
    """Same as word_queries and word_patterns: a stem matches the start of a word, a number only itself."""
    words = re.findall(r"\w+", text.lower())
    return term in words if term.isdigit() else any(word.startswith(term) for word in words)


class FakeDatabase(FakeSurfaces):
    """The tables in memory. Every search filters as the SQL in core/db.py and core/memory/tables.py does."""

    def __init__(self) -> None:
        self.sessions: dict[UUID, dict[str, Any]] = {}
        self.messages: list[dict[str, Any]] = []
        self.memories: list[dict[str, Any]] = []
        self.preferences: list[dict[str, Any]] = []
        self.projects: list[dict[str, Any]] = []
        self.project_files: list[dict[str, Any]] = []
        self.project_chunks: list[dict[str, Any]] = []
        self.decisions: list[dict[str, Any]] = []
        self.tool_audit: list[dict[str, Any]] = []
        self.private_agents: set[str] = set()
        self.opened = False

    def open(self) -> None:
        self.opened = True

    def close(self) -> None:
        self.opened = False

    def ping(self) -> bool:
        return True

    def apply_migrations(self) -> list[str]:
        return ["001_init.sql"]

    def create_session(
        self,
        title: str | None = None,
        mode: str = "ops",
        agent_id: Any = None,
        project_id: Any = None,
    ) -> dict[str, Any]:
        row = {
            "id": uuid4(),
            "title": title,
            "mode": mode,
            "agent_id": agent_id,
            "project_id": project_id,
            "created_at": _now(),
            "updated_at": _now(),
        }
        self.sessions[row["id"]] = row
        return row

    def get_session(self, session_id: UUID) -> dict[str, Any] | None:
        return self.sessions.get(session_id)

    def add_message(
        self,
        session_id: UUID,
        role: str,
        content: str,
        model_used: str | None = None,
        payload: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        row = {
            "id": uuid4(),
            "session_id": session_id,
            "role": role,
            "content": content,
            "model_used": model_used,
            # През JSON, както в базата: каквото не се записва там, не минава и тук.
            "payload": json.loads(json.dumps(payload, ensure_ascii=False, default=str)) if payload else None,
            "created_at": _now(),
        }
        self.messages.append(row)
        return row

    def list_messages(self, session_id: UUID, limit: int = 16) -> list[dict[str, Any]]:
        rows = [row for row in self.messages if row["session_id"] == session_id]
        return rows[-limit:]

    def add_memory(
        self,
        category: str,
        content: str,
        importance: int,
        embedding: list[float] | None,
        source_session_id: UUID | None = None,
        agent_id: Any = None,
    ) -> dict[str, Any]:
        row = {
            "id": uuid4(),
            "agent_id": str(agent_id) if agent_id else None,
            "category": category,
            "content": content,
            "importance": importance,
            "embedding": embedding,
            "source_session_id": source_session_id,
            "created_at": _now(),
            "updated_at": _now(),
        }
        self.memories.append(row)
        public = dict(row)
        public.pop("embedding", None)
        return public

    def search_memories(
        self,
        query: str,
        embedding: list[float] | None,
        limit: int = 5,
        agent_id: Any = None,
        isolated: bool = False,
    ) -> list[dict[str, Any]]:
        words = stems(query)
        scored: list[dict[str, Any]] = []
        for item in self._visible(agent_id, isolated):
            near = cosine(embedding, item["embedding"]) if embedding is not None and item.get("embedding") else None
            hits = sum(_starts(item["content"], word) for word in words) / max(len(words), 1)
            if near is None and not hits and item["category"] != query.strip().lower():
                continue
            row = {k: v for k, v in item.items() if k != "embedding"}
            row["cosine"] = near or 0.0
            row["score"] = 0.70 * (0.7 * hits if near is None else near) + 0.20 * (item["importance"] / 5.0) + 0.10 * bool(hits)
            scored.append(row)
        scored.sort(key=lambda row: row["score"], reverse=True)
        return scored[:limit]

    def _pool(self, rows: list[dict[str, Any]], agent_id: Any, isolated: bool) -> list[dict[str, Any]]:
        """Same rule as pool_scope in core/memory/tables.py."""
        if agent_id and isolated:
            return [row for row in rows if row.get("agent_id") == str(agent_id)]
        return [row for row in rows if row.get("agent_id") not in self.private_agents]

    def upsert_preference(self, key: str, value: str, agent_id: Any = None, isolated: bool = False) -> dict[str, Any]:
        self.delete_preference(key, agent_id, isolated)
        row = {"id": uuid4(), "agent_id": str(agent_id) if agent_id else None, "key": key, "value": value, "updated_at": _now()}
        self.preferences.append(row)
        return dict(row)

    def list_preferences(self, agent_id: Any = None, isolated: bool = False) -> list[dict[str, Any]]:
        return sorted((dict(row) for row in self._pool(self.preferences, agent_id, isolated)), key=lambda row: row["key"])

    def delete_preference(self, key: str, agent_id: Any = None, isolated: bool = False) -> bool:
        gone = [row for row in self._pool(self.preferences, agent_id, isolated) if row["key"] == key]
        self.preferences = [row for row in self.preferences if row not in gone]
        return bool(gone)

    def upsert_project(
        self,
        name: str,
        status: str | None = None,
        summary: str | None = None,
        next_steps: str | None = None,
        agent_id: Any = None,
        isolated: bool = False,
        instructions: str | None = None,
    ) -> dict[str, Any]:
        given = {"status": status, "summary": summary, "next_steps": next_steps, "instructions": instructions}
        given = {key: value for key, value in given.items() if value is not None}
        found = next((row for row in self._pool(self.projects, agent_id, isolated) if row["name"].lower() == name.lower()), None)
        if found:
            found.update(given, updated_at=_now())
            return dict(found)
        row = {
            "id": uuid4(), "agent_id": str(agent_id) if agent_id else None, "name": name, "status": "active", "summary": None,
            "next_steps": None, "instructions": None, "created_at": _now(), "updated_at": _now(), **given,
        }
        self.projects.append(row)
        return dict(row)

    def list_projects(self, agent_id: Any = None, isolated: bool = False) -> list[dict[str, Any]]:
        rows = sorted(self._pool(self.projects, agent_id, isolated), key=lambda row: row["updated_at"], reverse=True)
        return [
            {
                **row,
                "files": sum(item["project_id"] == row["id"] for item in self.project_files),
                "sessions": sum(str(item.get("project_id")) == str(row["id"]) for item in self.sessions.values()),
            }
            for row in rows
        ]

    def get_project(self, project_id: Any, agent_id: Any = None, isolated: bool = False) -> dict[str, Any] | None:
        return next((dict(row) for row in self._pool(self.projects, agent_id, isolated) if str(row["id"]) == str(project_id)), None)

    def update_project(self, project_id: Any, patch: dict[str, Any]) -> dict[str, Any] | None:
        row = next((row for row in self.projects if str(row["id"]) == str(project_id)), None)
        if not row:
            return None
        if any(other is not row and (other["agent_id"], other["name"]) == (row["agent_id"], patch.get("name")) for other in self.projects):
            raise UniqueViolation("projects_agent_name_idx")
        row.update({key: patch[key] for key in ("name", "status", "summary", "next_steps", "instructions") if key in patch}, updated_at=_now())
        return dict(row)

    def delete_project(self, project_id: Any) -> bool:
        before = len(self.projects)
        self.projects = [row for row in self.projects if str(row["id"]) != str(project_id)]
        self.project_files = [row for row in self.project_files if str(row["project_id"]) != str(project_id)]
        self.project_chunks = [row for row in self.project_chunks if str(row["project_id"]) != str(project_id)]
        for row in (*self.sessions.values(), *self.decisions):
            if str(row.get("project_id")) == str(project_id):
                row["project_id"] = None
        return len(self.projects) < before

    def add_decision(
        self, topic: str, decision: str, rationale: str | None = None, agent_id: Any = None, project_id: Any = None
    ) -> dict[str, Any]:
        row = {
            "id": uuid4(), "agent_id": str(agent_id) if agent_id else None, "project_id": project_id, "topic": topic,
            "decision": decision, "rationale": rationale, "created_at": _now(),
        }
        self.decisions.append(row)
        return dict(row)

    def list_decisions(
        self, limit: int = 50, agent_id: Any = None, isolated: bool = False, project_id: Any = None, terms: list[str] | None = None
    ) -> list[dict[str, Any]]:
        rows = []
        for row in self._pool(self.decisions, agent_id, isolated):
            text = " ".join(str(row[key]) for key in ("topic", "decision", "rationale") if row[key])
            hits = sum(_starts(text, term) for term in terms or [])
            if (project_id is None or str(row["project_id"]) == str(project_id)) and (hits or terms is None):
                rows.append({**row, "hits": hits})
        return sorted(rows, key=lambda row: (row["hits"], row["created_at"]), reverse=True)[:limit]

    def delete_decision(self, decision_id: Any, agent_id: Any = None, isolated: bool = False) -> bool:
        gone = [row for row in self._pool(self.decisions, agent_id, isolated) if str(row["id"]) == str(decision_id)]
        self.decisions = [row for row in self.decisions if row not in gone]
        return bool(gone)

    def list_project_files(self, project_id: Any) -> list[dict[str, Any]]:
        return [dict(row) for row in self.project_files if str(row["project_id"]) == str(project_id)]

    def list_unread_files(self) -> list[dict[str, Any]]:
        owners = {str(row["id"]): row["agent_id"] for row in self.projects}
        return [{**row, "agent_id": owners[str(row["project_id"])]} for row in self.project_files if row["state"] == "reading"]

    def add_project_file(self, project_id: Any, path: str, title: str) -> dict[str, Any]:
        row = next((row for row in self.project_files if str(row["project_id"]) == str(project_id) and row["path"] == path), None)
        if not row:
            row = {"id": uuid4(), "project_id": project_id, "path": path, "stamp": None, "added_at": _now()}
            self.project_files.append(row)
        row.update(title=title, state="reading", note=None)
        return dict(row)

    def set_project_file(self, file_id: Any, state: str, note: str | None = None, stamp: str | None = None) -> None:
        for row in self.project_files:
            if str(row["id"]) == str(file_id):
                row.update(state=state, note=note, stamp=stamp)

    def delete_project_file(self, project_id: Any, file_id: Any) -> bool:
        gone = [row for row in self.project_files if (str(row["id"]), str(row["project_id"])) == (str(file_id), str(project_id))]
        self.project_files = [row for row in self.project_files if row not in gone]
        if gone:
            self.project_chunks = [row for row in self.project_chunks if str(row["file_id"]) != str(file_id)]
        return bool(gone)

    def save_project_chunks(self, file_id: Any, project_id: Any, texts: list[str]) -> None:
        self.project_chunks = [row for row in self.project_chunks if str(row["file_id"]) != str(file_id)]
        if any(str(row["id"]) == str(file_id) for row in self.project_files):
            self.project_chunks += [
                {"id": uuid4(), "file_id": file_id, "project_id": project_id, "position": at, "content": text, "embedding": None}
                for at, text in enumerate(texts, 1)
            ]

    def list_chunks_without_vector(self, limit: int = 100, file_id: Any = None) -> list[dict[str, Any]]:
        rows = [row for row in self.project_chunks if row["embedding"] is None and (file_id is None or str(row["file_id"]) == str(file_id))]
        return [{"id": row["id"], "content": row["content"]} for row in rows][:limit]

    def search_project_chunks(
        self, project_id: Any, terms: list[str], embedding: list[float] | None, limit: int = 4
    ) -> list[dict[str, Any]]:
        titles = {str(row["id"]): row["title"] for row in self.project_files}
        rows = []
        for row in self.project_chunks:
            if str(row["project_id"]) != str(project_id):
                continue
            near = cosine(embedding, row["embedding"]) if embedding is not None and row["embedding"] else 0.0
            words = sum(_starts(row["content"], term) for term in terms) / max(len(terms), 1)
            if near > 0.4 or words:
                rows.append({**row, "title": titles[str(row["file_id"])], "cosine": near, "words": words})
        rows.sort(key=lambda row: (-(0.7 * row["cosine"] + 0.5 * row["words"]), row["position"]))
        return rows[:limit]

    def set_session_project(self, session_id: Any, project_id: Any) -> None:
        self.sessions[session_id]["project_id"] = project_id

    def get_session_summary(self, session_id: Any) -> dict[str, Any]:
        row = self.sessions.get(session_id) or {}
        return {"summary": row.get("summary") or "", "count": row.get("summary_count") or 0}

    def set_session_summary(self, session_id: Any, summary: str, count: int) -> None:
        self.sessions[session_id].update(summary=summary, summary_count=count)

    def search_messages(
        self,
        query: str,
        embedding: list[float] | None = None,
        agent_id: Any = None,
        include_unowned: bool = False,
        exclude_session_id: Any = None,
        limit: int = 10,
        terms: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        phrase = query.strip().lower()
        rows = []
        for at, item in enumerate(self.messages):
            session = self.sessions.get(item["session_id"])
            if not session or item["role"] not in {"user", "assistant"} or str(item["session_id"]) == str(exclude_session_id):
                continue
            if str(session.get("agent_id")) != str(agent_id) and not (include_unowned and session.get("agent_id") is None):
                continue
            hits = sum(_starts(item["content"], term) for term in terms or [])
            whole = len(phrase) > 2 and phrase in item["content"].lower()
            near = cosine(embedding, item["embedding"]) if embedding is not None and item.get("embedding") else 0.0
            if not (hits or whole or near > 0.55):
                continue
            same = [row for row in self.messages if row["session_id"] == item["session_id"]]
            place = same.index(item)
            around = same[place + 1 :] if item["role"] == "user" else same[:place][::-1]
            wanted = "assistant" if item["role"] == "user" else "user"
            other = next((row["content"] for row in around if row["role"] == wanted), None)
            rows.append(
                {key: item[key] for key in ("id", "session_id", "role", "content", "created_at")}
                | {"title": session.get("title"), "hits": hits, "whole": whole, "cosine": near, "other": other, "_at": at}
            )
        rows.sort(key=lambda row: (row["whole"], row["hits"] + 2 * row["cosine"], row["_at"]), reverse=True)
        return rows[:limit]

    def list_without_vector(self, table: str, limit: int = 200) -> list[dict[str, Any]]:
        if table == "project_chunks":
            return self.list_chunks_without_vector(limit)
        rows = self.memories if table == "memories" else [row for row in self.messages if row["role"] == "assistant"]
        return [{"id": row["id"], "content": row["content"]} for row in rows if row.get("embedding") is None][:limit]

    def set_vector(self, table: str, row_id: Any, embedding: list[float]) -> None:
        for row in {"memories": self.memories, "messages": self.messages, "project_chunks": self.project_chunks}[table]:
            if str(row["id"]) == str(row_id):
                row["embedding"] = embedding

    def add_tool_audit(
        self,
        tool_name: str,
        arguments: dict[str, Any],
        ok: bool,
        result_preview: str | None = None,
        error: str | None = None,
        agent_id: str | None = None,
    ) -> None:
        self.tool_audit.append(
            {
                "agent_id": agent_id,
                "tool_name": tool_name,
                "arguments": arguments,
                "ok": ok,
                "result_preview": result_preview,
                "error": error,
            }
        )

    def _visible(self, agent_id: Any, isolated: bool) -> list[dict[str, Any]]:
        """Same rule as _memory_scope in core/db.py. private_agents plays the role of agents.memory_scope."""
        if agent_id and isolated:
            return [
                item
                for item in self.memories
                if item.get("agent_id") == str(agent_id)
                or (item.get("agent_id") is None and item["category"] == "domain_expert")
            ]
        return [item for item in self.memories if item.get("agent_id") not in self.private_agents]

    def get_memory(self, memory_id: Any) -> dict[str, Any] | None:
        return next((item for item in self.memories if str(item["id"]) == str(memory_id)), None)

    def list_own_memories(self, agent_id: Any, limit: int | None = None) -> list[dict[str, Any]]:
        return [item for item in self.memories if item.get("agent_id") == str(agent_id)][:limit]

    def list_sessions(
        self, agent_id: Any, include_unowned: bool = False, limit: int = 50, project_id: Any = None
    ) -> list[dict[str, Any]]:
        rows = [
            {**row, "messages": sum(item["session_id"] == row["id"] for item in self.messages)}
            for row in self.sessions.values()
            if (str(row.get("agent_id")) == str(agent_id) or (include_unowned and row.get("agent_id") is None))
            and (project_id is None or str(row.get("project_id")) == str(project_id))
        ]
        return sorted(rows, key=lambda row: row["updated_at"], reverse=True)[:limit]

    def count_messages(self, session_id: UUID) -> int:
        return sum(item["session_id"] == session_id for item in self.messages)

    def set_session_title(self, session_id: UUID, title: str) -> None:
        self.sessions[session_id]["title"] = title

    def get_session_params(self, session_id: UUID) -> dict[str, Any]:
        return dict(self.sessions[session_id].get("params") or {}) if session_id in self.sessions else {}

    def set_session_params(self, session_id: UUID, params: dict[str, Any]) -> None:
        self.sessions[session_id]["params"] = dict(params)

    def delete_session(self, session_id: UUID) -> bool:
        self.messages = [item for item in self.messages if item["session_id"] != session_id]
        return self.sessions.pop(session_id, None) is not None

    def list_memories(self, limit: int = 50, agent_id: Any = None, isolated: bool = False) -> list[dict[str, Any]]:
        rows = []
        for item in self._visible(agent_id, isolated)[:limit]:
            rows.append({k: v for k, v in item.items() if k != "embedding"})
        return rows

    def list_recent_messages(self, since: Any) -> list[dict[str, Any]]:
        return [row for row in self.messages if row.get("created_at") and row["created_at"] >= since]

    def list_recent_memories(self, since: Any) -> list[dict[str, Any]]:
        rows = []
        for item in self._visible(None, False):
            stamp = item.get("created_at") or item.get("updated_at")
            if stamp and stamp >= since:
                rows.append(dict(item))
        return rows

    def delete_memory(self, memory_id: Any) -> bool:
        before = len(self.memories)
        self.memories = [item for item in self.memories if str(item.get("id")) != str(memory_id)]
        return len(self.memories) < before


class FakeLLM:
    async def ping(self) -> bool:
        return True

    def __init__(self) -> None:
        self.last_messages: list[dict[str, str]] = []
        self.extract_payload = (
            '{"memories":[{"category":"preference","content":"Миро пие кафе сутрин","importance":4}],'
            '"preferences":[{"key":"language","value":"bg"}],'
            '"projects":[{"name":"Onyx","status":"active","summary":"локален мозък","next_steps":"преглед"}],'
            '"decisions":[{"topic":"етап","decision":"само Stage 2","rationale":"чака преглед"}]}'
        )

    async def chat(self, messages: list[dict[str, str]], model: str | None = None, stream: bool = False):
        last = messages[-1]["content"] if messages else ""
        blob = "\n".join(item.get("content") or "" for item in messages)
        if "Извлечи само устойчиви факти" in blob:
            return self.extract_payload
        if "Ти четеш параметри от едно съобщение" in blob:
            return '{"about":"other","changed":{},"not_a_parameter":[]}'
        if "нощният консолидатор" in blob or "Сутрешен" in blob:
            self.last_messages = messages
            return (
                '{"summary":"Днес имаше локална работа по Onyx.",'
                '"insights":["Прегледай отворените проекти преди обяд.",'
                '"Запази едно решение от вчерашния разговор."]}'
            )
        self.last_messages = messages
        if "Преведи документа на български" in blob:
            return "Договор за наем\nНаемателят плаща сумата навреме."
        if "Преведи текста" in blob:
            return "Translated locally."
        if "Върни само редактирания текст" in blob:
            return "Edited locally."
        if stream:
            return self.chat_stream(messages, model=model)
        if "PLAN:" in last:
            return "План: уточни целта, дай препоръка, провери рисковете."
        if "ACT:" in last:
            return "Чернова: локален стратегически отговор за Миро."
        if "REFLECT:" in last:
            return "Финал след самопреглед: локален стратегически отговор за Миро."
        used = model or "onyx:core"
        return f"Потвърждавам локално чрез {used}: {last[:80]}"

    async def chat_stream(self, messages: list[dict[str, str]], model: str | None = None):
        yield "Потвърждавам "
        yield "локално."


class FakeEmbeddings:
    async def embed(self, text: str) -> list[float]:
        vector = [0.0] * 1024
        lowered = text.lower()
        if "кафе" in lowered or "сутрешно" in lowered:
            vector[0] = 1.0
        else:
            vector[1] = 1.0
        return vector


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        postgres_password="test-password",
        onyx_api_token="test-token",
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=ROOT / "skills",
        onyx_workspace_dir=tmp_path / "workspace",
        onyx_inbox_dir=tmp_path / "workspace" / "inbox",
        ollama_url="http://127.0.0.1:11434",
        onyx_computer_shots_dir=tmp_path / "computer-shots",
        onyx_fx_cache=tmp_path / "fx-rates.json",
        onyx_fx_live=False,
        onyx_password_hash=TEST_PASSWORD_HASH,
        onyx_jwt_secret="test-jwt-secret",
        onyx_cookie_secure=False,
        livekit_api_key="onyxkey",
        livekit_api_secret="onyxsecret",
        onyx_livekit_url="ws://127.0.0.1:7880",
    )


@pytest.fixture
def fake_db() -> FakeDatabase:
    return FakeDatabase()


@pytest.fixture
def pg_db(tmp_path: Path):
    """The real Database in an empty database of its own.

    ONYX_TEST_PG=postgresql://postgres@127.0.0.1:5432 names a server with pgvector where a test may create one.
    """
    server = os.environ.get("ONYX_TEST_PG", "").rstrip("/")
    if not server:
        pytest.skip("няма Postgres за проба (ONYX_TEST_PG)")
    name = f"onyx_test_{uuid4().hex[:10]}"
    with psycopg.connect(f"{server}/postgres", autocommit=True) as conn:
        conn.execute(f"CREATE DATABASE {name}")
    parts = psycopg.conninfo.conninfo_to_dict(server)
    db = Database(
        Settings(
            postgres_user=str(parts.get("user") or "postgres"),
            postgres_password=str(parts.get("password") or ""),
            postgres_host=str(parts.get("host") or "127.0.0.1"),
            postgres_port=int(parts.get("port") or 5432),
            postgres_db=name,
        )
    )
    try:
        db.open()
        db.apply_migrations()
        yield db
    finally:
        db.close()
        with psycopg.connect(f"{server}/postgres", autocommit=True) as conn:
            conn.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")


@pytest.fixture
def client(settings: Settings, fake_db: FakeDatabase) -> TestClient:
    with make_client(settings, fake_db, FakeEmbeddings()) as test_client:
        yield test_client


def make_client(settings: Settings, db: Any, embeddings: Any) -> TestClient:
    llm = FakeLLM()
    memory = MemoryManager(settings, db, llm, embeddings)
    stt = SpeechToText(
        settings,
        transcriber=lambda _wav: "здравей от микрофона",
        converter=lambda _settings, source, destination: destination.write_bytes(source.read_bytes()) or destination,
    )
    tts = TextToSpeech(settings, synthesizer=lambda _text: silent_wav())
    computer = ComputerRuntime(settings, driver_factory=FakeDriver)
    app = create_app(
        settings=settings,
        db=db,
        llm=llm,
        embeddings=embeddings,
        memory=memory,
        stt=stt,
        tts=tts,
        computer=computer,
        run_migrations=False,
        start_scheduler=False,
    )
    return TestClient(app)


@pytest.fixture
def auth_header() -> dict[str, str]:
    return {"Authorization": "Bearer test-token"}
