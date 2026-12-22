"""Structured visual cards and plans for Onyx Studio."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from core.db import Database

CARD_TYPES = ("plan_accordion", "progress_kpi", "donut_chart", "diagram", "composite")
CYCLE = [
    "Observe",
    "Reason",
    "Plan",
    "Select Tool",
    "Execute",
    "Verify",
    "Remember",
    "Resume",
]
LAYERS = [
    "Studio",
    "FastAPI core",
    "Postgres + Native Automations",
    "Ollama onyx:core / onyx:deep",
]


class VisualCardError(ValueError):
    pass


def validate_card(payload: dict[str, Any]) -> dict[str, Any]:
    card_type = str(payload.get("type") or "")
    if card_type not in CARD_TYPES:
        raise VisualCardError("непознат тип визуална карта")
    if card_type == "plan_accordion":
        stages = payload.get("stages")
        if not isinstance(stages, list) or not stages:
            raise VisualCardError("plan_accordion изисква stages")
        for stage in stages:
            if not stage.get("title") or not isinstance(stage.get("subtasks"), list):
                raise VisualCardError("всеки етап има title и subtasks")
    elif card_type == "progress_kpi":
        if not isinstance(payload.get("items"), list) or not payload.get("metrics"):
            raise VisualCardError("progress_kpi изисква items и metrics")
    elif card_type == "donut_chart":
        slices = payload.get("slices")
        if not isinstance(slices, list) or not slices:
            raise VisualCardError("donut_chart изисква slices")
    elif card_type == "diagram":
        if not payload.get("cycle") or not payload.get("layers"):
            raise VisualCardError("diagram изисква cycle и layers")
        blob = str(payload).lower()
        if "n8n" in blob or "supabase" in blob:
            raise VisualCardError("диаграмата не трябва да съдържа n8n или supabase")
    elif card_type == "composite":
        sections = payload.get("sections")
        if not isinstance(sections, list) or len(sections) < 2:
            raise VisualCardError("composite изисква поне две секции")
        for section in sections:
            if section.get("type") == "composite":
                raise VisualCardError("composite не може да съдържа друг composite")
            validate_card(section)
    if not str(payload.get("title") or "").strip():
        raise VisualCardError("липсва title")
    return payload


def build_card(topic: str, card_type: str = "composite") -> dict[str, Any]:
    subject = (topic or "Onyx план").strip() or "Onyx план"
    plan = {
        "type": "plan_accordion",
        "title": f"План: {subject}",
        "subtitle": "Етапи с отмятане на подзадачи",
        "stages": [
            {
                "title": "Наблюдение",
                "icon": "1",
                "subtasks": [
                    {"id": "observe-1", "text": f"Събери фактите за {subject}", "done": False},
                    {"id": "observe-2", "text": "Отдели рисковете от шума", "done": False},
                ],
            },
            {
                "title": "Изпълнение",
                "icon": "2",
                "subtasks": [
                    {"id": "exec-1", "text": "Избери локален инструмент", "done": False},
                    {"id": "exec-2", "text": "Провери резултата и запиши решение", "done": False},
                ],
            },
        ],
    }
    kpi = {
        "type": "progress_kpi",
        "title": f"Напредък: {subject}",
        "items": [
            {"label": "Факти", "value": 70},
            {"label": "План", "value": 45},
            {"label": "Проверка", "value": 20},
        ],
        "summary": "Локалният план е започнат и чака отмятане.",
        "metrics": [
            {"label": "Етапи", "value": "2"},
            {"label": "Подзадачи", "value": "4"},
            {"label": "Готови", "value": "0"},
            {"label": "Риск", "value": "нисък"},
        ],
    }
    donut = {
        "type": "donut_chart",
        "title": f"Разпределение: {subject}",
        "slices": [
            {"label": "План", "value": 40, "color": "#8aa4ff"},
            {"label": "Изпълнение", "value": 35, "color": "#6ee7b7"},
            {"label": "Проверка", "value": 25, "color": "#fbbf24"},
        ],
    }
    diagram = {
        "type": "diagram",
        "title": "Onyx цикъл и архитектура",
        "cycle": CYCLE,
        "layers": LAYERS,
    }
    cards = {
        "plan_accordion": plan,
        "progress_kpi": kpi,
        "donut_chart": donut,
        "diagram": diagram,
        "composite": {
            "type": "composite",
            "title": subject,
            "sections": [plan, kpi, donut, diagram],
        },
    }
    return validate_card(cards.get(card_type) or cards["composite"])


def toggle_subtask(payload: dict[str, Any], subtask_id: str, done: bool) -> dict[str, Any]:
    updated = False

    def walk(node: dict[str, Any]) -> None:
        nonlocal updated
        if node.get("type") == "plan_accordion":
            for stage in node.get("stages") or []:
                for task in stage.get("subtasks") or []:
                    if str(task.get("id")) == subtask_id:
                        task["done"] = bool(done)
                        updated = True
        if node.get("type") == "composite":
            for section in node.get("sections") or []:
                walk(section)

    walk(payload)
    if not updated:
        raise VisualCardError("подзадачата не е намерена")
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
