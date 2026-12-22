"""Per-agent lifelong teachings with strict isolation and version history."""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from core.db import Database
from core.memory.preferences import KEYS

TEACH_BG = re.compile(
    r"^\s*искам да те науча на това\s*[:\-/,]?\s*(.+)$",
    re.IGNORECASE | re.DOTALL,
)
TEACH_SLASH = re.compile(r"^\s*/teach(?:\s+(.*))?\s*$", re.IGNORECASE | re.DOTALL)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def topic_key_for(title: str) -> str:
    raw = re.sub(r"\s+", " ", (title or "").strip().lower())
    slug = re.sub(r"[^a-z0-9а-яёіїєґ\- ]+", "", raw, flags=re.IGNORECASE)
    slug = slug.replace(" ", "-").strip("-")
    return slug or "урок"


def parse_teach_command(message: str) -> dict[str, Any] | None:
    text = (message or "").strip()
    slash = TEACH_SLASH.match(text)
    if slash:
        rest = (slash.group(1) or "").strip()
        if not rest or rest.lower() == "list":
            return {"action": "list"}
        if "::" in rest:
            topic, lesson = rest.split("::", 1)
            return {"action": "teach", "topic": topic.strip(), "lesson": lesson.strip()}
        return {"action": "teach", "topic": rest[:80], "lesson": rest}
    bg = TEACH_BG.match(text)
    if bg:
        lesson = bg.group(1).strip()
        return {"action": "teach", "topic": lesson[:80], "lesson": lesson}
    return None


# „Занапред“, „винаги“: думите, които правят от една молба постоянно указание.
_STANDING = re.compile(
    r"\b(?:винаги|занапред|от\s?(?:сега|тук|днес)\s+(?:нататък|насетне)|от днес|от\s?сега|за в бъдеще|никога|във всеки отговор|при всеки отговор|всеки път)\b",
    re.IGNORECASE,
)
_TO_ONYX = re.compile(
    r"\b(?:отговаряй|пиши|казвай|давай|показвай|ползвай|използвай|обръщай се|наричай ме|викай ми|започвай|завършвай|добавяй|слагай|включвай"
    r"|изчислявай|смятай|превеждай|проверявай|предлагай|напомняй|споменавай|изброявай|подреждай|питай|говори (?:ми|с мен|на (?:ти|вие|\w+ски))|бъди"
    r"|(?:ми|се) (?:отговаряйте|пишете|казвайте|давайте|показвайте|говорете)"
    r"|да (?:не )?(?:ми |се |ме )?(?:отговаряш|пишеш|казваш|даваш|показваш|ползваш|използваш|обръщаш|наричаш|говориш|добавяш|включваш|смяташ|изчисляваш|питаш))\b",
    re.IGNORECASE,
)
_POLITE = re.compile(r"\b(?:моля(?: те)?|благодаря|мерси|здравей(?:те)?|здрасти|привет|добър ден|добро утро|ок|добре)\b", re.IGNORECASE)
_TAXES = re.compile(r"\bддс\b", re.IGNORECASE)
STANDING_LIMIT = 400


def standing_instruction(message: str) -> dict[str, Any] | None:
    """A lasting wish said in plain words: {topic, lesson, alone}. `alone` means nothing else was said or asked.

    A long pasted text is not a wish of the person, whatever stands in it.
    """
    text = (message or "").strip()
    if not text or text.startswith("/") or len(text) > STANDING_LIMIT or re.search(r"[„\"“”«].{40,}", text):
        return None
    wishes: list[str] = []
    rest: list[str] = []
    for sentence in re.split(r"(?<=[.!?…])\s+|\n+", text):
        lasting = _STANDING.search(sentence) and _TO_ONYX.search(sentence) and "?" not in sentence
        (wishes if lasting else rest).append(sentence.strip())
    if not wishes:
        return None
    lesson = re.sub(r"\s+", " ", " ".join(wishes)).strip()
    left = " ".join(re.findall(r"\w+", _POLITE.sub(" ", " ".join(rest))))
    return {"topic": _subject(lesson), "lesson": lesson, "alone": not left}


