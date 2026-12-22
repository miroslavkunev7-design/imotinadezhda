"""Filled forms: every answer is checked by the kind of its field and kept, so nothing the person wrote is lost."""

from __future__ import annotations

import re
from datetime import date, time
from typing import Any

from core.canvas import is_uuid, plain_row
from core.tools.dynamic_ui import DynamicUIError, validate_form
from core.tools.surface_base import read_number, safe_text

_EMAIL = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]{2,}")
_PHONE = re.compile(r"\+?[\d\s()/-]{6,20}")


class FormError(ValueError):
    """``fields`` says which field is wrong and why, so the Studio shows it at the field."""

    def __init__(self, message: str, fields: dict[str, str] | None = None) -> None:
        super().__init__(message)
        self.fields = fields or {}


def read_answers(form: dict[str, Any], answers: dict[str, Any]) -> list[dict[str, Any]]:
    """The answers as {label, value} in the order of the form. An empty optional field is left out."""
    wrong: dict[str, str] = {}
    kept: list[dict[str, Any]] = []
    for field in form["fields"]:
        raw = answers.get(field["id"])
        if field["kind"] == "checkbox":
            if field["required"] and raw is not True:
                wrong[field["id"]] = "отбележи полето"
            kept.append({"label": field["label"], "value": "да" if raw is True else "не"})
            continue
        text = safe_text(raw, 4000).strip()
        if not text:
            if field["required"]:
                wrong[field["id"]] = "попълни полето"
            continue
        problem = _wrong(field, text)
        if problem:
            wrong[field["id"]] = problem
        kept.append({"label": field["label"], "value": text})
    if wrong:
        labels = ", ".join(field["label"] for field in form["fields"] if field["id"] in wrong)
        raise FormError(f"провери: {labels}", wrong)
    if not any(row["value"] not in {"не"} for row in kept):
        raise FormError("формата е празна")
    return kept


def _wrong(field: dict[str, Any], text: str) -> str:
    kind = field["kind"]
    if kind == "number" and read_number(text) is None:
        return "тук се пише число"
    if kind == "email" and not _EMAIL.fullmatch(text):
        return "имейлът не е пълен"
    if kind == "tel" and not _PHONE.fullmatch(text):
        return "телефонът има поне 6 цифри"
    if kind == "select" and text not in field["options"]:
        return "избери от списъка"
    if kind in {"date", "time"}:
        try:
            (date if kind == "date" else time).fromisoformat(text)
        except ValueError:
            return "датата не е разбрана" if kind == "date" else "часът не е разбран"
    return ""


class FormStore:
    def __init__(self, db: Any) -> None:
        self.db = db

    def save(self, form: Any, answers: Any, agent_id: str | None = None, conversation_id: str | None = None) -> dict[str, Any]:
        try:
            spec = validate_form(form)
            row = {
                "agent_id": agent_id,
                "conversation_id": conversation_id,
                "form_key": spec["form_key"],
                "title": spec["title"],
                "answers": read_answers(spec, answers if isinstance(answers, dict) else {}),
            }
        except DynamicUIError as exc:
            raise FormError(str(exc)) from exc
        return plain_row(self.db.add_form_entry(row))

    def list(self, agent_id: str | None = None, form_key: str | None = None) -> list[dict[str, Any]]:
        return [plain_row(row) for row in self.db.list_form_entries(agent_id, form_key)]

    def find(self, entry_id: Any) -> dict[str, Any] | None:
        row = self.db.get_form_entry(str(entry_id)) if is_uuid(entry_id) else None
        return plain_row(row) if row else None

    def delete(self, entry_id: str) -> bool:
        return self.db.delete_form_entry(str(entry_id))
