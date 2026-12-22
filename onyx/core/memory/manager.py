"""Store, search, and extract local memories without breaking chat replies."""

from __future__ import annotations

import re
from typing import Any
from uuid import UUID

from core.config import Settings
from core.llm import MATERIAL, OllamaClient, ask_json, parse_json_object
from core.memory.embeddings import EmbeddingClient, EmbeddingError
from core.memory.markdown_sync import sync_markdown
from core.textmatch import evidence_numbers, similar, stems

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
    r"|сме|имаме|правя|правим|пия|ям|карам|ползвам|ползваме|проект\w*|клиент\w*|търся|търсим|той|тя|тежа|уча|учим|живеем|строя|строим|взех\w*"
    r"|(?!голям)\w{3,}(?:[ая]ме?|[аяио]х(?:ме)?))\b",
    re.IGNORECASE,
)
_SMALL_TALK = re.compile(
    r"[^,.!?\n]*\b(?:благодар\w*|мерси)\b[^,.!?\n]*|\bимам\s+(?:\w+\s+)?въпрос\w*|\bкак си\b|\b(?:много\s+)?ми\s+помогна\w*"
    # „Не ми хареса, опитай пак.“ е за последния отговор, не за човека.
    r"|\bне\s+ми\s+харес\w+\s*(?=[,.!?]|$)|\bне\s+става\s*(?=[,.!?]|$)"
    r"|\b(?:здравей(?:те)?|здрасти|привет|добро утро|добър ден|добър вечер|лека нощ|ок(?:ей)?|добре|супер|страхотно|чудесно|разбрах|ясно)\b",
    re.IGNORECASE,
)
_ASKS = re.compile(
    r"\?|^\W*(?:а\s+|и\s+|ами\s+)?(?:колко|как(?:ъв|в\w+)|кой|коя|кое|кои|кога|къде|как|защо|дали|има ли|или\s+да)\b|\bли\b", re.IGNORECASE
)
_REQUEST = re.compile(
    r"^\W*(?:(?:моля|сега|а|и|може би|тогава)[\s,]+)*(?:искам да (?:ми|ни|знам|разбера|видя)|(?:напиши|кажи|дай|направи|провери|покажи|обясни"
    r"|преведи|сметни|изчисли|пресметни|намери|потърси|разкажи|препоръчай|посъветвай|състави|създай|измисли|съчини|редактирай|поправи"
    r"|преработи|пренапиши|съкрати|обобщи|сравни|опиши|изброй|отвори|прочети|виж|погледни|продължи|повтори|помогни|подготви|генерирай"
    r"|анализирай|предложи|отговори|резюмирай|опитай|добави|махни|изтрий|промени|подреди|попълни|изпрати|нарисувай|пусни|спри)(?:те)?)\b",
    re.IGNORECASE,
)
_PARTS = re.compile(r",|\s+и\s+(?=(?:колко|как|какво|какъв|каква|какви|кой|коя|кое|кои|кога|къде|защо|дали)\b)", re.IGNORECASE)
_FOR_ME = re.compile(r"\b\w+[ий](?:те)?\s+(?:ми|ни)\b|\bискам\s+да\s+\w+", re.IGNORECASE)


def worth_remembering(text: str) -> bool:
    """Greetings, plain questions and requests hold nothing about the person, so the slow extraction is skipped for them."""
    clean = (text or "").strip()
    if len(clean) > 300 or re.search(r"\b(?:запомни|запиши)", clean, re.IGNORECASE):
        return True
    for sentence in re.split(r"(?<=[.!?…])\s+|\n+", _SMALL_TALK.sub(" ", clean)):
        asks = bool(_ASKS.search(sentence))
        if asks:
            # „Преместихме се във Варна, какви документи трябват?“: казаното до въпроса е за човека.
            told = [part for part in _PARTS.split(sentence.rstrip(" ?!")) if not _ASKS.search(part)]
            sentence = ", ".join(told)
        words = len(re.findall(r"\w+", sentence))
        if asks or _REQUEST.match(sentence):
            sentence = _FOR_ME.sub(" ", sentence)
        elif words >= 3:
            return True
        if words >= 2 and _PERSONAL.search(sentence):
            return True
    return False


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
        kept = [row for row in rows if _belongs(row, query)]
        return kept[:limit]

    def session_history(self, session_id: UUID) -> list[dict[str, Any]]:
        """The last messages. The window moves in steps, so the model can reuse what it has already read."""
        limit = self.settings.onyx_history_limit
        total = self.db.count_messages(session_id) if hasattr(self.db, "count_messages") else 0
        return self.db.list_messages(session_id, limit=limit + max(0, total - limit) % 8)

    def session_params(self, session_id: UUID | None) -> dict[str, Any]:
        """The numbers and units stated earlier in this conversation. A routine has no conversation and gets nothing."""
        if not session_id or not hasattr(self.db, "get_session_params"):
            return {}
        return self.db.get_session_params(session_id) or {}

    def save_session_params(self, session_id: UUID | None, state: dict[str, Any]) -> None:
        if session_id and hasattr(self.db, "set_session_params"):
            self.db.set_session_params(session_id, state)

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


def _belongs(row: dict[str, Any], query: str) -> bool:
    if "cosine" not in row:
        return True
    score = float(row.get("cosine") or 0)
    if score == 0:
        # Без вектор остават само думите. Базата връща и редове, които нямат нищо общо с въпроса.
        return bool(stems(query) & stems(str(row.get("content") or "")))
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
