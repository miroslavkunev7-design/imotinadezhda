"""What the person asks of Module 7 in plain words: transcribe this recording, translate this file, put the letterhead.

Read by code, because these requests are clear and the answer should not wait for the model to choose a tool. When the
words ask for anything more (a summary, a comparison), nothing is decided here and the model answers.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from core.tools.document_blocks import IMAGES
from core.tools.languages import LANGUAGES, SOURCE_ONLY, LanguageError, normalize_lang
from core.tools.translate_files import OFFICE, PLAIN
from core.voice.stt import is_audio

_ATTACHED = re.compile(r"(?:^|\n)\s*Файл:\s*(\S[^\n]*?)\s*$")
_NOTHING_SAID = "Прегледай този файл."
# В тези файлове може да има и картина, затова се преписват само когато човекът го поиска.
_WITH_PICTURE = {".mp4", ".webm", ".mov", ".mkv", ".avi", ".3gp"}
_DOCUMENTS = {".pdf", *IMAGES, *OFFICE, *PLAIN}

_TRANSCRIBE = re.compile(
    r"\b(?:препиш\w*|препис\w*|транскриб\w*|транскрипци\w*|transcri\w+|запиши\s+(?:го\s+)?като\s+текст|на\s+текст|в\s+текст"
    r"|как(?:во|о)\s+(?:се\s+)?(?:казва|говори|чува)\w*|изслушай|прослушай|чуй)\b",
    re.IGNORECASE,
)
_TRANSLATE = re.compile(r"\b(?:преведи\w*|превод\w*|преведеш|преведете|translate|translation)\b", re.IGNORECASE)
# Молба за нещо повече от превод или препис. Тогава отговаря моделът.
_MORE = re.compile(
    r"\b(?:резюм\w*|обобщ\w*|накратко|сравни\w*|провери\w*|изчисли\w*|сметни\w*|анализ\w*|обясни\w*|извади\w*|състави\w*|напиши\w*|подготви\w*"
    r"|кажи\s+ми|защо|колко|кога|кой\b|коя\b|изпрати\w*|summar\w*|compare)\b",
    re.IGNORECASE,
)
_NAMES = sorted((name for table in (LANGUAGES, SOURCE_ONLY) for names in table.values() for name in names[:2]), key=len, reverse=True)
_INTO = re.compile(
    rf"\b(?:на|to|into)\s+(?:(?:официален|разговорен|правилен|литературен|добър|чист|съвременен|делови|formal|plain)\s+)?({'|'.join(_NAMES)})\b",
    re.IGNORECASE,
)
# Език извън списъка се предава такъв, какъвто е казан, за да откаже преводът, вместо да стане мълчаливо на български.
_INTO_OTHER = re.compile(r"\b(?:на|to|into)\s+(\w+[сшч]ки|хинди|иврит|есперанто|урду|\w+(?:ish|ese|ian))\b", re.IGNORECASE)
_FROM = re.compile(rf"\b(?:от|from)\s+({'|'.join(_NAMES)})\b", re.IGNORECASE)
_SPOKEN_IN = re.compile(rf"\b(?:говор\w*|записът\s+е|запис\s+на|разговор\w*\s+е)\s+(?:на\s+)?({'|'.join(_NAMES)})\b", re.IGNORECASE)
_SAME_FORMAT = re.compile(r"\b(?:същия\s+формат|същия\s+вид|в\s+word|уърд|docx|запази\s+формата|в\s+excel|xlsx)\b", re.IGNORECASE)
_LETTERHEAD_ON = re.compile(r"^\W*(?:моля\W+)?(?:сложи|добави|постави)\w*\s+(?:\w+\s+){0,3}?(?:шапка|шапката|бланка|бланката)\b", re.IGNORECASE)
_LETTERHEAD_OFF = re.compile(r"^\W*(?:моля\W+)?(?:махни|свали|премахни|без)\w*\s+(?:\w+\s+){0,3}?(?:шапка|шапката|бланка|бланката)\b", re.IGNORECASE)
_LETTERHEAD_WORD = re.compile(r"\b(?:шапк|бланк)\w*", re.IGNORECASE)
# „Преведи на немски: …“ и „Преведи това от английски: …“. Езикът може да липсва, двоеточието или новият ред не може.
_TEXT_GIVEN = re.compile(
    r"^\W*(?:моля\W+)?(?:преведи|преведете|translate)(?:\s+(?!на\b|от\b|to\b|from\b)[\w„“\"]+){0,3}"
    rf"(?:\s+(?:на|от|to|from|into)\s+(?:{'|'.join(_NAMES)})(?:\s+(?:език|language))?){{0,2}}\s*(?::|\n)\s*(\S.*)$",
    re.IGNORECASE | re.DOTALL,
)
_QUOTED = re.compile(r"[„“\"«]([^„“”\"«»]{2,})[“”\"»]")
# „Преведи ги на Иван“ е за пари, а не за език.
_TO_SOMEBODY = re.compile(rf"\b(?:на|по|към|в)\s+(?!(?:{'|'.join(_NAMES)}|текст|word|pdf|официален|разговорен)\b)(?!\w+[сшч]ки\b)\w+", re.IGNORECASE)
_START = re.compile(
    r"^\W*(?:(?:а|и|сега|после|тогава|моля|хайде|добре|ок|го|я|ги|ми|можеш|ли|да|искам)\W+){0,5}"
    r"(?:преведи|преведете|преведеш|translate|препиши|препишеш|транскрибирай)\b",
    re.IGNORECASE,
)
_WHICH_LANGUAGE = re.compile(
    r"^\W*(?:(?:кажи|познай)\s+(?:ми\s+)?)?(?:на\s+(?:какъв|кой)\s+език\s+(?:е|са|пише)|какъв\s+(?:е\s+)?(?:този|тоя)\s+език|what\s+language\s+is)\b",
    re.IGNORECASE,
)
_GIVEN_AFTER = re.compile(r"[:\n]\s*(\S.*)$", re.DOTALL)
_A_THING = re.compile(r"\b(?:файл\w*|документ\w*|запис\w*|договор\w*|писмо\w*|текст\w*)\b", re.IGNORECASE)
# Отговори за готов файл. „Преведи го“ след тях е за самия файл, а не за това изречение.
_ABOUT_A_FILE = re.compile(
    r"^(?:Превод(?:ът)?\b[^\n]*\bготов|Препис\s+на\s+„|Документът е дълъг|Записът е дълъг|Преве?ж?да?м? го на заден|Преписвам го на заден"
    r"|(?:Сложих|Махнах) шапката|Не стана)"
)
_TRANSCRIPT = re.compile(r"^\*\*Препис\*\*[^\n]*\n+(.*?)(?:\n\nТова е началото\.[^\n]*)?(?:\n\nИмената, датите и сумите[^\n]*)?\s*$", re.DOTALL)
# Дългият препис е цял само във файла, а отговорът казва името му.
_TRANSCRIPT_FILE = re.compile(r"(?:^Препис на „|Целият препис е във файла).*?„([^“/\\\n]+-препис(?: \d+)?\.docx)“", re.DOTALL)
_POINTS_BACK = re.compile(r"\b(?:го|я|ги|това|горното|файла|документа|записа|договора|писмото|отговора|текста)\b", re.IGNORECASE)


@dataclass
class LanguageRequest:
    tool: str
    arguments: dict[str, Any]
    # След преписа човекът иска и превод на този език.
    then_translate_to: str = ""
    # Човекът иска нещо повече от самия препис и отговорът се пише от модела по него.
    model_answers: bool = False
    # Сочи към нещо казано преди: файлът или отговорът се вземат от разговора.
    needs_history: bool = False
    words: str = field(default="", repr=False)


def attached_file(message: str) -> tuple[str, str]:
    """(the words, the path) of a message with a file. The Studio writes the path on its last line."""
    match = _ATTACHED.search(message)
    if not match:
        return message.strip(), ""
    words = message[: match.start()].strip()
    return ("" if words == _NOTHING_SAID else words), match[1]


def _language(pattern: re.Pattern[str], words: str) -> str:
    match = pattern.search(words)
    if not match:
        return ""
    try:
        return normalize_lang(match[1])
    except LanguageError:
        return ""


def _target(words: str) -> str:
    """The language the person named, known or not. Bulgarian only when none is named."""
    if known := _language(_INTO, words):
        return known
    other = _INTO_OTHER.search(words)
    return other[1].lower() if other else "bg"


def read_request(message: str) -> LanguageRequest | None:
    words, path = attached_file(message)
    if _WHICH_LANGUAGE.search(words):
        return _which_language(words, path)
    if path:
        return _about_file(words, path)
    if len(words) <= 80 and _LETTERHEAD_WORD.search(words) and not _TRANSLATE.search(words):
        if _LETTERHEAD_OFF.search(words):
            return LanguageRequest("apply_letterhead_pdf", {"with_letterhead": False}, words=words)
        if _LETTERHEAD_ON.search(words):
            return LanguageRequest("apply_letterhead_pdf", {"with_letterhead": True}, words=words)
        return None
    if given := _TEXT_GIVEN.match(words):
        before = words[: given.start(1)]
        return _text(given[1].strip(), before)
    if not _START.match(words):
        return None
    quoted = _QUOTED.search(words)
    if quoted and _TRANSLATE.search(words) and len(words) - len(quoted[0]) <= 60:
        return _text(quoted[1].strip(), words.replace(quoted[0], " "))
    if len(words) <= 90 and _POINTS_BACK.search(words) and not _MORE.search(words) and not _TO_SOMEBODY.search(words):
        return LanguageRequest("", {}, needs_history=True, words=words)
    return None


def _which_language(words: str, path: str) -> LanguageRequest | None:
    """„На какъв език е …“ is counted by code, so it costs nothing and is not guessed by the model."""
    if path:
        return None if is_audio(path) else LanguageRequest("detect_language", {"path": path}, words=words)
    asked = _WHICH_LANGUAGE.sub("", words, count=1)
    if given := _QUOTED.search(asked) or _GIVEN_AFTER.search(asked):
        return LanguageRequest("detect_language", {"text": given[1]}, words=words)
    if len(asked.split()) <= 3 and (_A_THING.search(asked) or re.search(r"\b(?:това|този|тоя|this)\b|^\W*$", asked, re.IGNORECASE)):
        return LanguageRequest("detect_language", {}, needs_history=True, words=words)
    return None


def _text(text: str, before: str) -> LanguageRequest:
    arguments = {"text": text, "target_lang": _target(before)}
    if source := _language(_FROM, before):
        arguments["source_lang"] = source
    return LanguageRequest("translate_text", arguments, words=before)


def _about_file(words: str, path: str) -> LanguageRequest | None:
    ending = Path(path).suffix.lower()
    if is_audio(path):
        asked = bool(_TRANSCRIBE.search(words))
        if ending in _WITH_PICTURE and not asked:
            return None
        arguments: dict[str, Any] = {"path": path}
        if spoken := _language(_SPOKEN_IN, words) or _language(_FROM, words):
            arguments["language"] = spoken
        into = _target(words) if _TRANSLATE.search(words) else ""
        more = bool(_MORE.search(words)) or bool(words and not asked and not into)
        return LanguageRequest("transcribe_audio", arguments, into if not more else "", more, words=words)
    if ending not in _DOCUMENTS or not _TRANSLATE.search(words) or _MORE.search(words):
        return None
    target = _target(words)
    source = _language(_FROM, words)
    own_format = ending in {".xlsx", ".pptx", ".csv", ".tsv"} or (ending in OFFICE | PLAIN and _SAME_FORMAT.search(words))
    if own_format:
        arguments = {"document_path": path, "target_lang": target}
    else:
        arguments = {"path": path, "target_language": target}
        if _LETTERHEAD_WORD.search(words):
            # Дали наистина я иска, решава core/language по същите думи.
            arguments["with_letterhead"] = True
    if source:
        arguments["source_lang"] = source
    return LanguageRequest("translate_text" if own_format else "translate_document_pdf", arguments, words=words)


def with_history(request: LanguageRequest, history: list[dict[str, Any]]) -> LanguageRequest | None:
    """„Преведи го на немски“: the last file the person gave, or when there is none after it, the last answer.

    An empty `tool` means that the person pointed to something which is not in the conversation, so it has to be asked for.
    """
    words = request.words
    about_answer = re.search(r"\b(?:отговора|горното)\b", words, re.IGNORECASE)
    about_file = re.search(r"\b(?:файл|документ|запис|договор|писмо)\w*", words, re.IGNORECASE)
    about_document = re.search(r"\b(?:документ|договор|писмо)\w*", words, re.IGNORECASE)
    detect = request.tool == "detect_language"
    # „Преведи ги“ без език може да е и за пари. Последният отговор се превежда само при назован език.
    may_be_answer = bool(about_answer or _INTO.search(words) or re.search(r"\bтекст\w*\b", words, re.IGNORECASE))
    for row in reversed(history):
        content = str(row.get("content") or "").strip()
        if row.get("role") == "user" and not about_answer:
            said, path = attached_file(content)
            if path:
                return LanguageRequest("detect_language", {"path": path}, words=words) if detect else _about_file(words, path)
            if detect and said and not about_file:
                return LanguageRequest("detect_language", {"text": said}, words=words)
        if row.get("role") != "assistant" or detect or not content or not _TRANSLATE.search(words):
            continue
        if not about_document:
            if whole := _TRANSCRIPT_FILE.search(content):
                return LanguageRequest("translate_text", {"document_path": f"outputs/{whole[1]}", "target_lang": _target(words)}, words=words)
            if transcript := _TRANSCRIPT.match(content):
                return _text(transcript[1], words)
        if about_file or _ABOUT_A_FILE.match(content):
            continue
        return _text(content, words) if may_be_answer else None
    return LanguageRequest("", {}, words=words) if _A_THING.search(words) else None
