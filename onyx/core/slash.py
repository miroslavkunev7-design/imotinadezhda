"""One strict parser for the commands that start with „/“: the first word must be a known command, whole and nothing more.

„/formula“ is not „/form“ and „/tablet“ is not „/table“. The same place says which tool a command runs, so the rules of
the agent (its list of allowed tools) are checked for a command exactly as they are for the model.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass

# Команда → инструмента, който тя пуска. Българските имена водят до същите команди.
TOOLS = {
    "graphics-card": "render_visual_card",
    "dynamic-ui": "render_dynamic_ui",
    "interactive-card": "render_interactive_card",
    "calculator": "render_calculator",
    "chart": "render_chart",
    "form": "render_form",
    "table": "render_table",
    "map": "render_map",
    "web-app": "generate_web_app",
    "canvas": "manage_canvas",
    "vision": "analyze_image",
    "video": "analyze_video",
    "screen": "understand_screen",
    "ocr": "extract_ocr",
}
ALIASES = {
    "план": "graphics-card",
    "преглед": "dynamic-ui",
    "карта": "interactive-card",
    "калкулатор": "calculator",
    "графика": "chart",
    "форма": "form",
    "таблица": "table",
    "място": "map",
    "приложение": "web-app",
    "чернова": "canvas",
}
_FIRST_WORD = re.compile(r"/(?P<name>[A-Za-zА-Яа-я][A-Za-zА-Яа-я0-9-]*):?(?P<rest>\s[\s\S]*)?")


@dataclass(frozen=True)
class SlashCommand:
    name: str
    tool: str
    rest: str


def parse_slash(message: str, names: Iterable[str] | None = None) -> SlashCommand | None:
    """The command of the message, or None. ``names`` limits it to the commands the caller handles."""
    match = _FIRST_WORD.fullmatch((message or "").strip())
    if not match:
        return None
    word = match["name"].lower()
    name = ALIASES.get(word, word)
    if name not in TOOLS or (names is not None and name not in set(names)):
        return None
    return SlashCommand(name=name, tool=TOOLS[name], rest=(match["rest"] or "").strip())


def tool_allowed(tool: str, allowed: list[str] | None) -> bool:
    """An agent without its own list may use every tool; with a list, only what stands in it."""
    return not allowed or tool in allowed


NOT_ALLOWED = "Този агент няма право на това. Включи го от настройките му в „Права“ или попитай друг агент."
