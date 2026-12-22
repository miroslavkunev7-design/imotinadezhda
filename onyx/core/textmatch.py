"""Small text helpers shared by memory, learning and the answer check."""

from __future__ import annotations

import re

STOP_WORDS = {
    "това", "този", "тази", "тези", "какво", "какъв", "каква", "какви", "колко", "кога", "къде", "защо", "който", "която",
    "което", "които", "като", "след", "преди", "само", "може", "трябва", "има", "няма", "съм", "беше", "бъде", "ще",
    "при", "без", "над", "под", "към", "или", "ако", "още", "вече", "много", "моля", "искам", "сега", "днес", "the", "and",
    "for", "with", "from", "what", "how", "ето", "един", "една", "едно", "мен", "теб", "него", "нея", "нас", "вас", "тях",
    "кой", "коя", "кое", "кои", "можеш", "можете", "кажи", "напиши", "направи", "дай", "покажи", "разкажи", "обясни",
    "помогни",
}
_ARTICLE = re.compile(r"(?:та|то|те|ът|ят)$")
_NUMBER = re.compile(r"\d+(?:[ \u00a0\u202f]\d{3}(?!\d)|[.,]\d+)*")


def stems(text: str) -> set[str]:
    """Cheap Bulgarian stems: enough to compare topics and to find the useful part of a page."""
    words = re.findall(r"[a-zа-я0-9]+", (text or "").lower())
    return {_stem(word) for word in words if (len(word) > 2 or word.isdigit()) and word not in STOP_WORDS}


def _stem(word: str) -> str:
    if word.isdigit():
        return word
    # Членът и крайната гласна падат: „цена“, „цени“ и „цената“ са една дума.
    while len(word) > 5 and _ARTICLE.search(word):
        word = _ARTICLE.sub("", word)
    return re.sub(r"[аеиоуъюя]$", "", word)[:5] if len(word) > 3 else word


def similar(left: str, right: str) -> float:
    a, b = stems(left), stems(right)
    return len(a & b) / len(a | b) if a and b else 0.0


def evidence_numbers(text: str) -> set[str]:
    """Numbers in one canonical form: 12 500,00 and 12.500 and 12500 are the same number."""
    found = set()
    for raw in _NUMBER.findall(text or ""):
        value = re.sub(r"[ \u00a0\u202f]", "", raw)
        if re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+", value):
            value = re.sub(r"[.,]", "", value)
        else:
            head, mark, tail = value.replace(",", ".").rpartition(".")
            value = f"{head.replace('.', '')}.{tail}".rstrip("0").rstrip(".") if mark else value
        value = value.lstrip("0")
        found.add(f"0{value}" if not value or value.startswith(".") else value)
    return found
