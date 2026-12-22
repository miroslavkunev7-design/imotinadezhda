"""Which languages Onyx translates, how they are called, and which one a text is written in.

The language is told first by its script and its own letters, then by its small everyday words. When neither is
enough the answer is `unknown`: a wrong name over a translation is worse than none.
"""

from __future__ import annotations

import re
from collections import Counter

UNKNOWN = "unknown"

# код: (на български, на английски, други имена). Имената са в мъжки род, както в „превод от немски“.
LANGUAGES: dict[str, tuple[str, str, tuple[str, ...]]] = {
    "bg": ("български", "Bulgarian", ("болгарский",)),
    "en": ("английски", "English", ("инглиш",)),
    "de": ("немски", "German", ("deutsch", "германски")),
    "fr": ("френски", "French", ("français", "francais")),
    "es": ("испански", "Spanish", ("español", "espanol")),
    "it": ("италиански", "Italian", ("italiano",)),
    "ro": ("румънски", "Romanian", ("română", "romana", "молдовски")),
    "tr": ("турски", "Turkish", ("türkçe", "turkce")),
    "el": ("гръцки", "Greek", ("ελληνικά", "gr", "ell")),
    "ru": ("руски", "Russian", ("русский",)),
    "uk": ("украински", "Ukrainian", ("українська", "ua")),
    "nl": ("нидерландски", "Dutch", ("холандски", "nederlands", "фламандски", "flemish")),
    "sr": ("сръбски", "Serbian", ("српски", "srpski", "rs")),
    "mk": ("македонски", "Macedonian", ("македонски јазик",)),
    "pl": ("полски", "Polish", ("polski",)),
    "pt": ("португалски", "Portuguese", ("português", "portugues", "бразилски")),
}
# Чете се, но не се пише: Onyx не показва тези знаци.
SOURCE_ONLY: dict[str, tuple[str, str, tuple[str, ...]]] = {
    "zh": ("китайски", "Chinese", ("mandarin", "мандарин", "cn")),
    "ja": ("японски", "Japanese", ("jp",)),
    "ko": ("корейски", "Korean", ("kr",)),
}
_ALL = {**LANGUAGES, **SOURCE_ONLY}
_ALIASES = {
    alias.lower(): code
    for code, (bulgarian, english, more) in _ALL.items()
    for alias in (code, bulgarian, english, *more)
}
_AUTO = {"", "auto", "unknown", "автоматично", "авто", "none", "null", "непознат"}


class LanguageError(ValueError):
    pass


def normalize_lang(code: str | None, *, target: bool = False) -> str:
    """The two-letter code of a language given as code, region code or name in Bulgarian, English or itself."""
    value = " ".join(str(code or "").strip().lower().split())
    value = re.sub(r"^(?:на|от|to|from|into)\s+", "", value)
    value = re.sub(r"\s+(?:език|language)$", "", value)
    found = _ALIASES.get(value) or _ALIASES.get(re.split(r"[-_]", value)[0])
    if found is None:
        raise LanguageError(f"не превеждам на или от „{str(code or '').strip()}“. Мога с {_listed()}")
    if target and found in SOURCE_ONLY:
        raise LanguageError(f"от {_ALL[found][0]} превеждам, но на {_ALL[found][0]} още не мога")
    return found


def source_or_auto(code: str | None, text: str) -> str:
    """The given source language, or the one the text is written in. `unknown` when it cannot be told."""
    if str(code or "").strip().lower() in _AUTO:
        return detect_language(text)
    return normalize_lang(code)


def name_bg(code: str) -> str:
    return _ALL[code][0] if code in _ALL else ""


def name_en(code: str) -> str:
    return _ALL[code][1] if code in _ALL else ""


def _listed() -> str:
    names = [names[0] for names in LANGUAGES.values()]
    return f"{', '.join(names[:-1])} и {names[-1]}"


