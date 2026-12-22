"""One name for people. The local models have names of their own, and none of them is ever shown.

Three places need it: fields of answers and rows from the base, internal names inside a text, and a model that forgets
who it is and introduces itself with the name its makers gave it.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any

PUBLIC_MODEL = "Onyx 7.3"

_FAMILIES = "gemma|gemini|qwen|llama|mistral|deepseek|bggpt|chatgpt|gpt|claude|phi"
_MAKERS = r"google(?:\s+deepmind)?|deepmind|alibaba(?:\s+cloud)?|openai|anthropic|meta|microsoft|insait"
# Вътрешните имена: „onyx:deep“, „gemma4:26b-a4b-it-qat“, „qwen2.5-coder:7b“, „bge-m3“.
_OWN_ID = r"(?<![\w/.])onyx:[a-z][a-z0-9_.-]*"
_INTERNAL = re.compile(
    rf"{_OWN_ID}|(?<![\w/.])(?:gemma|qwen|llama|mistral|phi|deepseek|bggpt)[\d.]*(?:vl)?(?:-[a-z][a-z0-9_.]*)*:[a-z0-9][a-z0-9_.-]*(?<![.-])"
    r"|(?<![\w/.])bge-m3(?::\w+)?",
    re.IGNORECASE,
)
_ONLY_OWN = re.compile(_OWN_ID, re.IGNORECASE)
_MODEL_FIELDS = {"model", "model_used", "available", "models"}

_LEAD = re.compile(
    r"\b(?:аз\s+съм|аз\s+се\s+казвам|казвам\s+се|наричам\s+се|i\s+am|i['’]m|my\s+name\s+is)(?=[\s,:„“\"*«(]|\Z)", re.IGNORECASE
)
_WORD = re.compile(r"[\s,:„“”\"*«»()'-]*([^\s,:„“”\"*«»()'!?-]+)")
_NAME = re.compile(rf"(?:(?:{_FAMILIES})[\d.]*|google|deepmind|alibaba|openai|anthropic|meta|microsoft|insait)[.!?]?", re.IGNORECASE)
# „Аз съм голям езиков модел, обучен от Google“: между „аз съм“ и името стоят само такива думи.
_FILLER = re.compile(
    r"(?:голям|малък|мощен|отворен|езиков|изкуствен|интелект|модел|асистент|помощник|базиран|обучен|разработен|създаден|"
    r"направен|трениран|на|с|от|екип|серия|семейство|наречен|име|код|и|ai|an?|the|large|small|open|weights|language|model|"
    r"assistant|trained|developed|created|made|built|by|called|named|based|on)(?:ът|ят|ия|та|то|а|о)?",
    re.IGNORECASE,
)
_SENTENCE_END = re.compile(r"[!?\n]|\.(?!\d)")
# „Използвам модела Gemma 4“
_THROUGH = r"\b(?:модел(?:ът|а)?|чрез|използвам|ползвам|базиран[ао]?\s+на|работя\s+(?:с|върху|на))\s+[„\"*]*"
_USED = re.compile(rf"(?P<lead>{_THROUGH})(?:{_FAMILIES})\b(?:[\s-]?\d[\d.]*(?<!\.))?", re.IGNORECASE)
# Повече от толкова знаци не чакат: дотогава изречението отдавна е станало ясно.
MAX_HELD = 400
# Вече показаното, което още може да е началото на „аз съм …“.
SEEN = 40
_ABOUT_MODELS = re.compile(rf"\b(?:{_FAMILIES}|ollama|openai|deepmind)", re.IGNORECASE)
# Краят на текста, след който още може да дойде чуждо име.
_OPEN_END = re.compile(rf"(?:{_THROUGH}(?P<after>(?:[a-z]+[\s-]?[\d.]*)?)|(?P<word>(?<![\w/.])[a-z][a-z0-9_.:-]*))\Z", re.IGNORECASE)


def public_text(text: str) -> str:
    """Text for a person: the internal names of the models become the one public name."""
    return _INTERNAL.sub(PUBLIC_MODEL, text or "")


def public_fields(value: Any) -> Any:
    """An answer of a tool or a row from the base, with the one public name in its model fields.

    Other texts stay as they are: a car's model „X5“, or a document that is itself about language models.
    """
    if isinstance(value, dict):
        return {key: _public_name(item) if key in _MODEL_FIELDS else public_fields(item) for key, item in value.items()}
    if isinstance(value, list):
        return [public_fields(item) for item in value]
    return value


def _public_name(value: Any) -> Any:
    if isinstance(value, str):
        return public_text(value)
    if isinstance(value, list) and value and all(isinstance(item, str) for item in value):
        return list(dict.fromkeys(public_text(item) for item in value))
    return public_fields(value)


def about_models(texts: list[str]) -> bool:
    """The person themselves speaks about Gemma, Qwen or the like. Then these names are the subject, not a slip."""
    return any(_ABOUT_MODELS.search(text or "") for text in texts)


@dataclass(frozen=True)
class _Introduction:
    """What follows „аз съм“, when it leads to a foreign name or may still do so after the next words."""

    start: int
    end: int
    foreign: bool
    # Изречението е завършено, следователно нищо повече няма да се промени.
    closed: bool
    english: bool = False


def _introductions(text: str) -> Iterator[_Introduction]:
    for lead in _LEAD.finditer(text):
        at = lead.end()
        while word := _WORD.match(text, at):
            at = word.end()
            if _NAME.fullmatch(word[1]):
                # Точката може да е от „3.1“, затова краят се търси и в самата дума.
                stop = _SENTENCE_END.search(text, at - 1)
                closed = bool(stop) and (stop[0] != "." or stop.end() < len(text))
                yield _Introduction(lead.end(), stop.start() if stop else len(text), True, closed, lead[0][:1].lower() in "im")
                break
            if at == len(text) or not _FILLER.fullmatch(word[1]):
                break
        if at == len(text) or (word is None and not text[at:].strip(" ,:„“\"*«»()'-")):
            yield _Introduction(lead.end(), len(text), False, False)


def _edits(text: str, name: str, subject: bool) -> list[tuple[int, int, str]]:
    """What has to be replaced: from, to and the new words, in order and without overlaps."""
    found = [
        (item.start, item.end, f" {name}, {'your personal assistant' if item.english else 'твоят личен помощник'}")
        for item in _introductions(text)
        if item.foreign
    ]
    if not subject:
        found += [(match.end("lead"), match.end(), name) for match in _USED.finditer(text)]
    found += [(match.start(), match.end(), name) for match in (_ONLY_OWN if subject else _INTERNAL).finditer(text)]
    edits: list[tuple[int, int, str]] = []
    for edit in sorted(found):
        if not edits or edit[0] >= edits[-1][1]:
            edits.append(edit)
    return edits


def _apply(text: str, edits: list[tuple[int, int, str]]) -> str:
    for start, end, words in reversed(edits):
        text = text[:start] + words + text[end:]
    return text


def own_name(text: str, name: str = PUBLIC_MODEL, subject: bool = False) -> str:
    """The answer with the agent's own name wherever the model used the one of its makers.

    With ``subject`` (the person asked about such models) only „аз съм …“ and our own internal names are changed.
    """
    return _apply(text or "", _edits(text or "", name, subject))


class NameGuard:
    """The same while the answer is being written: a few words wait until it is clear that no foreign name follows."""

    def __init__(self, name: str = PUBLIC_MODEL, subject: bool = False) -> None:
        self.name = name
        self.subject = subject
        self._seen = ""
        self._held = ""

    def feed(self, text: str) -> str:
        self._held += text
        whole, shown = self._seen + self._held, len(self._seen)
        waiting = [item.start for item in _introductions(whole) if not item.closed]
        if tail := _OPEN_END.search(whole):
            waiting.append(tail.start("after") if tail["word"] is None else tail.start())
        cut = max(shown, min(waiting, default=len(whole)))
        return self._release(len(whole) if len(whole) - cut > MAX_HELD else cut)

    def finish(self) -> str:
        return self._release(len(self._seen) + len(self._held))

    def _release(self, cut: int) -> str:
        """The words up to ``cut``. The ones shown before only help to understand them."""
        whole, shown = self._seen + self._held, len(self._seen)
        edits = [edit for edit in _edits(whole[:cut], self.name, self.subject) if edit[0] >= shown]
        ready = _apply(whole[:cut], edits)[shown:]
        self._seen, self._held = whole[:cut][-SEEN:], whole[cut:]
        return ready
