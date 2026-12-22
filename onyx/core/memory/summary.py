"""A long conversation keeps its beginning as a short summary, so nothing vanishes when old messages leave the prompt."""

from __future__ import annotations

import asyncio
import inspect
import logging
import re
from typing import Any
from uuid import UUID

from core.brain import clean_reply
from core.llm import MATERIAL
from core.memory.payload import history_messages, result_text
from core.textmatch import evidence_numbers

log = logging.getLogger("onyx.memory")

SUMMARY_LIMIT = 1500
SUMMARY_SECONDS = 150
# Колко още съобщения се включват предварително, за да не се иска ново обобщение на всеки ход.
AHEAD = 6
# Мястото за следващия въпрос на човека.
NEXT_QUESTION = 600

SUMMARY_PROMPT = """Обобщи накратко разговора между човека и Onyx, за да може да продължи и без първите съобщения.
Напиши най-много 10 къси реда на български. Запази: какво търси и иска човекът, имена, адреси, суми, срокове и други числа
точно както са казани, взетите решения и отворените въпроси. Ако има обобщение отпреди, включи и важното от него.
Не добавяй нищо, което не е казано. Върни само редовете с обобщението."""


def summary_prompt(summary: str) -> str:
    return f"{MATERIAL} Обобщение на по-ранната част от този разговор:\n{summary}" if summary else ""


def window(total: int, limit: int, covered: int = 0) -> int:
    """How many of the last messages are read. It moves in steps, so the model can reuse what it has already read.

    Messages that no summary covers yet are taken along for a while instead of being lost.
    """
    size = limit + max(0, total - limit) % 8
    return max(size, min(total - covered, size + 16))


async def roll_summary(
    db: Any,
    llm: Any,
    session_id: UUID,
    limit: int,
    room: int,
    model: str | None = None,
    messages: list[dict[str, str]] | None = None,
    seen: int = 0,
    reply: str = "",
) -> bool:
    """Summarize what the next question will no longer see. At most one call to the model, and only when something leaves.

    With the chat messages given, which hold the last `seen` rows, the model goes on from what it has already read.
    That is seconds instead of a minute.
    """
    if not hasattr(db, "get_session_summary"):
        return False
    state = db.get_session_summary(session_id)
    total = db.count_messages(session_id)
    rows = db.list_messages(session_id, limit=max(total - state["count"], 1))
    # Прозорецът тук е обичайният. Разширеният в window() е само докато обобщението закъснява.
    upcoming = [*rows[-(window(total + 1, limit, total + 1) - 1) :], {"role": "user", "content": "x" * NEXT_QUESTION}]
    left_out = total - (history_messages(upcoming, room)[1] - 1)
    if left_out <= state["count"]:
        return False
    covered = min(total, left_out + AHEAD)
    old = rows[: covered - state["count"]]
    if messages and seen >= len(rows) - 1:
        # Цялата непокрита част вече е в заявката, заедно с обобщението отпреди.
        covered = total
        prompt = [
            *messages,
            {"role": "assistant", "content": reply},
            {"role": "user", "content": f"{MATERIAL} Служебна задача, не е от човека. {SUMMARY_PROMPT}"},
        ]
    else:
        prompt = [{"role": "system", "content": SUMMARY_PROMPT}, {"role": "user", "content": _script(state["summary"], old)}]
    try:
        raw = await asyncio.wait_for(ask_text(llm, prompt, model, 420), SUMMARY_SECONDS)
    except Exception:  # noqa: BLE001 - без обобщение старите съобщения остават за следващия опит
        log.warning("разговорът не се обобщи", exc_info=True)
        return False
    source = [state["summary"], *(f"{row.get('content')}\n{result_text(row)}" for row in rows)]
    text = grounded(clean_reply(raw), "\n".join(source))
    if not text:
        return False
    db.set_session_summary(session_id, text, covered)
    return True


async def ask_text(llm: Any, messages: list[dict[str, str]], model: str | None, num_predict: int) -> str:
    extra = {"options": {"temperature": 0, "num_predict": num_predict}} if "options" in inspect.signature(llm.chat).parameters else {}
    return str(await llm.chat(messages, model=model, stream=False, **extra))


def grounded(text: str, source: str) -> str:
    """The summary without lines whose numbers nobody has said."""
    known = evidence_numbers(source)
    lines = []
    for line in text.splitlines():
        bare = re.sub(r"^\s*(?:\d+[.)]|[-*•])\s*", "", line).strip()
        if bare and evidence_numbers(bare) <= known:
            lines.append(f"- {bare}")
    while lines and len("\n".join(lines)) > SUMMARY_LIMIT:
        lines.pop()
    return "\n".join(lines)


def _script(summary: str, rows: list[dict[str, Any]]) -> str:
    lines = [f"Обобщение отпреди:\n{summary}\n"] if summary else []
    for row in rows:
        who = "Човекът" if row.get("role") == "user" else "Onyx"
        shown = result_text(row)
        lines.append(f"{who}: {str(row.get('content') or '')[:900]}" + (f"\n(показано: {shown[:400]})" if shown else ""))
    text = "\n".join(lines)
    return text if len(text) <= 14000 else f"{text[:14000]} …"