# Малките думи, без които един текст не минава. Общите за два езика тежат и на двата и решават останалите.
_WORDS: dict[str, frozenset[str]] = {
    "en": frozenset("the and of to is in that for with this are was you not have be by from or will as at an it shall has which".split()),
    "de": frozenset("der die das und nicht ist ein eine den dem mit von zu im auf für sich des wird sind auch bei als oder werden zum zur einer".split()),
    "nl": frozenset("de het een van en is dat voor niet zijn met op te aan door wordt deze bij naar ook worden tot als heeft dit uit zal".split()),
    "fr": frozenset("le la les des une un et est pour dans que qui sur pas par du au avec ce sont aux cette ou plus être il ne".split()),
    "es": frozenset("el la los las de que y en un una para por con del se no es su al como más o este sus lo".split()),
    "it": frozenset("il la di che e per un una sono con non del della i gli le da è si al nel dei alla anche questo ha lo".split()),
    "pt": frozenset("o a os as de que e do da em um uma para com não por no na dos das se ao é mais como pelo são".split()),
    "ro": frozenset("și de la în cu este din pentru care nu pe un o sunt să mai se ale prin fi al sau va fost această".split()),
    "tr": frozenset("ve bir bu için ile değil olarak da de çok daha olan ne gibi kadar sonra veya en ben göre her tarafından".split()),
    "pl": frozenset("i w na z do nie się jest to że o jak po co od dla przez oraz ale za przy są lub jego być tym".split()),
    "sr": frozenset("je i u na se da za su od sa ne koji koja koje kao ili bi biti samo što nije po ovaj".split()),
    "bg": frozenset("и на за от да се е в с са че не по ще като до при или това този тази който която които му си но със ще бъде".split()),
    "ru": frozenset("и в не на что с по как это из у за от для он она они мы вы его но или при был была быть так к о если".split()),
    "uk": frozenset("і в не на що з як це до та за від для він вона вони ми ви його але або при був була бути так про якщо й у".split()),
    "sr-cyrl": frozenset("је и у на се да за су од са не који која које као или би бити само што није по овај".split()),
    "mk": frozenset("и на во за од да се е со што не ќе кој која кои како или ова овој го ја му ги по при биде".split()),
}
# Букви и съчетания, които почти издават езика сами.
_LETTERS: dict[str, tuple[str, int]] = {
    "de": ("ßäöü", 2),
    "fr": ("çèêëîïôûœàù", 1),
    "es": ("ñ¿¡", 3),
    "it": ("àèéìòù", 1),
    "pt": ("ãõ", 3),
    "ro": ("ășțşţ", 3),
    "tr": ("ğışİ", 3),
    "pl": ("ąęłśźżń", 3),
    "sr": ("đžćčš", 2),
}
_CYRILLIC_WORDS = {"bg", "ru", "uk", "sr-cyrl", "mk"}
_TOKEN = re.compile(r"[^\W\d_]+", re.UNICODE)
_SCRIPTS = {
    "cyrillic": re.compile(r"[\u0400-\u04ff]"),
    "greek": re.compile(r"[\u0370-\u03ff\u1f00-\u1fff]"),
    "latin": re.compile(r"[A-Za-z\u00c0-\u024f]"),
    "kana": re.compile(r"[\u3040-\u30ff]"),
    "hangul": re.compile(r"[\u1100-\u11ff\uac00-\ud7ff]"),
    "han": re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]"),
}


def script_counts(text: str) -> dict[str, int]:
    return {name: len(pattern.findall(text)) for name, pattern in _SCRIPTS.items()}


def detect_language(text: str) -> str:
    """The two-letter code of the main language of the text, or `unknown`."""
    sample = (text or "")[:20000]
    counts = script_counts(sample)
    total = sum(counts.values())
    if total < 2:
        return UNKNOWN
    # Един знак на изток носи колкото цяла дума, затова тук тежи повече.
    if counts["kana"] * 4 > total * 0.2:
        return "ja"
    if counts["hangul"] * 3 > total * 0.4:
        return "ko"
    if counts["han"] * 3 > total * 0.4:
        return "zh"
    if counts["greek"] > total * 0.5:
        return "el"
    lowered = sample.lower()
    if counts["cyrillic"] > counts["latin"]:
        return _cyrillic(lowered)
    return _latin(lowered)


def _cyrillic(text: str) -> str:
    letters = Counter(text)
    words = Counter(_TOKEN.findall(text))
    amount = sum(words.values())
    if letters["ў"]:
        return UNKNOWN
    if letters["ќ"] + letters["ѓ"] + letters["ѕ"]:
        return "mk"
    if letters["ђ"] + letters["ћ"] + letters["џ"] and not letters["ы"]:
        return "sr"
    if letters["ј"] or letters["љ"] or letters["њ"]:
        serbian, macedonian = _share(words, "sr-cyrl"), _share(words, "mk")
        return UNKNOWN if serbian == macedonian else ("sr" if serbian > macedonian else "mk")
    if letters["ї"] + letters["є"] + letters["ґ"] or letters["і"] > letters["и"]:
        return "uk"
    if letters["ы"] + letters["э"] + letters["ё"]:
        return "ru"
    bulgarian = _share(words, "bg") + 0.5 * letters["ъ"] + 2 * _article_endings(words)
    russian = _share(words, "ru") + sum(words[word] for word in ("привет", "здравствуйте", "меня", "тебя", "очень", "спасибо", "нет", "да"))
    # В руския мекият знак е навсякъде, в българския стои само пред „о“.
    soft = len(re.findall(r"ь(?!о)", text))
    if soft:
        russian += 2 * soft
    elif sum(map(len, words)) >= 25:
        bulgarian += 1
    if bulgarian > russian:
        return "bg"
    if russian > bulgarian:
        return "ru"
    # Няколко думи без нищо характерно: за Onyx човекът пише на български, но заглавие на документ не се налучква.
    return "bg" if 0 < amount <= 6 and not re.search(r"(?:ого|ться|ние|ость)\b", text) else UNKNOWN


def _article_endings(words: Counter[str]) -> int:
    return sum(count for word, count in words.items() if len(word) > 4 and word.endswith(("ът", "ят", "ата", "ята", "ето", "ите", "ото")))


def _share(words: Counter[str], code: str) -> int:
    return sum(words[word] for word in _WORDS[code])


def _latin(text: str) -> str:
    words = Counter(_TOKEN.findall(text))
    amount = sum(words.values())
    scores: dict[str, float] = {}
    for code in _WORDS:
        if code in _CYRILLIC_WORDS:
            continue
        letters, weight = _LETTERS.get(code, ("", 0))
        marks = sum(text.count(letter) for letter in letters)
        scores[code] = _share(words, code) + min(marks, 2 + amount * 0.2) * weight * 0.5
    ranked = sorted(scores.items(), key=lambda item: item[1], reverse=True)
    (best, first), (_, second) = ranked[0], ranked[1]
    # Поне две следи, малък, но забележим дял от думите и преднина пред следващия.
    if first < 2 or first < amount * 0.04 or first - second < max(0.5, first * 0.1):
        return UNKNOWN
    return best
