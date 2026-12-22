from __future__ import annotations

import math
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import bcrypt
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.app import create_app
from core.config import Settings
from core.memory.manager import MemoryManager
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


class FakeDatabase(FakeSurfaces):
    def __init__(self) -> None:
        self.sessions: dict[UUID, dict[str, Any]] = {}
        self.messages: list[dict[str, Any]] = []
        self.memories: list[dict[str, Any]] = []
        self.preferences: dict[str, dict[str, Any]] = {}
        self.projects: dict[str, dict[str, Any]] = {}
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
    ) -> dict[str, Any]:
        row = {
            "id": uuid4(),
            "title": title,
            "mode": mode,
            "agent_id": agent_id,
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
    ) -> dict[str, Any]:
        row = {
            "id": uuid4(),
            "session_id": session_id,
            "role": role,
            "content": content,
            "model_used": model_used,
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
        scored: list[dict[str, Any]] = []
        query_l = query.lower()
        for item in self._visible(agent_id, isolated):
            cosine_score = 0.0
            if embedding is not None and item.get("embedding"):
                cosine_score = cosine(embedding, item["embedding"])
            keyword = 1.0 if query_l in item["content"].lower() else 0.0
            # crude synonym boost used by tests
            if "кафе" in item["content"].lower() and "кафе" in query_l:
                keyword = 1.0
            if "кафе" in item["content"].lower() and "сутрешно" in query_l:
                cosine_score = max(cosine_score, 0.91)
            score = 0.70 * cosine_score + 0.20 * (item["importance"] / 5.0) + 0.10 * keyword
            row = {k: v for k, v in item.items() if k != "embedding"}
            row["cosine"] = cosine_score
            row["score"] = score
            scored.append(row)
        scored.sort(key=lambda row: row["score"], reverse=True)
        return scored[:limit]

    def upsert_preference(self, key: str, value: str) -> None:
        self.preferences[key] = {"key": key, "value": value, "updated_at": _now()}

    def list_preferences(self) -> list[dict[str, Any]]:
        return list(self.preferences.values())

    def upsert_project(
        self,
        name: str,
        status: str = "active",
        summary: str | None = None,
        next_steps: str | None = None,
    ) -> None:
        self.projects[name] = {
            "id": uuid4(),
            "name": name,
            "status": status,
            "summary": summary,
            "next_steps": next_steps,
            "updated_at": _now(),
        }

    def list_projects(self) -> list[dict[str, Any]]:
        return list(self.projects.values())

    def add_decision(self, topic: str, decision: str, rationale: str | None = None) -> None:
        self.decisions.append(
            {
                "id": uuid4(),
                "topic": topic,
                "decision": decision,
                "rationale": rationale,
                "created_at": _now(),
            }
        )

    def list_decisions(self, limit: int = 50) -> list[dict[str, Any]]:
        return self.decisions[:limit]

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

    def list_sessions(self, agent_id: Any, include_unowned: bool = False, limit: int = 50) -> list[dict[str, Any]]:
        rows = [
            {**row, "messages": sum(item["session_id"] == row["id"] for item in self.messages)}
            for row in self.sessions.values()
            if str(row.get("agent_id")) == str(agent_id) or (include_unowned and row.get("agent_id") is None)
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
        for item in self.memories:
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
def client(settings: Settings, fake_db: FakeDatabase) -> TestClient:
    llm = FakeLLM()
    embeddings = FakeEmbeddings()
    memory = MemoryManager(settings, fake_db, llm, embeddings)
    stt = SpeechToText(
        settings,
        transcriber=lambda _wav: "здравей от микрофона",
        converter=lambda _settings, source, destination: destination.write_bytes(source.read_bytes()) or destination,
    )
    tts = TextToSpeech(settings, synthesizer=lambda _text: silent_wav())
    computer = ComputerRuntime(settings, driver_factory=FakeDriver)
    app = create_app(
        settings=settings,
        db=fake_db,
        llm=llm,
        embeddings=embeddings,
        memory=memory,
        stt=stt,
        tts=tts,
        computer=computer,
        run_migrations=False,
        start_scheduler=False,
    )
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def auth_header() -> dict[str, str]:
    return {"Authorization": "Bearer test-token"}
