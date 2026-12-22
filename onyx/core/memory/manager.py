"""Store, search, and extract local memories without breaking chat replies."""

from __future__ import annotations

import re
from typing import Any
from uuid import UUID

from core.config import Settings
from core.llm import MATERIAL, OllamaClient, ask_json, parse_json_object
from core.memory.embeddings import EmbeddingClient, EmbeddingError
from core.memory.markdown_sync import sync_markdown
from core.textmatch import evidence_numbers, similar

EXTRACT_PROMPT = """Извлечи само устойчиви факти от последния разговор.
Върни ЕДИН JSON обект без markdown и без обяснения:
{
  "memories": [{"category": "fact|preference|project|ops", "content": "...", "importance": 1}],
  "preferences": [{"key": "...", "value": "..."}],
  "projects": [{"name": "...", "status": "active", "summary": "...", "next_steps": "..."}],
  "decisions": [{"topic": "...", "decision": "...", "rationale": "..."}]
}
Взимай само това, което човекът сам каза за себе си, работата, плановете и решенията си. Не записвай въпроси,
общи знания, твърдения на Onyx и пароли. Ако няма нищо устойчиво, върни празни списъци. Не измисляй факти.
"""
_PERSONAL = re.compile(
    r"\b(?:аз|ми|мен|ме|мой|моя|моят|мое|моето|мои|моите|съм|имам|нямам|искам|обичам|мразя|предпочитам|работя|живея|казвам"
    r"|реших|решихме|запомни|запиши|планирам|планираме|винаги|никога|наш|наша|нашата|нашият|наше|нашето|нашите|нас|ни"
    r"|сме|имаме|правя|правим|купих|купихме|продадох|продадохме|пия|ям|карам|ползвам|ползваме|проект\w*|клиент\w*)\b",
    re.IGNORECASE,
)


def worth_remembering(text: str) -> bool:
    """A greeting or a plain question holds nothing about the person, so the slow extraction is skipped."""
    clean = " ".join((text or "").split())
    if len(clean) > 300:
        return True
    # „Напиши ми“, „кажи ми“ са молби, не са нещо за човека.
    told = re.sub(r"[^.!?\n]*\?|\b\w+[ий]\s+(?:ми|ни)\b", " ", clean)
    statement = _PERSONAL.search(told) or re.search(r"запомни|запиши", clean, re.IGNORECASE)
    return bool(statement) and len(clean.split()) > 2


