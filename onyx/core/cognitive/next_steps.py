"""Planning: the plan of a conversation, what of it is done and what comes next.

No model call is spent here. When the person asks for a plan, the model writes it in its one ordinary answer; the CODE
reads the numbered steps out of that answer and keeps them as a card with ticks. Later „готово, снимките са направени“
ticks the one step it names, a finished sum or web check ticks the step it answers, and „какво следва?“ puts the goal,
the finished and the open steps before the model. Whatever is not certain changes nothing: a step stays open.
"""

from __future__ import annotations

import logging
import re
from typing import Any

from core.cognitive.subtasks import FAILED_MARK, _plain, _shorten, pieces
from core.textmatch import stems

log = logging.getLogger("onyx.next_steps")

FEWEST_STEPS, MOST_STEPS, STEP_CHARS = 3, 20, 160

# „План на апартамента“ и „погасителен план“ са документи, не стъпки към цел.
_DRAWING = re.compile(r"\bплан\w*\s+на\s+(?:апартамент|етаж|къщ|имот|сград|жилищ|парцел)|\b(?:погасител\w+|застроител\w+|кадастр\w+|тарифн\w+|абонаментн\w+)\s+план", re.IGNORECASE)
_WANTS_PLAN = re.compile(
    r"\b(?:направи|състави|дай|напиши|подготви|изготви|предложи|разработи|създай|искам|трябва\s+ми|нужен\s+ми\s+е|помогни\s+ми\s+с)\b[^.?!\n]{0,40}\bплан(?:а|че)?\b"
    r"|\bстъпка\s+по\s+стъпка\b|\bпо\s+стъпки\b|\b(?:какви|кои)\s+са\s+(?:следващите\s+)?стъпките\b"
    r"|\b(?:дай|изброй|опиши|напиши|кажи)\s+(?:ми\s+)?(?:следващите\s+)?стъпки(?:те)?\b"
    r"|\bкакво\s+(?:трябва\s+)?да\s+направ(?:я|им)\s*,?\s+за\s+да\b",
    re.IGNORECASE,
)
_ASKS_NEXT = re.compile(
    r"\bкакво\s+(?:ми\s+|ни\s+)?(?:следва|остава)\b(?!\s+(?:от|за)\s+(?!план))|\bдо\s*къде\s+(?:сме|съм|стигнах\w*)\b"
    r"|\bследващата\s+(?:стъпка|задача)\b|\bкакво\s+(?:да\s+)?(?:на)?прав(?:я|им)\s+(?:сега|след\s+това|(?:по-)?нататък|оттук)\b"
    r"|\bпродължи\w*\s+(?:с|по)\s+плана\b|\bпродължаваме\s+(?:с|по)\s+плана\b|\bкак\s+върви\s+планът\b|\bпокажи\s+(?:ми\s+)?плана\b",
    re.IGNORECASE,
)
_NEXT_WORDS = 14
# Свършено: „готово“, „направих“, „подписахме“, „са извадени“.
_DONE = re.compile(
    r"\bготов[аио]?\b|\b\w{3,}[аеияоу]х(?:ме)?\b|\bвзе(?:х|хме)\b|\b(?:мина|приключи|свърши)(?:ха)?\b(?!\s+(?:през|покрай|време))|\b(?:е|са)\s+(?:вече\s+)?\w{3,}(?:[аея]н|[аея]н[аои]|ят[аои]?)\b|\bвече\s+(?:е|са|има(?:м|ме)?)\b",
    re.IGNORECASE,
)
# Отказ, намерение, начало, забравено, чуждо или бъдещо: стъпката остава отворена.
_NOT_DONE = re.compile(
    r"\?|\b(?:не|ли|няма\w*|нито|ще|да|ако|когато|щом|почти|още|утре|скоро|без|забрав\w*|пропусн\w*|отлож\w*|отмен\w*|изгуб\w*|загуб\w*|започ\w*|почн\w*|чакам\w*"
    r"|остав\w*|опит\w*|пробв\w*|пит[ах]\w*|мислех\w*|иска\w*|трябва\w*|частично|половин\w*)\b",
    re.IGNORECASE,
)
# Такъв глагол стига за всяка стъпка; друг („видях обявата“) трябва да е и в самата стъпка.
_ANY_WORK = ("гото", "напр", "свър", "прик", "взе", "уред", "опра", "изпъ", "завъ", "вече", "мина")
_ASIDE = re.compile(r"\b(?:здравей\w*|оникс|onyx|вече|всичк\w+|днес|вчера|сутринта|най-после|най-накрая|супер|добре|ок|сме|съм|със)\b", re.IGNORECASE)
_ALL_DONE = re.compile(r"^\W*(?:(?:свърших(?:ме)?|направих(?:ме)?|приключих(?:ме)?)\s+всичко|всичко\s+(?:вече\s+)?е\s+(?:готово|свършено|направено)|всички\s+стъпки\s+са\s+(?:готови|свършени))\W*$", re.IGNORECASE)
_BARE_DONE = re.compile(r"^\W*(?:(?:да|ок|добре|супер)\W+)?(?:готово|готова\s+съм|готов\s+съм|свърших|направих\s+го|приключих)\W*$", re.IGNORECASE)
_ORDINALS = {"първ": 1, "втор": 2, "трет": 3, "четвърт": 4, "пет": 5, "шест": 6, "седм": 7, "осм": 8}
_STEP_NUMBER = re.compile(
    rf"\bстъпк\w+\s+(?P<a>\d{{1,2}})(?:\s*(?P<to>и|,|-|–|до)\s*(?P<b>\d{{1,2}}))?|\b(?P<word>{'|'.join(_ORDINALS)})\w*\s+стъпка\b", re.IGNORECASE
)
_LOOKS_UP = re.compile(r"^\W*(?:провер|изчисл|сметн|пресметн|намер|проуч|уточн|определ|виж|разбер|потърс|прецен)\w*", re.IGNORECASE)
_NUMBERED = re.compile(r"^\s{0,3}(?:#{1,4}\s*)?(?:\*\*|__)?(?:стъпка\s+)?(?P<n>\d{1,2})[.):]\s*(?P<text>\S.*)$", re.IGNORECASE)

