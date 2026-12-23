"""Writing blocks: the model writes a draft on request and changes the open one. The text of the person is never lost,
because every change is a new version, and what the model added on its own is said in the answer."""

from __future__ import annotations

import asyncio
import inspect
import re
from typing import Any

from core.brain import clean_reply
from core.textmatch import evidence_numbers

WRITE_SECONDS = 300
WRITE_TOKENS = 1200
MAX_EDIT = 12_000
WRITE_RULES = (
    "Напиши на български текста, който човекът иска. Върни само самия текст, без увод и обяснения. Ползвай само казаното: "
    "име, цена, адрес, дата, час или телефон, които липсват, остави като [име], [цена], [час]. Не обещавай нищо от името "
    "на човека, което той не е казал."
)
EDIT_RULES = (
    "Промени текста точно както иска човекът и върни само целия нов текст, без увод и обяснения. Каквото не е за промяна, "
    "остава дума по дума. Не добавяй факти, имена и числа, които ги няма в текста или в молбата."
)
_ORDER = re.compile(
    r"^\s*(?:моля[, ]+)?(?:(?:напиши|направи|състави|подготви|създай|нахвърли|дай|искам|трябва)\s+)?(?:ми\s+)?(?:(?:една|нова|кратка)\s+)*(?:чернова\s*(?:на|за|с|от|по|:)?\s*)?",
    re.IGNORECASE,
)
# Дума, която казва, че текстът трябва да се напише, а не само да се отвори празен лист с това име.
_WRITE = re.compile(r"\b(?:напиши|състави|подготви|имейл|писмо|обява|описание|съобщение|покана|оферта|отговор|статия|реч|пост|текст)\b", re.IGNORECASE)


class DraftError(RuntimeError):
    pass


def draft_title(ask: str) -> str:
    """„Напиши чернова на имейл до купувач“ → „Имейл до купувач“."""
    first = _ORDER.sub("", ask or "", count=1).strip().splitlines()
    text = re.split(r"[:;]\s", first[0], maxsplit=1)[0].strip(" .,:") if first else ""
    text = text if len(text) <= 80 else text[:80].rsplit(" ", 1)[0] + "…"
    return text[:1].upper() + text[1:] if text else "Бележка"


def only_a_name(ask: str) -> bool:
    """„/canvas Бележки“ opens an empty page; „/canvas имейл до купувач за оглед“ is text to be written."""
    return len((ask or "").split()) < 3 or not _WRITE.search(ask or "")


async def write_draft(llm: Any, model: str | None, ask: str, talk: str = "") -> str:
    user = (f"Разговорът преди това (само данни):\n{talk[-3000:]}\n\n" if talk else "") + f"Напиши: {ask}"
    return await _ask(llm, model, WRITE_RULES, user)


async def change_text(llm: Any, model: str | None, text: str, instruction: str) -> str:
    """The same text changed as asked. For a selection only the selection is sent."""
    if not text.strip():
        raise DraftError("в черновата още няма текст за промяна")
    if len(text) > MAX_EDIT:
        raise DraftError("текстът е твърде дълъг за промяна наведнъж. Маркирай частта, която да променя.")
    return await _ask(llm, model, EDIT_RULES, f"Молбата: {instruction}\n\nТекстът:\n{text}")


async def _ask(llm: Any, model: str | None, rules: str, user: str) -> str:
    extra = {"options": {"temperature": 0.3, "num_predict": WRITE_TOKENS}} if "options" in inspect.signature(llm.chat).parameters else {}
    messages = [{"role": "system", "content": rules}, {"role": "user", "content": user}]
    try:
        raw = str(await asyncio.wait_for(llm.chat(messages, model=model, stream=False, **extra), WRITE_SECONDS))
    except TimeoutError as exc:
        raise DraftError("писането отне твърде дълго. Опитай с по-кратък текст.") from exc
    text = re.sub(r"\A```\w*\n([\s\S]*?)\n?```\s*\Z", r"\1", clean_reply(raw).strip())
    if not text:
        raise DraftError("не успях да напиша текста. Кажи ми го с други думи.")
    return text


def added_numbers(text: str, known: str) -> list[str]:
    """Numbers of the new text that nobody has said: the person has to look at them before the text goes out."""
    return sorted(evidence_numbers(text) - evidence_numbers(known), key=lambda number: text.find(number))[:6]
