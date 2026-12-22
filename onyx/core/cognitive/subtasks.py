"""Problem solving and planning: one message with several asks becomes ordered subtasks, each with its own result.

The split is by punctuation and Bulgarian connectors, without the model: it is cheap, predictable and leaves the
single-question path exactly as it was. Steps may depend on one another („after“); their order is a topological sort.

The split runs synchronously in the event loop for every chat message, so it is linear in the text and gives up on a
message longer than ``LONGEST``: one such message must never hold up everybody else's chat.

Silence before a false alarm: a cut, a list number or a web check for one part happens only when the evidence is beyond
doubt. Where two readings are possible nothing is done and the whole message goes to the model as before.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID

from core.auto_learn import host_of
from core.textmatch import stems

log = logging.getLogger("onyx.subtasks")

STATUSES = ("pending", "running", "done", "failed")
MOST_PARTS = 5
# По-дълго съобщение никога не е план от пет части: връща се цяло, без да се разглобява.
LONGEST = 4000
_LEAST_STEMS = 2
_SHORT = 70

# „1) … 2) …“ навсякъде след интервал; „1. … 2. …“ само в началото на текста или реда или след край на изречение:
# „Етаж 1. Цена 85 000 €“ и „Вариант 1. Двустаен“ са номера в обикновен текст, не списък.
_ENUM = re.compile(r"(?:(?<=\s)|^)(\d{1,2})\)\s+(?=\S)|(?:^\s*|(?<=[.!?:;])\s+|(?<=\n)\s*)(\d{1,2})\.\s+(?=\S)")
_BULLET = re.compile(r"(?m)^[ \t]*[-•*][ \t]+(?=\S)")
_QUESTION_END = re.compile(r"(?<=\?)[!.]*\s+(?=\S)")
# Думите, с които човекът добавя втора молба към първата.
_JOINER = re.compile(
    r"[,;.!]?\s*\b(?:и\s+също(?:\s+така)?|а\s+също(?:\s+така)?|също\s+така|освен\s+това|отделно\s+от\s+това"
    r"|плюс\s+това|и\s+още\s+нещо|и\s+друго)\b[,:]?\s*",
    re.IGNORECASE,
)
# „Нали така?“, „Така ли?“ е опашка на предишното изречение, не отделна молба.
_TAG_STEMS = stems("нали така ли")
_LEAD = re.compile(
    r"^(?:и\s+също(?:\s+така)?|а\s+също(?:\s+така)?|също\s+така|освен\s+това|отделно\s+от\s+това|плюс\s+това"
    r"|и\s+още\s+нещо|и\s+друго|също|и|а)\b[\s,:]*(?=\S)",
    re.IGNORECASE,
)
# Въпрос, който започва с „или“, е другият вариант на предишния въпрос, не втора молба.
_OR = re.compile(r"^\s*или\b", re.IGNORECASE)
# Молба се познава по въпросителна дума или повелителен глагол. Без такава дума парчето („А общинската такса?“,
# „Той се колебае“) е опашка или увод към съседната молба: при две възможни четения не се реже.
_ASK_WORD = re.compile(
    r"\b(?:колко|как|какъв|каква|какво|какви|кой|коя|кое|кои|кога|къде|откъде|защо|дали|ли|нали|искам|искаме|трябва\s+(?:ми|ни)"
    r"|каж(?:и|ете)|виж(?:те)?|провер(?:и|ете)|проуч(?:и|ете)|потърс(?:и|ете)|намер(?:и|ете)|направ(?:и|ете)|сметн(?:и|ете)"
    r"|изчисл(?:и|ете)|пресметн(?:и|ете)|напиш(?:и|ете)|обясн(?:и|ете)|покаж(?:и|ете)|разкаж(?:и|ете)|дай(?:те)?"
    r"|предлож(?:и|ете)|помогн(?:и|ете)|сравн(?:и|ете)|опиш(?:и|ете))\b",
    re.IGNORECASE,
)
# Сума, процент, срок или квадратура с число: „85 000 €“, „2,9%“, „25 години“, „62 кв.м“. Част с такива числа носи
# офертата на човека, не въпрос към света.
_OWN_FIGURE = re.compile(r"\d\s*(?:%|€|\$|лв\.?|лева|евро|долар\w*|год(?:ини|\.)|кв\.?\s?м\b|м²|m2\b)", re.IGNORECASE)
# Причините на research_need, при които проверката е извън съмнение.
_SURE_REASONS = ("изрична молба за проверка", "точен факт за проверка")


class PlanError(ValueError):
    """A plan that cannot be carried out as given. The message is for the person, in Bulgarian."""


# --------------------------------------------------------------------------- splitting


def split(message: str) -> list[str]:
    """The distinct asks in one message, each as its own text. One ask gives one item: the message itself."""
    text = (message or "").strip()
    if not text:
        return []
    if len(text) > LONGEST:
        return [text]
    parts = _enumerated(text) or _bulleted(text) or _by_questions(text)
    parts = _merged_short(parts)
    if len(parts) > MOST_PARTS:
        parts = [*parts[: MOST_PARTS - 1], " ".join(parts[MOST_PARTS - 1 :])]
    if len(parts) < 2:
        return [text]
    return [_tidy(part) for part in parts]


def _enumerated(text: str) -> list[str]:
    marks = list(_ENUM.finditer(text))
    numbers = [int(mark.group(1) or mark.group(2)) for mark in marks]
    styles = {mark.group(1) is None for mark in marks}
    # Един стил („1) 2)“ или „1. 2.“) и номерата поред: иначе числата са част от текста.
    if len(marks) < 2 or len(styles) > 1 or numbers != list(range(1, len(marks) + 1)):
        return []
    parts = [text[mark.end() : (marks[index + 1].start() if index + 1 < len(marks) else len(text))] for index, mark in enumerate(marks)]
    return _with_lead(text[: marks[0].start()], parts)


def _bulleted(text: str) -> list[str]:
    marks = list(_BULLET.finditer(text))
    if len(marks) < 2:
        return []
    parts = [text[mark.end() : (marks[index + 1].start() if index + 1 < len(marks) else len(text))] for index, mark in enumerate(marks)]
    return _with_lead(text[: marks[0].start()], parts)


def _with_lead(lead: str, parts: list[str]) -> list[str]:
    """The words before a list: a short heading ending in „:“ belongs to every item, anything else to the first."""
    lead = " ".join(lead.split())
    parts = [" ".join(part.split()) for part in parts]
    if not lead:
        return parts
    if lead.endswith(":") and len(lead.split()) <= 10:
        return [f"{lead} {part}" for part in parts]
    return [f"{lead} {parts[0]}", *parts[1:]]


def _by_questions(text: str) -> list[str]:
    """Sentences that end in a question mark and say what they ask are asks; any other sentence belongs to the ask next to it."""
    pieces: list[tuple[str, bool]] = []
    for sentence in _QUESTION_END.split(" ".join(text.split())):
        if not sentence.strip():
            continue
        cut = _by_joiners(sentence)
        if len(cut) > 1:
            pieces.extend((piece, asks(piece)) for piece in cut)
        else:
            pieces.append((sentence.strip(), "?" in sentence and asks(sentence)))
    return _glued(pieces)


def asks(text: str) -> bool:
    """Whether the text asks for something on its own: a question word or a request verb. „А общинската такса?“ does not."""
    return bool(_ASK_WORD.search(text or ""))


def worth_checking(text: str, reason: str) -> bool:
    """Whether one part of a message is read on the web: only when the need is beyond doubt.

    An explicit request or a named fact always is. A question that carries the person's own figures („Лихвата е 2,9%
    или 3,5%?“) is their offer, not a fact about the world: it is left to the model, which can still look it up itself.
    """
    return reason in _SURE_REASONS or not _OWN_FIGURE.search(text or "")


def _by_joiners(sentence: str) -> list[str]:
    """„… и също …“ cuts the sentence only when both sides say something on their own.

    Linear: the text between two connectors is stemmed once; the left side is a running set, the right side is the
    next span.
    """
    marks = list(_JOINER.finditer(sentence))
    if not marks:
        return [sentence.strip()] if sentence.strip() else []
    # Стъблата на всеки отрязък между две връзки, по веднъж: отрязъкът след връзка i е spans[i + 1].
    starts = [0, *(mark.end() for mark in marks)]
    ends = [*(mark.start() for mark in marks), len(sentence)]
    spans = [stems(sentence[begin:end]) for begin, end in zip(starts, ends)]
    parts: list[str] = []
    start = 0
    left = set(spans[0])
    for index, mark in enumerate(marks):
        right = spans[index + 1]
        if mark.start() > start and len(left) >= _LEAST_STEMS and len(right) >= _LEAST_STEMS:
            parts.append(sentence[start : mark.start()].strip())
            start = mark.end()
            left = set(right)
        else:
            # Без разрез връзката и дясната страна остават в лявата за следващата проверка.
            left.update(stems(mark.group(0)))
            left.update(right)
    parts.append(sentence[start:].strip())
    return [part for part in parts if part]


def _glued(pieces: list[tuple[str, bool]]) -> list[str]:
    """Text that is not an ask joins the next ask as its lead-in, or the previous one when it comes last."""
    parts: list[str] = []
    lead = ""
    for text, ask in pieces:
        if not ask or (_OR.match(text) and parts):
            # „Или да изчакам още месец?“ е вариант на предишния въпрос и остава с него.
            if ask:
                parts[-1] = " ".join(piece for piece in (parts[-1], lead, text) if piece)
                lead = ""
            else:
                lead = f"{lead} {text}".strip()
            continue
        parts.append(f"{lead} {text}".strip())
        lead = ""
    if lead:
        if parts:
            parts[-1] = f"{parts[-1]} {lead}"
        else:
            parts.append(lead)
    return parts


def _merged_short(parts: list[str]) -> list[str]:
    """„А ти?“ and „Нали така?“ are not asks of their own: they stay with the question next to them.

    Linear: every piece is stemmed once; what is carried forward keeps its stems in a running set.
    """
    merged: list[str] = []
    carry = ""
    carried: set[str] = set()
    for part in parts:
        carried.update(stems(part) - _TAG_STEMS)
        part = f"{carry} {part}".strip()
        carry = ""
        if len(carried) < _LEAST_STEMS:
            if merged:
                merged[-1] = f"{merged[-1]} {part}"
                carried = set()
            else:
                carry = part
            continue
        merged.append(part)
        carried = set()
    if carry and merged:
        merged[-1] = f"{merged[-1]} {carry}"
    elif carry:
        merged.append(carry)
    return merged


def _tidy(part: str) -> str:
    text = _LEAD.sub("", " ".join(part.split()), count=1).strip() or part.strip()
    return text[0].upper() + text[1:] if text and text[0].islower() else text


# --------------------------------------------------------------------------- ordering


def order(steps: Iterable[Any]) -> list[str]:
    """Ids of the steps so that each comes after the steps it waits for. Ties keep the given order.

    A step is a ``Step`` or a dict with ``id`` and optional ``after``. An unknown id or a cycle is a ``PlanError``.
    """
    rows = [_step_of(step) for step in steps]
    ids = [row.id for row in rows]
    repeated = next((item for item in ids if ids.count(item) > 1), None)
    if repeated is not None:
        raise PlanError(f"Стъпката „{repeated}“ е дадена два пъти.")
    for row in rows:
        for dependency in row.after:
            if dependency not in ids:
                raise PlanError(f"Стъпката „{row.id}“ чака непозната стъпка „{dependency}“.")
    ordered: list[str] = []
    waiting = list(rows)
    while waiting:
        ready = next((row for row in waiting if all(dependency in ordered for dependency in row.after)), None)
        if ready is None:
            stuck = ", ".join(f"„{row.id}“" for row in waiting)
            raise PlanError(f"Стъпките {stuck} се чакат една друга в кръг и не могат да се подредят.")
        ordered.append(ready.id)
        waiting.remove(ready)
    return ordered


def _step_of(step: Any) -> Step:
    if isinstance(step, Step):
        return step
    if not isinstance(step, dict) or not str(step.get("id") or "").strip():
        raise PlanError("Всяка стъпка трябва да има id.")
    after = step.get("after") or ()
    after = (after,) if isinstance(after, str) else tuple(str(item) for item in after)
    return Step(id=str(step["id"]), text=str(step.get("text") or ""), after=after)


# --------------------------------------------------------------------------- the plan


@dataclass
class Step:
    id: str
    text: str
    after: tuple[str, ...] = ()
    status: str = "pending"
    # Какво се събра за тази част: източници, сметка или защо не стана.
    result: str = ""


@dataclass
class Plan:
    steps: list[Step]
    title: str = ""

    def __post_init__(self) -> None:
        # Стъпките стоят в реда на изпълнение, за да сочат номерата на екрана и в картата едно и също.
        self.steps = self.ordered()

    @classmethod
    def from_message(cls, message: str) -> Plan | None:
        """A plan only when the message holds at least two distinct asks."""
        parts = split(message)
        if len(parts) < 2:
            return None
        title = " ".join((message or "").split())
        return cls([Step(id=f"part-{index}", text=part) for index, part in enumerate(parts, start=1)], title=_shorten(title, 60))

    def ordered(self) -> list[Step]:
        by_id = {step.id: step for step in self.steps}
        return [by_id[step_id] for step_id in order(self.steps)]

    def start(self, step: Step) -> None:
        step.status = "running"

    def finish(self, step: Step, result: str = "") -> None:
        step.status, step.result = "done", result

    def fail(self, step: Step, reason: str = "") -> None:
        step.status, step.result = "failed", reason

    @property
    def finished(self) -> bool:
        return all(step.status in {"done", "failed"} for step in self.steps)

    @property
    def gathered(self) -> bool:
        """Whether preparing any part brought something: a calculation, a web check or at least an attempt that failed."""
        return any(step.result for step in self.steps)

    def progress(self, step: Step) -> str:
        """„Част 2 от 3: …“ for the screen while the part is being prepared."""
        number = self.steps.index(step) + 1
        return f"Част {number} от {len(self.steps)}: {_shorten(step.text, _SHORT)}"

    def as_dict(self) -> dict[str, Any]:
        return {
            "ids": [step.id for step in self.steps],
            "texts": [step.text for step in self.steps],
            "statuses": [step.status for step in self.steps],
            "results": [step.result for step in self.steps],
        }

    def as_card(self) -> dict[str, Any]:
        """The plan as the Studio's plan card: one stage, a subtask per part, ticked when the part is ready."""
        return {
            "type": "plan_accordion",
            "title": f"План: {self.title}",
            "subtitle": "Частите на въпроса и докъде е стигнал отговорът",
            "stages": [
                {
                    "title": "Части на въпроса",
                    "icon": "1",
                    "subtasks": [
                        {
                            "id": step.id,
                            "text": f"{step.text} (не се подготви)" if step.status == "failed" else step.text,
                            "done": step.status == "done",
                        }
                        for step in self.steps
                    ],
                }
            ],
        }

    def prompt(self) -> str:
        """The block for the model: the parts in order, with what was gathered for each."""
        lines = [
            f"Въпросът на човека има {len(self.steps)} части. Отговори на всяка поред, отделена и с нейния номер, "
            "без да пропускаш нито една. Ако за някоя част нямаш потвърдени данни, кажи го точно при нея."
        ]
        for number, step in enumerate(self.steps, start=1):
            if step.status == "failed":
                note = step.result or "подготовката не успя"
                note = f"{note}: отговори само с това, което знаеш сигурно, и кажи, че не е проверено"
            else:
                note = step.result or "без проучване: отговори с това, което знаеш сигурно"
            lines.append(f"{number}. {step.text} ({note})")
        return "\n".join(lines)