PLAN_RULE = (
    "Човекът иска план. Дай го като номериран списък (1., 2., 3.) от 3 до 8 кратки стъпки, всяка започва с действие. "
    "Тръгни от целта и от вече известното в разговора: готовото не го повтаряй, а липсващото сложи като ранна стъпка „Уточни …“. "
    "Не измисляй срокове, цени и имена."
)


# --------------------------------------------------------------------------- what the person says


def wants_plan(message: str) -> bool:
    """„Направи ми план за продажбата“ or „стъпка по стъпка“, not the drawing of a flat or a repayment schedule."""
    return bool(_WANTS_PLAN.search(message or "")) and not _DRAWING.search(message or "")


def asks_next(message: str) -> bool:
    """„Какво следва?“, „Докъде стигнахме?“: a short question about the plan, not „Какво остава от сумата?“."""
    return len((message or "").split()) <= _NEXT_WORDS and bool(_ASKS_NEXT.search(message or ""))


def reports(message: str) -> list[str]:
    """What the person says is finished, a sentence each; „Снимките са готови, какво следва?“ gives its first half."""
    said = [piece.rpartition(",")[0] if piece.endswith("?") else piece for part in pieces(message) for piece in re.split(r",?\s+но\s+", part)]
    return [piece for piece in said if _DONE.search(piece) and not _NOT_DONE.search(piece)]


# --------------------------------------------------------------------------- the plan


def steps_of(reply: str) -> list[str]:
    """The longest numbered list of the answer, a short line per step. Empty when there is no list of at least three."""
    runs: list[list[str]] = [[]]
    for line in (reply or "").splitlines():
        found = _NUMBERED.match(line)
        if not found:
            continue
        if int(found["n"]) != len(runs[-1]) + 1:
            runs.append([])
        if int(found["n"]) == len(runs[-1]) + 1:
            runs[-1].append(_step_text(found["text"]))
    best = max(runs, key=len)
    return best if FEWEST_STEPS <= len(best) <= MOST_STEPS and all(best) else []


def _step_text(text: str) -> str:
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"\*\*|__|`", "", text).strip()
    if len(text) > STEP_CHARS:
        text = re.split(r"(?<=\w{3}[.;])\s", text, maxsplit=1)[0]
    return _shorten(text, STEP_CHARS).rstrip(" :")


def goal_of(message: str) -> str:
    """„Направи ми план за продажба на апартамента“ gives „продажба на апартамента“."""
    text = " ".join((message or "").split())
    goal = re.split(r"\bплан(?:а|че)?\s+(?:за\s+)?|\bза\s+да\s+|\bстъпките\s+(?:за\s+)?", text, maxsplit=1, flags=re.IGNORECASE)[-1]
    goal = re.split(r"(?<=\w{3})[.!?]\s", goal, maxsplit=1)[0].strip(" .!?,:")
    return goal if len(goal) >= 4 else text


