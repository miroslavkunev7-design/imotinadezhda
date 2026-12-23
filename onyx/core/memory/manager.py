"""Store, search, and extract local memories without breaking chat replies."""

from __future__ import annotations

import logging
import re
from typing import Any
from uuid import UUID

from core.brain import describe_day
from core.config import Settings
from core.llm import MATERIAL, OllamaClient, ask_json, parse_json_object
from core.memory.embeddings import EmbeddingClient
from core.memory.history_search import find_past
from core.memory.markdown_sync import sync_markdown
from core.memory.payload import history_messages
from core.memory.preferences import canonical_key, clean_value, said_by_person
from core.memory.summary import roll_summary, window
from core.projects import status_code
from core.textmatch import evidence_numbers, similar, stems

log = logging.getLogger("onyx.memory")

EXTRACT_PROMPT = """Извлечи само устойчиви факти от последния разговор.
Върни ЕДИН JSON обект без markdown и без обяснения:
{
  "memories": [{"category": "fact|preference|project|ops", "content": "...", "importance": 1}],
  "preferences": [{"key": "дължина|тон|обръщение|формат|валута|език", "value": "..."}],
  "projects": [{"name": "...", "status": "active", "summary": "...", "next_steps": "..."}],
  "decisions": [{"topic": "...", "decision": "...", "rationale": "..."}]
}
preferences са само за това как човекът иска да получава отговорите, а key е точно една от шестте думи. Вкусове и навици са memories.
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
        kept: list[dict[str, Any]] = []
        for row in (row for row in rows if _belongs(row, query)):
            # Един и същ факт, записан два пъти, не бива да заема мястото на друг.
            if not any(adds_nothing(str(row.get("content") or ""), str(other.get("content") or "")) for other in kept):
                kept.append(row)
        return kept[:limit]

    def session_history(self, session_id: UUID) -> list[dict[str, Any]]:
        """The last messages, and for a while also older ones that no summary covers yet."""
        limit = self.settings.onyx_history_limit
        total = self.db.count_messages(session_id) if hasattr(self.db, "count_messages") else 0
        return self.db.list_messages(session_id, limit=window(total, limit, self._summary(session_id)["count"]))

    def session_summary(self, session_id: UUID | None) -> str:
        return str(self._summary(session_id)["summary"])

    def _summary(self, session_id: UUID | None) -> dict[str, Any]:
        if not session_id or not hasattr(self.db, "get_session_summary"):
            return {"summary": "", "count": 0}
        return self.db.get_session_summary(session_id)

    async def roll_summary(
        self,
        session_id: UUID,
        history: list[dict[str, Any]],
        room: int,
        messages: list[dict[str, str]] | None = None,
        reply: str = "",
        model: str | None = None,
    ) -> bool:
        return await roll_summary(
            self.db, self.llm, session_id, self.settings.onyx_history_limit, room,
            model=model, messages=messages, seen=history_messages(history, room)[1], reply=reply,
        )

    async def past(self, message: str, *, agent_id: str | None, include_unowned: bool, session_id: Any, asked: bool) -> list[dict[str, Any]]:
        """Exchanges from other conversations of the same agent. `asked` says that the person speaks about such a one."""
        vector = await self._safe_embed(message) if asked else None
        return find_past(
            self.db, message, vector, agent_id=agent_id, include_unowned=include_unowned, session_id=session_id, asked=asked
        )

    async def remember_exchange(self, message_id: Any, question: str, answer: str) -> None:
        """One vector for the question with its answer, so an old conversation is found also by its meaning."""
        if message_id and hasattr(self.db, "set_vector"):
            vector = await self._safe_embed(exchange_text(f"{question}\n{answer}"))
            if vector:
                self.db.set_vector("messages", message_id, vector)

    def preferences(self, agent_id: str | None, isolated: bool) -> list[dict[str, Any]]:
        return self.db.list_preferences(agent_id, isolated) if hasattr(self.db, "list_preferences") else []

    async def fill_vectors(self, tables: tuple[str, ...] = ("memories", "project_chunks", "messages"), limit: int = 500) -> int:
        """Vectors for the rows saved while the embedding model was not answering. Stops at the first failure."""
        done = 0
        for table in tables if hasattr(self.db, "list_without_vector") else ():
            for row in self.db.list_without_vector(table, limit):
                vector = await self._safe_embed(exchange_text(row["content"]) if table == "messages" else row["content"])
                if vector is None:
                    return done
                self.db.set_vector(table, row["id"], vector)
                done += 1
        if done:
            log.info("допълнени вектори: %s", done)
        return done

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
        for item in sorted(memories, key=lambda row: str(row.get("created_at") or ""), reverse=True):
            day = describe_day(item.get("created_at"))
            lines.append(f"- [{item.get('category')}|важност {item.get('importance')}{f'|{day}' if day else ''}] {item.get('content')}")
        if len(lines) > 1:
            lines.append("Ако два записа си противоречат, важи по-новият.")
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
        project_id: Any = None,
        lessons: bool = False,
    ) -> dict[str, Any]:
        """Durable facts from one exchange. With the chat messages given, the model continues from what it has
        already read instead of starting over, which on a CPU is the difference between seconds and a minute.
        With `lessons` the wishes in this message are already saved as a lesson and do not become preferences too."""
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

        if lessons:
            parsed["preferences"] = []
        parsed["preferences"] = self._wishes(parsed.get("preferences"), user_text)
        said = stems(user_text)
        # Проект и решение влизат в следващите отговори, затова трябва да се виждат в думите на човека.
        for part, field in (("projects", "name"), ("decisions", "decision")):
            rows = parsed.get(part) if isinstance(parsed.get(part), list) else []
            parsed[part] = [row for row in rows if isinstance(row, dict) and stems(str(row.get(field) or "")) & said]
        stored = 0
        try:
            stored += await self._store_extracted(parsed, session_id, agent_id, isolated, project_id)
            if not isolated:
                self.sync_files()
        except Exception:
            log.warning("казаното от човека не се записа в паметта", exc_info=True)
            return {"ok": False, "reason": "store_failed", "stored": stored}
        return {"ok": True, "stored": stored} | ({"preferences": parsed["preferences"]} if parsed["preferences"] else {})

    @staticmethod
    def _wishes(items: Any, said: str) -> list[dict[str, str]]:
        """The preferences the person has really expressed, one value for a key."""
        found: dict[str, str] = {}
        for item in items if isinstance(items, list) else []:
            if isinstance(item, dict):
                key, value = canonical_key(str(item.get("key") or "")), clean_value(item.get("value"))
                if key and value and said_by_person(key, value, said):
                    found[key] = value
        return [{"key": key, "value": value} for key, value in found.items()]

    def sync_files(self) -> dict[str, str]:
        return sync_markdown(
            memory_dir=self.settings.onyx_memory_dir,
            preferences=self.db.list_preferences(),
            memories=self.db.list_memories(),
            projects=self.db.list_projects(),
            decisions=self.db.list_decisions(),
        )

    async def embed(self, text: str) -> list[float] | None:
        """The vector of a text, or None when the embedding model does not answer."""
        return await self._safe_embed(text)

    async def _safe_embed(self, text: str) -> list[float] | None:
        try:
            return await self.embeddings.embed(text)
        except Exception as exc:  # noqa: BLE001 - без вектор се търси по думите, а празното се допълва по-късно
            log.warning("вграждането не отговори, записът остава без вектор: %s", exc)
            return None

    async def _known(self, content: str, agent_id: str | None, isolated: bool) -> bool:
        """The same memory is written once, even when every chat repeats it."""
        for row in await self.search(content, limit=3, agent_id=agent_id, isolated=isolated):
            if adds_nothing(content, str(row.get("content") or "")):
                return True
        return False

    async def _store_extracted(
        self,
        payload: dict[str, Any],
        session_id: UUID,
        agent_id: str | None = None,
        isolated: bool = False,
        project_id: Any = None,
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
        for item in payload.get("preferences") or []:
            self.db.upsert_preference(item["key"], item["value"], agent_id, isolated)
            stored += 1
        for item in payload.get("projects") or []:
            name = str(item.get("name") or "").strip()[:160] if isinstance(item, dict) else ""
            if not name:
                continue
            status = status_code(item.get("status"))
            self.db.upsert_project(
                name=name,
                # „active“ стои в образеца за модела. То не бива да отменя „на пауза“, което човекът е избрал сам.
                status=None if status == "active" else status,
                summary=_optional_str(item.get("summary")),
                next_steps=_optional_str(item.get("next_steps")),
                agent_id=agent_id,
                isolated=isolated,
            )
            stored += 1
        for item in payload.get("decisions") or []:
            topic, decision = (str(item.get(key) or "").strip() for key in ("topic", "decision")) if isinstance(item, dict) else ("", "")
            if not topic or not decision or self._decided(topic, decision, agent_id, isolated):
                continue
            self.db.add_decision(
                topic=topic, decision=decision, rationale=_optional_str(item.get("rationale")), agent_id=agent_id, project_id=project_id
            )
            stored += 1
        return stored

    def _decided(self, topic: str, decision: str, agent_id: str | None, isolated: bool) -> bool:
        """The newest decision on this topic already says the same."""
        for row in self.db.list_decisions(20, agent_id, isolated, terms=sorted(stems(topic))):
            if row["topic"].strip().lower() == topic.lower():
                return same_words(row["decision"], decision)
        return False


def exchange_text(text: str) -> str:
    return text[:1500]


def adds_nothing(new: str, old: str) -> bool:
    """The old memory already says all of this: the same numbers, the same negations and the words in the same order."""
    if evidence_numbers(new) != evidence_numbers(old) or _NOT.findall(new.lower()) != _NOT.findall(old.lower()):
        return False
    words, known = _content_words(new), iter(_content_words(old))
    return similar(new, old) >= 0.6 and all(word in known for word in words)


def same_words(left: str, right: str) -> bool:
    """The same sentence apart from signs, case and words that carry nothing.

    Two memories may look alike and still be two facts: „ап. 3“ and „ап. 4“, „пуши“ and „не пуши“, „Иван дължи на Петя“
    and „Петя дължи на Иван“. So the words must be the same and in the same order.
    """
    return _words(left) == _words(right)


_NOT = re.compile(r"\b(?:не|няма|без|никога|нито|вече)\b")


def _content_words(text: str) -> list[str]:
    return [found.pop() for word in re.findall(r"\w+", text.lower()) if (found := stems(word) - {"човек", "потре", "клиен"})]


def _words(text: str) -> list[str]:
    return [word for word in re.findall(r"\w+(?:[.,]\d+)*", text.lower()) if word not in {"е", "си", "че"}]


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
