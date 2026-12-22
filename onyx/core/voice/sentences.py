"""The answer cut into sentences while it is still being written, so that the first one is spoken at once."""

from __future__ import annotations

import re

# След тези съкращения точката не е край на изречение.
_SHORT = frozenset(
    "ул бул гр г кв лв ст т е др инж бр стр чл ал напр д-р проф адв вх ет ап обл общ с к м нот пл жк сек мин ч млн млрд хил ок mr mrs dr no".split()
)
_END = re.compile(r"([.!?…]+[\"”“»)]*)(\s+)|(\n+)")
_CODE = re.compile(r"```.*?(?:```|\Z)", re.DOTALL)
MIN_CHARS = 25
MAX_CHARS = 260


class Sentences:
    def __init__(self) -> None:
        self._text = ""

    def feed(self, piece: str) -> list[str]:
        """The sentences that became complete with this piece."""
        self._text += piece
        if "```" in self._text:
            # Програмен код не се чете на глас. Докато не се затвори, се чака.
            if self._text.count("```") % 2:
                return []
            self._text = _CODE.sub("\n", self._text)
        ready: list[str] = []
        while (cut := self._cut()) is not None:
            sentence, self._text = self._text[:cut].strip(), self._text[cut:]
            if sentence:
                ready.append(sentence)
        return ready

    def rest(self) -> str:
        text, self._text = _CODE.sub("\n", self._text).strip(), ""
        return text

    def _cut(self) -> int | None:
        for match in _END.finditer(self._text):
            if match.end() < MIN_CHARS or self._is_short(match):
                continue
            return match.end()
        if len(self._text) > MAX_CHARS:
            comma = max(self._text.rfind(", ", 0, MAX_CHARS), self._text.rfind("; ", 0, MAX_CHARS))
            return comma + 2 if comma > MIN_CHARS else self._text.rfind(" ", 0, MAX_CHARS) + 1 or None
        return None

    def _is_short(self, match: re.Match[str]) -> bool:
        if match[1] is None or not match[1].startswith(".") or len(match[1]) > 1:
            return False
        word = re.search(r"([\w-]+)$", self._text[: match.start()])
        return bool(word) and (word[1].lower() in _SHORT or (word[1].isdigit() and len(word[1]) < 3))