def plan_card(goal: str, steps: list[str]) -> dict[str, Any]:
    return {
        "type": "plan_accordion",
        "title": f"План: {_shorten(goal, 60)}",
        "subtitle": "Отмятай готовото или ми кажи какво си свършил(а)",
        "stages": [
            {"title": "Стъпки", "icon": "1", "subtasks": [{"id": f"step-{index}", "text": text, "done": False} for index, text in enumerate(steps, start=1)]}
        ],
    }


def tasks(payload: dict[str, Any]) -> list[dict[str, Any]]:
    return [task for stage in payload.get("stages") or [] for task in stage.get("subtasks") or []]


def opened(payload: dict[str, Any]) -> list[dict[str, Any]]:
    return [task for task in tasks(payload) if not task.get("done")]


def finished_by(message: str, payload: dict[str, Any], last_answer: str = "") -> list[dict[str, Any]]:
    """The open steps the person says are finished: by number, by the words only one step has, or a bare „готово“ right
    after the answer that named the next step. Nothing when two steps fit equally well."""
    found: list[dict[str, Any]] = []
    every, still = tasks(payload), opened(payload)
    for report in reports(message):
        if number := _STEP_NUMBER.search(report):
            first = int(number["a"]) if number["a"] else _ORDINALS[number["word"].lower()]
            last = int(number["b"]) if number["b"] else first
            wanted = range(first, last + 1) if number["to"] in {"-", "–", "до"} else (first, last)
            found += [every[place - 1] for place in wanted if 0 < place <= len(every)]
        elif _ALL_DONE.match(report):
            found += still
        elif _BARE_DONE.match(report):
            found += still[:1] if still and " ".join(still[0]["text"].split()) in " ".join(last_answer.split()) else []
        else:
            found += _named_in(report, still, stems(str(payload.get("title") or "")))
    return [task for index, task in enumerate(found) if not task.get("done") and task not in found[:index]]


def _named_in(report: str, steps: list[dict[str, Any]], goal: set[str]) -> list[dict[str, Any]]:
    """„Обявата и снимките са готови“ names two steps; „Договорът с наемателя е подписан“ is about something else.

    A word of the goal itself („апартаментът е готов“) names no step. The verb must be of the step too, unless it says
    only that work was finished.
    """
    # „Избрах“ и „избери“, „видях“ и „виж“ са един глагол.
    verbs = {re.sub(r"бра(?:х(?:ме)?)?$", "бер", word.lower())[:4] for said in _DONE.findall(report) for word in re.findall(r"\w{3,}", said)}
    verbs |= {"виж"} if "видя" in verbs else set()
    things = stems(_ASIDE.sub(" ", _DONE.sub(" ", report)))
    words = [stems(step["text"]) - goal for step in steps]
    unknown = [thing for thing in things if thing not in goal and not any(thing in own for own in words)]
    if not things - goal or len(unknown) > 1:
        return []
    same_verb = [bool(verbs & {word[:4].lower() for word in re.findall(r"\w{3,}", step["text"])}) for step in steps]
    places = [{index for index, own in enumerate(words) if thing in own} for thing in things - goal if thing not in unknown]
    if not unknown and all(len(place) == 1 for place in places):
        named = sorted(set().union(*places))
    else:
        scores = sorted(((len(things & own) + same_verb[index] / 2, index) for index, own in enumerate(words)), reverse=True)
        clear = scores[0][0] >= (2 if unknown else 1) and (len(scores) == 1 or scores[0][0] > scores[1][0])
        named = [scores[0][1]] if clear else []
    known = any(verb.startswith(_ANY_WORK) for verb in verbs)
    return [steps[index] for index in named if known or same_verb[index]]


def answered_by(message: str, payload: dict[str, Any]) -> list[dict[str, Any]]:
    """The step „Провери митото за кола от САЩ“ once that very thing was looked up or computed for the person."""
    return _only_match(message, [task for task in opened(payload) if _LOOKS_UP.match(task["text"])], least=2)


def supplied(tool: str, payload: dict[str, Any]) -> list[dict[str, Any]]:
    """The parts that waited for a missing number, once the calculator they needed gave its result."""
    return [task for task in opened(payload) if task.get("tool") == tool]


