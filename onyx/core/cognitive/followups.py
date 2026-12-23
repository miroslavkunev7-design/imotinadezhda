"""What a short follow-up continues: „А Габрово?“, „А за фирма?“, „А кой е кмет там?“. Read by code, no model call.

The model has the conversation in front of it; the web check and the memory see only the one message, so to them „А за
фирма?“ means nothing. Here it gets the question it hangs on, however many such follow-ups stand between them.
"""

from __future__ import annotations

import re

from core.auto_learn import _CHANGING, _NAME, _TEXT_WORK, courtesy_only, follow_up, public_part, research_need, search_query
from core.cognitive.subtasks import small_talk

LONGEST = 70
QUERY_WORDS = 14
_JOINER = re.compile(r"^\s*(?:а|ами|и|или|пък)\s+", re.IGNORECASE)
# „А за фирма?“, „А ако е женен?“, „А глобата?“: само условие или име, без собствен въпрос.
_CONDITION = re.compile(r"^(?:за|от|при|в|във|с|със|на|без|до|след|преди|ако|когато)\s+\w", re.IGNORECASE)
_ASKS_ITSELF = re.compile(
    r"(?<!\w)(?:колко|как(?:ъв|ва|во|ви)?|кой|коя|кое|кои|кога|къде|защо|дали|ли|какво|трябва|може|мога|искам|кажи|дай|направи|напиши|мисли(?:ш|те))(?!\w)",
    re.IGNORECASE,
)
_THERE = re.compile(r"(?<!\w)(?:там|в\s+него|в\s+нея)(?!\w)", re.IGNORECASE)
_ABOUT_US = re.compile(r"(?<!\w)(?:ти|теб|тебе|оникс|onyx|нас|мен|мене)(?!\w)", re.IGNORECASE)
_WRITES = re.compile(r"(?<!\w)(?:напиши|състави|съчини|измисли|преведи|редактирай|поправи|преработи|скъси)(?:те)?(?!\w)", re.IGNORECASE)
_PLACE_BEFORE = re.compile(r"(?<!\w)(?:в|във|на|от|за|има|до)\s+$", re.IGNORECASE)


def continues(text: str) -> bool:
    """Whether the message has no question of its own and hangs on the one before it."""
    text = (text or "").strip()
    if len(text) > LONGEST or "\n" in text or not _JOINER.match(text) or courtesy_only(text):
        return False
    bare = _JOINER.sub("", text)
    if _ASKS_ITSELF.search(bare) or _ABOUT_US.search(bare):
        return False
    return bool(_CONDITION.match(bare)) or text.endswith("?") and len(bare.rstrip("? ").split()) <= 4


def subject_of(said: list[str]) -> str:
    """The question the next message can hang on: the last one that stands alone, with „А Габрово?“ put in its place."""
    subject = ""
    for text in said:
        if courtesy_only(text) or small_talk(text):
            continue
        subject = _named(text, subject) or subject if subject and continues(text) else text
    return subject


def continued(message: str, subject: str) -> str:
    """The message as a question of its own; itself, when it already is one or nothing stands before it."""
    text = (message or "").strip()
    if not subject:
        return message
    if named := _named(text, subject):
        return named
    if place := _place(text, subject):
        return _THERE.sub(f"в {place}", _JOINER.sub("", text), count=1)
    return f"{subject.rstrip(' ?.!')} {_JOINER.sub('', text)}" if continues(text) else message


def continued_query(message: str, subject: str) -> str:
    """The search for a follow-up. The words of the follow-up are never cut, those of the question before it may be."""
    whole = continued(message, subject)
    if whole == message or _named(message, subject) or _place(message, subject):
        return search_query(whole)
    own = search_query(_JOINER.sub("", message.strip())).split()
    before = search_query(public_part(subject)).split()
    return " ".join([*before[: max(0, QUERY_WORDS - len(own))], *own]) if before and own else ""


def may_need_a_check(message: str, subject: str) -> bool:
    """A follow-up of a checked question, or one that names a changing thing itself („А ДДС-то?“), unless a text is being written."""
    return not _WRITES.search(subject) and bool(_CHANGING.search(message) or research_need(subject))


def _named(text: str, subject: str) -> str:
    """„А Габрово?“ after „Колко жители има Плевен?“, the whole question with the new name; empty when it is not that."""
    followed = follow_up(text, subject)
    return followed if followed != text else ""


def _place(text: str, subject: str) -> str:
    """The one place the question before names, for „там“; empty when it names none or several."""
    if len(text) > LONGEST or not _THERE.search(text) or _TEXT_WORK.search(text):
        return ""
    places = {match.group() for match in _NAME.finditer(subject) if _PLACE_BEFORE.search(subject[: match.start()])}
    return places.pop() if len(places) == 1 else ""
