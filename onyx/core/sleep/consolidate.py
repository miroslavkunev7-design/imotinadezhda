"""Night consolidation: summarize, merge near-duplicate memories, write markdown."""

from __future__ import annotations

import json
import math
from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from core.config import Settings
from core.memory.manager import same_words
from core.memory.markdown_sync import atomic_write, render_decisions, render_projects

SLEEP_PROMPT = """Ти си нощният консолидатор на Onyx 7.3.
Обобщи последните 24 часа. Върни ЕДИН JSON обект без markdown:
{
  "summary": "кратко обобщение на събития и решения",
  "insights": ["практично наблюдение 1", "наблюдение 2"]
}
insights трябва да са между 1 и 3. Пиши на български. Не измисляй факти.
"""

DUPLICATE_THRESHOLD = 0.92


def cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return dot / (na * nb)


def find_duplicate_pairs(
    memories: list[dict[str, Any]],
    threshold: float = DUPLICATE_THRESHOLD,
) -> list[tuple[dict[str, Any], dict[str, Any], float]]:
    pairs: list[tuple[dict[str, Any], dict[str, Any], float]] = []
    for index, left in enumerate(memories):
        left_vec = left.get("embedding")
        if not left_vec:
            continue
        for right in memories[index + 1 :]:
            right_vec = right.get("embedding")
            if not right_vec:
                continue
            score = float(cosine(list(left_vec), list(right_vec)))
            if score > threshold:
                pairs.append((left, right, score))
    return pairs


def parse_sleep_json(text: str) -> dict[str, Any]:
    raw = (text or "").strip()
    start = raw.find("{")
    end = raw.rfind("}")
    if start == -1 or end == -1:
        return {"summary": raw or "Няма обобщение.", "insights": ["Прегледай дневния лог преди следващата задача."]}
    try:
        data = json.loads(raw[start : end + 1])
    except json.JSONDecodeError:
        return {"summary": raw, "insights": ["Прегледай дневния лог преди следващата задача."]}
    insights = [str(item).strip() for item in (data.get("insights") or []) if str(item).strip()]
    if not insights:
        insights = ["Прегледай дневния лог преди следващата задача."]
    return {"summary": str(data.get("summary") or "").strip() or raw, "insights": insights[:3]}


class NightConsolidator:
    def __init__(self, settings: Settings, db: Any, llm: Any, store: Any, memory: Any = None) -> None:
        self.settings = settings
        self.db = db
        self.llm = llm
        self.store = store
        self.memory = memory

    async def run(self, now: datetime | None = None) -> dict[str, Any]:
        current = now or datetime.now(timezone.utc)
        since = current - timedelta(hours=24)
        if self.memory:
            # Нощем има време и за разговорите: така и старите се намират по смисъл.
            await self.memory.fill_vectors()
        messages = _recent(self.db, "list_recent_messages", since)
        memories = _recent(self.db, "list_recent_memories", since)
        merged = self._merge_duplicates(memories)
        prompt = _build_prompt(messages, memories, merged)
        raw = await self.llm.chat(
            [
                {"role": "system", "content": SLEEP_PROMPT},
                {"role": "user", "content": prompt},
            ],
            model=self.settings.onyx_deep_model,
            stream=False,
        )
        parsed = parse_sleep_json(str(raw))
        day = current.astimezone(ZoneInfo(self.settings.onyx_timezone)).date().isoformat()
        written = self._write_markdown(day, parsed["summary"], messages, memories)
        # Прочетени са само общите разговори. Отделните агенти не бива да научават за тях.
        agents = self.db.list_agents() if hasattr(self.db, "list_agents") else []
        main = next((str(row["id"]) for row in agents if row.get("is_default")), None)
        notes = []
        for insight in parsed["insights"]:
            notes.append(
                self.store.add_notification(
                    title="Сутрешен Onyx Инсайт",
                    body=insight,
                    severity="info",
                    agent_id=main,
                )
            )
        return {
            "ok": True,
            "summary": parsed["summary"],
            "insights": parsed["insights"],
            "merged": merged,
            "files": written,
            "notifications": len(notes),
            "messages": len(messages),
            "memories": len(memories),
        }

    def _merge_duplicates(self, memories: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Only the same sentence of the same agent is a duplicate. Close vectors alone are not: „ап. 3“ and „ап. 4“ are close too."""
        merged: list[dict[str, Any]] = []
        removed: set[str] = set()
        for left, right, score in find_duplicate_pairs(memories):
            if str(left.get("agent_id") or "") != str(right.get("agent_id") or "") or not same_words(str(left.get("content") or ""), str(right.get("content") or "")):
                continue
            keep, drop = (left, right)
            if int(right.get("importance") or 0) > int(left.get("importance") or 0):
                keep, drop = right, left
            drop_id = str(drop.get("id"))
            if drop_id in removed or str(keep.get("id")) in removed:
                continue
            if hasattr(self.db, "delete_memory"):
                self.db.delete_memory(drop.get("id"))
            removed.add(drop_id)
            merged.append({"kept": str(keep.get("id")), "removed": drop_id, "cosine": float(score)})
        return merged

    def _write_markdown(
        self,
        day: str,
        summary: str,
        messages: list[dict[str, Any]],
        memories: list[dict[str, Any]],
    ) -> dict[str, str]:
        memory_dir = self.settings.onyx_memory_dir
        projects = self.db.list_projects() if hasattr(self.db, "list_projects") else []
        decisions = self.db.list_decisions() if hasattr(self.db, "list_decisions") else []
        projects_path = memory_dir / "projects.md"
        decisions_path = memory_dir / "decisions.md"
        daily_path = memory_dir / "daily" / f"{day}.md"
        atomic_write(projects_path, render_projects(projects))
        atomic_write(decisions_path, render_decisions(decisions))
        atomic_write(daily_path, _render_daily(day, summary, messages, memories))
        return {
            "projects": str(projects_path),
            "decisions": str(decisions_path),
            "daily": str(daily_path),
        }


def _recent(db: Any, method: str, since: datetime) -> list[dict[str, Any]]:
    if hasattr(db, method):
        return list(getattr(db, method)(since))
    return []


def _build_prompt(
    messages: list[dict[str, Any]],
    memories: list[dict[str, Any]],
    merged: list[dict[str, Any]],
) -> str:
    lines = ["Съобщения от последните 24 часа:"]
    for item in messages[-40:]:
        lines.append(f"- {item.get('role')}: {item.get('content')}")
    lines.append("Нови спомени:")
    for item in memories[-40:]:
        lines.append(f"- ({item.get('importance')}/5) {item.get('content')}")
    lines.append(f"Слети дубликати: {len(merged)}")
    return "\n".join(lines)


def _render_daily(
    day: str,
    summary: str,
    messages: list[dict[str, Any]],
    memories: list[dict[str, Any]],
) -> str:
    lines = [f"# Onyx daily {day}", "", "## Обобщение", "", summary, "", "## Съобщения", ""]
    if messages:
        for item in messages[-30:]:
            lines.append(f"- {item.get('role')}: {item.get('content')}")
    else:
        lines.append("- няма нови съобщения")
    lines.extend(["", "## Спомени", ""])
    if memories:
        for item in memories[-30:]:
            lines.append(f"- {item.get('content')}")
    else:
        lines.append("- няма нови спомени")
    lines.append("")
    return "\n".join(lines)
