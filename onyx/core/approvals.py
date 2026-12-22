"""What became of an action the person has approved, in plain words for the conversation that asked for it."""

from __future__ import annotations

from pathlib import PurePath
from typing import Any

from core.permissions import tool_label


def outcome_text(tool: str, result: dict[str, Any]) -> str:
    """Said from the result only: „готово“ stands here when the action answered that it is done."""
    if not result.get("ok"):
        return f"„{tool_label(tool)}“ не стана: {result.get('error') or 'няма обяснение защо'}."
    payload = result.get("result") if isinstance(result.get("result"), dict) else {}
    # Външното приложение връща своя отговор един слой по-навътре.
    inner = payload.get("result") if isinstance(payload.get("result"), dict) else payload
    done = str(inner.get("done") or "").strip()
    text = f"{done[:1].upper()}{done[1:]}" if done else f"Готово: {tool_label(tool).lower()}"
    if name := inner.get("title") or PurePath(str(inner.get("filename") or inner.get("path") or "")).name:
        text += f": „{name}“"
    if inner.get("to"):
        text += f", до {inner['to']}"
    if inner.get("when"):
        text += f", {inner['when']}"
    text += "."
    if inner.get("warning"):
        text += f" {inner['warning']}."
    if inner.get("refused"):
        text += f" Не е прието за: {', '.join(map(str, inner['refused']))}."
    return f"{text}\n{inner['url']}" if str(inner.get("url") or "").startswith("http") else text


def denied_text(tool: str) -> str:
    return f"„{tool_label(tool)}“ е отказано и не е направено нищо."