def make_plan(message: str) -> Plan | None:
    return Plan.from_message(message)


async def run_plan(
    plan: Plan,
    work: Callable[[Step], Awaitable[str]],
    emit: Callable[[dict[str, Any]], None],
    show: Callable[[bool], None],
) -> None:
    """Every step in order; ``work`` prepares one part and returns its result. A failed part is marked, the rest go on.

    ``show(final)`` is called before every part for progress and once more, with ``final=True``, when all are ready.
    """
    for step in plan.ordered():
        plan.start(step)
        emit({"status": plan.progress(step)})
        show(False)
        try:
            plan.finish(step, await work(step))
        except Exception:  # noqa: BLE001 - останалите части и общият отговор продължават
            log.exception("частта от въпроса не се подготви")
            plan.fail(step, "подготовката на тази част не успя")
    show(True)


def research_note(research: Any) -> str:
    """One line on what a web check brought for a part: the hosts read, or why nothing came."""
    hosts = list(dict.fromkeys(host_of(page.url) for page in research.pages if host_of(page.url)))
    if hosts:
        return f"проучено: {', '.join(hosts)}"
    return str(research.message or "проверката в интернет не даде резултат")


class PlanCard:
    """The plan in the Studio's plan card, when a card store is there. Without one nothing is shown and nothing fails.

    The row is written once, when the plan is final: progress goes through the stream, not through the database.
    """

    def __init__(self, store: Any | None, conversation_id: str | None, agent_id: str | None) -> None:
        self.store = store
        self.conversation_id = conversation_id
        self.agent_id = agent_id
        self.card_id: str | None = None

    def show(self, plan: Plan, final: bool = True) -> dict[str, Any] | None:
        if self.store is None or not final:
            return None
        try:
            if self.card_id is None:
                row = self.store.create(plan.as_card(), conversation_id=self.conversation_id, topic=plan.title, agent_id=self.agent_id)
                self.card_id = str(row["id"])
            else:
                row = self.store.save_payload(self.card_id, plan.as_card())
        except Exception:  # noqa: BLE001 - картата е само показ, отговорът не зависи от нея
            log.warning("планът не се записа като карта", exc_info=True)
            return None
        return _plain(row) if row else None


def _plain(row: dict[str, Any]) -> dict[str, Any]:
    return {
        key: str(value) if isinstance(value, UUID) else value.isoformat() if isinstance(value, datetime) else value
        for key, value in row.items()
    }


def _shorten(text: str, limit: int) -> str:
    text = " ".join((text or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


__all__ = [
    "LONGEST", "MOST_PARTS", "STATUSES", "Plan", "PlanCard", "PlanError", "Step", "asks", "make_plan", "order", "research_note",
    "run_plan", "split", "worth_checking",
]