CATEGORIES = {"fact", "preference", "project", "ops"}
# Измерено с bge-m3 на български: свързаните въпроси са над 0,47, несвързаните под 0,45.
MIN_SIMILARITY = 0.46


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
        agent_id: str | None = None,
        isolated: bool = False,
    ) -> dict[str, Any]:
        vector = await self._safe_embed(content)
        row = self.db.add_memory(
            category=category,
            content=content,
            importance=importance,
            embedding=vector,
            source_session_id=source_session_id,
            agent_id=agent_id,
        )
        if not isolated:
            self.sync_files()
        return row

    async def search(
        self,
        query: str,
        limit: int = 5,
        agent_id: str | None = None,
        isolated: bool = False,
    ) -> list[dict[str, Any]]:
        vector = await self._safe_embed(query)
        return self.db.search_memories(
            query=query, embedding=vector, limit=limit, agent_id=agent_id, isolated=isolated
        )

    async def recall(
        self,
        query: str,
        limit: int = 5,
        agent_id: str | None = None,
        isolated: bool = False,
    ) -> list[dict[str, Any]]:
        """Memories that belong in this answer. Weak matches stay out: they pull the model off the question."""
        rows = await self.search(query, limit=limit * 2, agent_id=agent_id, isolated=isolated)
        kept = [row for row in rows if _belongs(row)]
        return kept[:limit]

    def session_history(self, session_id: UUID) -> list[dict[str, Any]]:
        """The last messages. The window moves in steps, so the model can reuse what it has already read."""
        limit = self.settings.onyx_history_limit
        total = self.db.count_messages(session_id) if hasattr(self.db, "count_messages") else 0
        return self.db.list_messages(session_id, limit=limit + max(0, total - limit) % 8)

    def memory_context(self, memories: list[dict[str, Any]]) -> str:
        if not memories:
            return ""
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
        agent_id: str | None = None,
        isolated: bool = False,
        messages: list[dict[str, str]] | None = None,
        model: str | None = None,
    ) -> dict[str, Any]:
        """Durable facts from one exchange. With the chat messages given, the model continues from what it has
        already read instead of starting over, which on a CPU is the difference between seconds and a minute."""
        if not worth_remembering(user_text):
            return {"ok": True, "stored": 0}
        if messages:
            prompt = [
                *messages,
                {"role": "assistant", "content": assistant_text},
                {"role": "user", "content": f"{MATERIAL} Служебна задача, не е от човека. {EXTRACT_PROMPT}"},
            ]
        else:
            prompt = [
                {"role": "system", "content": EXTRACT_PROMPT},
                {"role": "user", "content": f"Потребител: {user_text}\nOnyx: {assistant_text}"},
            ]
        try:
            parsed = await ask_json(self.llm, prompt, model, num_predict=500)
        except Exception:
            return {"ok": False, "reason": "extract_failed"}
        if not parsed:
            return {"ok": False, "reason": "parse_failed"}

        stored = 0
        try:
            stored += await self._store_extracted(parsed, session_id, agent_id, isolated)
            if not isolated:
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

    async def _known(self, content: str, agent_id: str | None, isolated: bool) -> bool:
        """The same memory is written once, even when every chat repeats it."""
        for row in await self.search(content, limit=3, agent_id=agent_id, isolated=isolated):
            text = str(row.get("content") or "")
            if evidence_numbers(text) == evidence_numbers(content) and similar(text, content) >= 0.85:
                return True
        return False

    async def _store_extracted(
        self,
        payload: dict[str, Any],
        session_id: UUID,
        agent_id: str | None = None,
        isolated: bool = False,
    ) -> int:
        stored = 0
        for item in payload.get("memories") or []:
            if not isinstance(item, dict):
                continue
            content = str(item.get("content") or "").strip()
            if not content:
                continue
            importance = _clamp_importance(item.get("importance", 3))
            category = str(item.get("category") or "fact")
            if category not in CATEGORIES:
                # „domain_expert“ е общ раздел за експертните пакети. Разговор не пише в него.
                category = "fact"
            if await self._known(content, agent_id, isolated):
                continue
            await self.add_memory(
                content=content,
                category=category,
                importance=importance,
                source_session_id=session_id,
                agent_id=agent_id,
                isolated=True,
            )
            stored += 1
        if isolated:
            # Предпочитанията, проектите и решенията са общи таблици. Изолиран агент ги пази като свои спомени.
            for category, text in _as_memories(payload):
                if await self._known(text, agent_id, isolated):
                    continue
                await self.add_memory(
                    content=text,
                    category=category,
                    source_session_id=session_id,
                    agent_id=agent_id,
                    isolated=True,
                )
                stored += 1
            return stored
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


def _belongs(row: dict[str, Any]) -> bool:
    if "cosine" not in row:
        return True
    score = float(row.get("cosine") or 0)
    if score == 0:
        # Без вектор редът е намерен по дума.
        return True
    if row.get("category") == "preference" and int(row.get("importance") or 0) >= 4:
        return score >= 0.3
    return score >= MIN_SIMILARITY


def _as_memories(payload: dict[str, Any]) -> list[tuple[str, str]]:
    rows: list[tuple[str, str]] = []
    for kind, category, keys in (
        ("preferences", "preference", ("key", "value")),
        ("projects", "project", ("name", "summary", "next_steps")),
        ("decisions", "ops", ("topic", "decision", "rationale")),
    ):
        for item in payload.get(kind) or []:
            if isinstance(item, dict):
                parts = [str(item[key]).strip() for key in keys if str(item.get(key) or "").strip()]
                if len(parts) > 1:
                    rows.append((category, f"{parts[0]}: {'; '.join(parts[1:])}"))
    return rows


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
