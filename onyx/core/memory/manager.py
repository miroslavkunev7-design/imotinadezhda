"""Store, search, and extract local memories without breaking chat replies."""

from __future__ import annotations

import json
import re
from typing import Any
from uuid import UUID

from core.config import Settings
from core.llm import OllamaClient
from core.memory.embeddings import EmbeddingClient, EmbeddingError
from core.memory.markdown_sync import sync_markdown

EXTRACT_PROMPT = """Извлечи само устойчиви факти от последния разговор.
Върни ЕДИН JSON обект без markdown и без обяснения:
{
  "memories": [{"category": "fact|preference|project|ops", "content": "...", "importance": 1}],
  "preferences": [{"key": "...", "value": "..."}],
  "projects": [{"name": "...", "status": "active", "summary": "...", "next_steps": "..."}],
  "decisions": [{"topic": "...", "decision": "...", "rationale": "..."}]
}
Ако няма нищо устойчиво, върни празни списъци. Не измисляй факти.
"""


def parse_json_object(text: str) -> dict[str, Any] | None:
    if not text or not str(text).strip():
        return None
    raw = str(text).strip()
    candidates = [raw]
    fenced = re.findall(r"```(?:json)?\s*(\{.*?\})\s*```", raw, flags=re.DOTALL)
    candidates.extend(fenced)
    start = raw.find("{")
    end = raw.rfind("}")
    if start != -1 and end > start:
        candidates.append(raw[start : end + 1])
    for candidate in candidates:
        try:
            data = json.loads(candidate)
        except json.JSONDecodeError:
            continue
        if isinstance(data, dict):
            return data
    return None


class MemoryManager:
    def __init__(
        self,
        settings: Settings,
        db: Any,
        llm: OllamaClient,
        embeddings: EmbeddingClient,
    ) -> None:
        self.settings = settings
        self.db = db
        self.llm = llm
        self.embeddings = embeddings

    async def add_memory(
        self,
        content: str,
        category: str = "fact",
        importance: int = 3,
        source_session_id: UUID | None = None,
    ) -> dict[str, Any]:
        vector = await self._safe_embed(content)
        row = self.db.add_memory(
            category=category,
            content=content,
            importance=importance,
            embedding=vector,
            source_session_id=source_session_id,
        )
        self.sync_files()
        return row

    async def search(self, query: str, limit: int = 5) -> list[dict[str, Any]]:
        vector = await self._safe_embed(query)
        return self.db.search_memories(query=query, embedding=vector, limit=limit)

    def session_history(self, session_id: UUID) -> list[dict[str, Any]]:
        return self.db.list_messages(session_id, limit=self.settings.onyx_history_limit)

    def memory_context(self, memories: list[dict[str, Any]]) -> str:
        if not memories:
            return "Няма намерени релевантни спомени."
        lines = []
        for item in memories:
            lines.append(
                f"- [{item.get('category')}|важност {item.get('importance')}] {item.get('content')}"
            )
        return "\n".join(lines)

    async def extract_after_chat(
        self,
        session_id: UUID,
        user_text: str,
        assistant_text: str,
    ) -> dict[str, Any]:
        try:
            raw = await self.llm.chat(
                [
                    {"role": "system", "content": EXTRACT_PROMPT},
                    {
                        "role": "user",
                        "content": f"Потребител: {user_text}\nOnyx: {assistant_text}",
                    },
                ],
                stream=False,
            )
        except Exception:
            return {"ok": False, "reason": "extract_failed"}

        parsed = parse_json_object(str(raw))
        if not parsed:
            return {"ok": False, "reason": "parse_failed"}

        stored = 0
        try:
            stored += await self._store_extracted(parsed, session_id)
            self.sync_files()
        except Exception:
            return {"ok": False, "reason": "store_failed", "stored": stored}
        return {"ok": True, "stored": stored}

    def sync_files(self) -> dict[str, str]:
        return sync_markdown(
            memory_dir=self.settings.onyx_memory_dir,
            preferences=self.db.list_preferences(),
            memories=self.db.list_memories(),
            projects=self.db.list_projects(),
            decisions=self.db.list_decisions(),
        )

    async def _safe_embed(self, text: str) -> list[float] | None:
        try:
            return await self.embeddings.embed(text)
        except (EmbeddingError, Exception):
            return None

    async def _store_extracted(self, payload: dict[str, Any], session_id: UUID) -> int:
        stored = 0
        for item in payload.get("memories") or []:
            if not isinstance(item, dict):
                continue
            content = str(item.get("content") or "").strip()
            if not content:
                continue
            importance = _clamp_importance(item.get("importance", 3))
            category = str(item.get("category") or "fact")
            await self.add_memory(
                content=content,
                category=category,
                importance=importance,
                source_session_id=session_id,
            )
            stored += 1
        for item in payload.get("preferences") or []:
            if not isinstance(item, dict):
                continue
            key = str(item.get("key") or "").strip()
            value = str(item.get("value") or "").strip()
            if key and value:
                self.db.upsert_preference(key, value)
                stored += 1
        for item in payload.get("projects") or []:
            if not isinstance(item, dict):
                continue
            name = str(item.get("name") or "").strip()
            if not name:
                continue
            self.db.upsert_project(
                name=name,
                status=str(item.get("status") or "active"),
                summary=_optional_str(item.get("summary")),
                next_steps=_optional_str(item.get("next_steps")),
            )
            stored += 1
        for item in payload.get("decisions") or []:
            if not isinstance(item, dict):
                continue
            topic = str(item.get("topic") or "").strip()
            decision = str(item.get("decision") or "").strip()
            if topic and decision:
                self.db.add_decision(
                    topic=topic,
                    decision=decision,
                    rationale=_optional_str(item.get("rationale")),
                )
                stored += 1
        return stored


def _clamp_importance(value: Any) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        number = 3
    return max(1, min(5, number))


def _optional_str(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None