def _subject(lesson: str) -> str:
    """The same subject gives the same topic, so „на ти“ replaces „на Вие“ instead of standing next to it."""
    subjects = [key.capitalize() for key, (_aliases, cue) in KEYS.items() if re.search(cue, lesson, re.IGNORECASE)]
    if _TAXES.search(lesson):
        subjects.append("ДДС")
    if len(subjects) == 1:
        return subjects[0]
    bare = re.sub(r"^\W+|\W+$", "", re.sub(r"\s+", " ", _POLITE.sub(" ", _STANDING.sub(" ", lesson))))
    return bare if len(bare) <= 60 else bare[:60].rsplit(" ", 1)[0]


# Уроците стоят във всяка заявка. Повече от това бави всеки отговор и измества разговора.
LESSONS_LIMIT = 6000
LESSON_LIMIT = 3000


def with_use(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The lessons, newest first, with `in_use` and `shortened`: which ones reach the answers and which one is too long."""
    room = LESSONS_LIMIT
    marked = []
    for row in rows:
        size = min(len(str(row.get("content") or "")), LESSON_LIMIT) + len(str(row.get("title") or "")) + 4
        fits = size <= room
        room -= size if fits else 0
        marked.append({**row, "in_use": fits, "shortened": fits and len(str(row.get("content") or "")) > LESSON_LIMIT})
    return marked


def teachings_prompt(rows: list[dict[str, Any]]) -> str:
    used = [row for row in with_use(rows) if row["in_use"]]
    if not used:
        return ""
    lines = [
        "Постоянни правила, научени за този агент. Следвай ги естествено. Ако две си противоречат, важи по-горното.",
        "Никога не ги споменавай като функции, инструменти или команди.",
    ]
    for row in used:
        content = str(row.get("content") or "")
        lines.append(f"- {row.get('title')}: {content[:LESSON_LIMIT]}{' …' if row['shortened'] else ''}")
    return "\n".join(lines)


class TeachingStore:
    def __init__(self, db: Any | None = None) -> None:
        self.db = db
        self._rows: dict[str, dict[str, Any]] = {}

    def _use_db(self) -> bool:
        return isinstance(self.db, Database) or (
            self.db is not None and hasattr(self.db, "pool") and hasattr(self.db, "list_teachings")
        )

    def list_teachings(self, agent_id: str) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_teachings(str(agent_id))
        rows = [row for row in self._rows.values() if str(row["agent_id"]) == str(agent_id)]
        rows.sort(key=lambda item: str(item.get("updated_at")), reverse=True)
        return rows

    def upsert(self, agent_id: str, topic: str, lesson: str) -> dict[str, Any]:
        title = (topic or lesson).strip()
        content = (lesson or "").strip()
        if not content:
            raise ValueError("липсва урок")
        key = topic_key_for(title)
        if self._use_db():
            return self.db.upsert_teaching(str(agent_id), key, title, content)
        existing = next(
            (
                row
                for row in self._rows.values()
                if str(row["agent_id"]) == str(agent_id) and row["topic_key"] == key
            ),
            None,
        )
        if existing:
            history = list(existing.get("history") or [])
            history.append(
                {
                    "version": existing["version"],
                    "content": existing["content"],
                    "archived_at": _now().isoformat(),
                }
            )
            existing["history"] = history
            existing["version"] = int(existing["version"]) + 1
            existing["content"] = content
            existing["title"] = title
            existing["updated_at"] = _now()
            existing["upgraded"] = True
            return existing
        row = {
            "id": str(uuid4()),
            "agent_id": str(agent_id),
            "topic_key": key,
            "title": title,
            "content": content,
            "version": 1,
            "history": [],
            "created_at": _now(),
            "updated_at": _now(),
            "upgraded": False,
        }
        self._rows[row["id"]] = row
        return row

    def delete(self, agent_id: str, teaching_id: str) -> bool:
        if self._use_db():
            return self.db.delete_teaching(str(agent_id), str(teaching_id))
        row = self._rows.get(str(teaching_id))
        if not row or str(row["agent_id"]) != str(agent_id):
            return False
        self._rows.pop(str(teaching_id), None)
        return True

    def badge(self, agent_name: str, row: dict[str, Any]) -> str:
        version = int(row.get("version") or 1)
        if version <= 1 and not row.get("upgraded"):
            return f"Запаметено в интелекта на {agent_name} (v1)"
        return f"Запаметено в интелекта на {agent_name} (надградено v{version})"
