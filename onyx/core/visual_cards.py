"""Visual cards and plans for Onyx Studio: steps to tick, and progress that is counted from the ticks.

A card holds only what the person said, what the model proposed as steps, or what a tool returned. Percentages are never
written by hand: they come from the ticked steps.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from core.db import Database
from core.tools.surface_base import DynamicUIError, read_number, safe_text

CARD_TYPES = ("plan_accordion", "progress_kpi", "donut_chart", "diagram", "composite")
MAX_STAGES = 12
MAX_STEPS = 60
SHAPE = (
    '{"title":"Продажба на апартамента","stages":[{"title":"Подготовка","subtasks":["Снимай стаите","Събери документите"]}]} '
    'или само {"title":"...","steps":["...","..."]}'
)


class VisualCardError(ValueError):
    pass


def _text(value: Any, limit: int = 240) -> str:
    try:
        return " ".join(safe_text(value, limit).split())
    except DynamicUIError as exc:
        raise VisualCardError(str(exc)) from exc


def _stages(raw: Any) -> list[dict[str, Any]]:
    """Stages with their steps. A step may be plain text or an object; every step gets an id of its own in the card."""
    if not isinstance(raw, list) or not raw:
        raise VisualCardError("планът няма етапи")
    stages: list[dict[str, Any]] = []
    seen: set[str] = set()
    for stage in raw[:MAX_STAGES]:
        title = _text(stage.get("title"), 120) if isinstance(stage, dict) else ""
        given = (stage.get("subtasks") or stage.get("steps")) if isinstance(stage, dict) else None
        if not title:
            raise VisualCardError("всеки етап има заглавие")
        if not isinstance(given, list) or not given:
            raise VisualCardError(f"етапът „{title}“ няма стъпки")
        steps = []
        for item in given:
            row = item if isinstance(item, dict) else {"text": item}
            text = _text(row.get("text") or row.get("title") or row.get("label"))
            if not text:
                raise VisualCardError(f"в етапа „{title}“ има празна стъпка")
            key = _text(row.get("id"), 60)
            if not key or key in seen:
                key = f"step-{len(seen) + 1}"
                while key in seen:
                    key += "-2"
            seen.add(key)
            step = {"id": key, "text": text, "done": row.get("done") is True}
            # Кой инструмент довършва стъпката и бележката към нея остават: иначе по-късната сметка не я отмята.
            if row.get("tool"):
                step["tool"] = _text(row.get("tool"), 40)
            if row.get("note"):
                step["note"] = _text(row.get("note"), 160)
            steps.append(step)
        stages.append({"title": title, "icon": _text(stage.get("icon"), 4) or str(len(stages) + 1), "subtasks": steps})
    if len(seen) > MAX_STEPS:
        raise VisualCardError(f"планът има твърде много стъпки: най-много {MAX_STEPS}")
    return stages


def _slices(raw: Any) -> list[dict[str, Any]]:
    slices = []
    for item in raw if isinstance(raw, list) else []:
        number = read_number(item.get("value")) if isinstance(item, dict) else None
        label = _text(item.get("label"), 80) if isinstance(item, dict) else ""
        if not label or not number or number[0] <= 0:
            raise VisualCardError("всеки дял има име и стойност, по-голяма от нула")
        slices.append({"label": label, "value": number[0]})
    if len(slices) < 2:
        raise VisualCardError("за кръг трябват поне два дяла")
    return slices


def validate_card(payload: dict[str, Any]) -> dict[str, Any]:
    """The card in one clean form. What has no data is an error, never a filled-in example."""
    if not isinstance(payload, dict):
        raise VisualCardError("картата е обект")
    card_type = str(payload.get("type") or "")
    if card_type not in CARD_TYPES:
        raise VisualCardError("непознат вид карта")
    title = _text(payload.get("title"), 160)
    if not title:
        raise VisualCardError("картата няма заглавие")
    card: dict[str, Any] = {**payload, "title": title}
    if card_type == "plan_accordion":
        card["stages"] = _stages(payload.get("stages"))
    elif card_type == "progress_kpi":
        if not isinstance(payload.get("items"), list) or not payload.get("metrics"):
            raise VisualCardError("картата с напредък няма показатели")
    elif card_type == "donut_chart":
        card["slices"] = _slices(payload.get("slices"))
    elif card_type == "diagram":
        if not payload.get("cycle") or not payload.get("layers"):
            raise VisualCardError("схемата няма стъпки или слоеве")
        blob = str(payload).lower()
        if "n8n" in blob or "supabase" in blob:
            raise VisualCardError("диаграмата не трябва да съдържа n8n или supabase")
    else:
        sections = payload.get("sections")
        if not isinstance(sections, list) or len(sections) < 2:
            raise VisualCardError("сборната карта има поне две части")
        if any(not isinstance(section, dict) or section.get("type") == "composite" for section in sections):
            raise VisualCardError("сборна карта не влиза в друга сборна карта")
        card["sections"] = [validate_card(section) for section in sections]
        _count_progress(card)
    return card


def plan_card(title: str, steps: list[Any] | None = None, stages: list[Any] | None = None, subtitle: str = "") -> dict[str, Any]:
    """A plan to tick with its progress counted under it."""
    given = stages or ([{"title": "Стъпки", "subtasks": steps}] if steps else [])
    if not given:
        raise VisualCardError("планът няма стъпки")
    subject = _text(title, 160) or "План"
    plan = {"type": "plan_accordion", "title": subject, "subtitle": _text(subtitle, 200), "stages": given}
    progress = {"type": "progress_kpi", "title": "Напредък", "counted": True, "items": [{}], "metrics": [{}]}
    return validate_card({"type": "composite", "title": subject, "sections": [plan, progress]})


def card_from(args: dict[str, Any]) -> dict[str, Any]:
    """The card of a tool call or an API request: a whole card, or a title with steps or stages."""
    payload = args.get("payload")
    given = payload if isinstance(payload, dict) else args
    if given.get("type") in CARD_TYPES:
        return validate_card(given)
    steps, stages = given.get("steps"), given.get("stages")
    title = given.get("title") or given.get("topic") or args.get("title") or args.get("topic") or ""
    return plan_card(str(title), steps if isinstance(steps, list) else None, stages if isinstance(stages, list) else None, str(given.get("subtitle") or ""))


def _count_progress(card: dict[str, Any]) -> None:
    """Every „counted“ progress of the card anew from the ticks. Cards without such a part stay as they are."""
    stages = [stage for section in card.get("sections") or [] if section.get("type") == "plan_accordion" for stage in section.get("stages") or [] if stage.get("subtasks")]
    total = sum(len(stage["subtasks"]) for stage in stages)
    done = sum(bool(step.get("done")) for stage in stages for step in stage["subtasks"])
    for section in card.get("sections") or []:
        if section.get("type") != "progress_kpi" or not section.get("counted") or not total:
            continue
        section["items"] = [
            {"label": stage["title"], "value": round(100 * sum(bool(step.get("done")) for step in stage["subtasks"]) / len(stage["subtasks"]))}
            for stage in stages
        ]
        section["metrics"] = [
            {"label": "Стъпки", "value": str(total)},
            {"label": "Готови", "value": str(done)},
            {"label": "Остават", "value": str(total - done)},
            {"label": "Изпълнено", "value": f"{round(100 * done / total)}%"},
        ]


def card_steps(card: dict[str, Any]) -> list[str]:
    """The steps of a plan as text, for the words under it."""
    parts = card.get("sections") or [card]
    return [step["text"] for part in parts if part.get("type") == "plan_accordion" for stage in part["stages"] for step in stage["subtasks"]]


def toggle_subtask(payload: dict[str, Any], subtask_id: str, done: bool) -> dict[str, Any]:
    updated = False
    for part in payload.get("sections") or [payload]:
        for stage in (part.get("stages") or []) if part.get("type") == "plan_accordion" else []:
            for task in stage.get("subtasks") or []:
                if isinstance(task, dict) and str(task.get("id")) == subtask_id:
                    task["done"] = bool(done)
                    updated = True
    if not updated:
        raise VisualCardError("подзадачата не е намерена")
    _count_progress(payload)
    return payload


class VisualCardStore:
    def __init__(self, db: Any | None = None) -> None:
        self.db = db
        self._cards: dict[str, dict[str, Any]] = {}

    def _use_db(self) -> bool:
        return isinstance(self.db, Database) or (
            self.db is not None and hasattr(self.db, "pool") and hasattr(self.db, "list_visual_cards")
        )

    def create(
        self,
        payload: dict[str, Any],
        conversation_id: str | None = None,
        topic: str | None = None,
        agent_id: str | None = None,
    ) -> dict[str, Any]:
        card = validate_card(payload)
        row = {
            "conversation_id": conversation_id,
            "agent_id": agent_id,
            "card_type": card["type"],
            "topic": topic or str(card.get("title") or "карта"),
            "payload": card,
        }
        if self._use_db():
            return self.db.create_visual_card(row)
        stored = {
            "id": str(uuid4()),
            **row,
            "created_at": datetime.now(timezone.utc),
            "updated_at": datetime.now(timezone.utc),
        }
        self._cards[stored["id"]] = stored
        return stored

    def list(self, conversation_id: str | None = None, agent_id: str | None = None) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_visual_cards(conversation_id, agent_id)
        rows = list(self._cards.values())
        if agent_id:
            rows = [row for row in rows if str(row.get("agent_id") or "") == str(agent_id)]
        if conversation_id:
            rows = [row for row in rows if str(row.get("conversation_id") or "") == str(conversation_id)]
        return rows

    def get(self, card_id: str) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.get_visual_card(card_id)
        return self._cards.get(str(card_id))

    def save_payload(self, card_id: str, payload: dict[str, Any]) -> dict[str, Any] | None:
        if self._use_db():
            return self.db.update_visual_card(card_id, payload)
        row = self._cards.get(str(card_id))
        if not row:
            return None
        row["payload"] = payload
        row["updated_at"] = datetime.now(timezone.utc)
        return row