def _same_word(one: str, other: str) -> bool:
    """„кредита“ and „кредит“ end in different stems („кред“, „креди“); the shorter one is the start of the other."""
    return one == other or min(len(one), len(other)) > 3 and (one.startswith(other) or other.startswith(one))


def _only_match(text: str, steps: list[dict[str, Any]], least: int = 1) -> list[dict[str, Any]]:
    said = stems(text)
    scores = sorted(((sum(any(_same_word(word, other) for other in said) for word in stems(step["text"])), index) for index, step in enumerate(steps)), reverse=True)
    if not scores or scores[0][0] < least or (len(scores) > 1 and scores[1][0] == scores[0][0]):
        return []
    return [steps[scores[0][1]]]


def plan_block(payload: dict[str, Any], ticked: list[dict[str, Any]], asked: bool) -> str:
    """What the model is told about the plan: the goal, the finished steps with their results, the open ones, the next."""
    every, still = tasks(payload), opened(payload)
    ready = [f"{task['text']}{f' ({note})' if (note := task.get('note')) else ''}" for task in every if task.get("done")]
    lines = [f"Планът на този разговор – {payload.get('title') or 'План'}: готови {len(ready)} от {len(every)} стъпки."]
    if ticked:
        lines.append("Човекът току-що каза, че е готово и е отбелязано: " + "; ".join(task["text"] for task in ticked) + ".")
    if ready:
        lines.append("Готово: " + "; ".join(ready) + ".")
    if still:
        lines.append("Остава: " + "; ".join(task["text"] for task in still) + ".")
        lines.append(f"Следваща стъпка: {still[0]['text']}.")
        lines.append(
            ("Кажи накратко докъде е стигнато и предложи следващата стъпка дословно, с едно конкретно действие" if asked else "Потвърди отбелязаното и назови следващата стъпка дословно")
            + " според казаното и резултатите дотук. Не наричай готово нещо, което не е отбелязано."
        )
    else:
        lines.append("Всички стъпки са готови. Кажи го и попитай дали човекът иска нещо след това.")
    return "\n".join(lines)


class PlanBoard:
    """The plan cards of one conversation of one agent. A missing or broken store is silence, never an error."""

    def __init__(self, store: Any | None, conversation_id: str | None, agent_id: str | None) -> None:
        self.store = store if conversation_id else None
        self.conversation_id, self.agent_id = conversation_id, agent_id

    def current(self) -> dict[str, Any] | None:
        """The newest plan with something left to do, else the newest plan."""
        if self.store is None:
            return None
        try:
            rows = self.store.list(self.conversation_id, self.agent_id)
        except Exception:  # noqa: BLE001 - без картата разговорът върви както обикновено
            log.warning("планът на разговора не се прочете", exc_info=True)
            return None
        plans = [row for row in rows if (row.get("payload") or {}).get("type") == "plan_accordion" and tasks(row["payload"])]
        plans.sort(key=lambda row: str(row.get("created_at") or ""), reverse=True)
        return next((row for row in plans if opened(row["payload"])), plans[0] if plans else None)

    @staticmethod
    def show(row: dict[str, Any]) -> dict[str, Any]:
        return _plain(row)

    def tick(self, row: dict[str, Any], ready: list[dict[str, Any]], note: str = "") -> dict[str, Any] | None:
        for task in ready:
            task["done"] = True
            task["text"] = str(task["text"]).removesuffix(FAILED_MARK)
            if note:
                task["note"] = note
        return self._try(lambda: self.store.save_payload(str(row["id"]), row["payload"]))

    def create(self, goal: str, steps: list[str]) -> dict[str, Any] | None:
        return self._try(lambda: self.store.create(plan_card(goal, steps), conversation_id=self.conversation_id, topic=_shorten(goal, 60), agent_id=self.agent_id))

    def _try(self, write: Any) -> dict[str, Any] | None:
        if self.store is None:
            return None
        try:
            row = write()
        except Exception:  # noqa: BLE001 - картата е показ, отговорът не зависи от нея
            log.warning("планът не се записа", exc_info=True)
            return None
        return _plain(row) if row else None


__all__ = [
    "PLAN_RULE", "PlanBoard", "answered_by", "asks_next", "finished_by", "goal_of", "opened", "plan_block", "plan_card", "reports", "steps_of",
    "supplied", "tasks", "wants_plan",
]
