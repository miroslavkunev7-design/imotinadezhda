"""How the person wants to be answered: a few fixed keys, read into every prompt."""

from __future__ import annotations

import re
from typing import Any

# Ключ → (как още го нарича моделът, по кои думи на човека личи, че наистина става дума за него).
KEYS: dict[str, tuple[str, str]] = {
    "дължина": (r"length|дълж|обем|краткост|подробност", r"кратк|кратич|по-къс|къси?\b|дълг|подробн|сбит|изчерпател|стегнат|изречени|\bред(?:а|ове)\b|само по същество"),
    "тон": (r"tone|тон|стил|style", r"\bтон|\bстил|официал|приятел|строг|учтив|делов|неформал|весел|сериоз|любез|шег|професионал|топл|хумор"),
    "обръщение": (r"address|обръщ|име|name|наричай|учтива форма", r"\bна\s+[„\"“]?(?:ти|вие)\b|обръщ|наричай|викай ми|казвам се|името ми|\bкапитан|\bшефе?"),
    "формат": (r"format|формат|оформ|layout", r"таблиц|списъ|точк|формат|абзац|изброя|изброен|емоджи|удебел|заглав|номерира|колон"),
    "валута": (r"currency|валут|парич", r"евро|\bлев|\bлв\b|€|долар|валут|\beur\b|\bbgn\b"),
    "език": (r"language|език", r"на \w+ски\b|език|български|английски|немски|руски|турски|румънски"),
}
ROWS = 20
CHARS = 1500


def canonical_key(key: str) -> str:
    """„language“, „Език на отговора“ and „език“ are one preference, so the new value replaces the old one."""
    clean = re.sub(r"\s+", " ", re.sub(r"[^\w \-]", " ", str(key or "").lower())).strip()[:60]
    for name, (aliases, _cue) in KEYS.items():
        if clean == name or re.search(rf"\b(?:{aliases})", clean):
            return name
    return clean


def said_by_person(key: str, value: str, said: str) -> bool:
    """A preference works in every later answer, so it counts only when the person has really spoken about it."""
    if key in KEYS:
        return bool(re.search(KEYS[key][1], said, re.IGNORECASE))
    return bool(_starts(f"{key} {value}") & _starts(said))


def clean_value(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:300]


def preferences_prompt(rows: list[dict[str, Any]]) -> str:
    """A block for the fixed part of the prompt. The order is by key, so the model can reuse what it has read."""
    if not rows:
        return ""
    newest = sorted(rows, key=lambda row: str(row.get("updated_at") or ""), reverse=True)[:ROWS]
    lines: list[str] = []
    room = CHARS
    for row in newest:
        line = f"- {row.get('key')}: {row.get('value')}"
        room -= len(line) + 1
        if room < 0:
            break
        lines.append(line)
    head = "Как предпочита човекът да получава отговорите. Спазвай го във всеки отговор, освен ако сега поиска друго:"
    return "\n".join([head, *sorted(lines)])


def _starts(text: str) -> set[str]:
    return {word[:4] for word in re.findall(r"\w{3,}", text.lower())}
