"""What code can check in a translation without understanding it: numbers, dates, codes, names, and whether it is one.

A small model sometimes drops a line, turns 12 500 into 1 250 or leaves a paragraph in the original language. Here
such places are found; the translator asks once more for them and what is still open is told to the person.
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from difflib import SequenceMatcher

from core.glossary import Term
from core.tools.languages import SOURCE_ONLY, UNKNOWN, script_counts


@dataclass(frozen=True)
class Problem:
    kind: str
    unit: int
    for_model: str
    for_person: str
    weight: int = 2


_NUMBER = re.compile(r"(?<![\w.,])\d+(?:[ \u00a0\u202f]\d{3}(?!\d)|[.,'’]\d+)*")
_DATE = re.compile(r"(?<!\d)(\d{1,4})[./-](\d{1,2})[./-](\d{2,4})(?!\d)")
_AFTERNOON = re.compile(r"(?<!\d)\d{1,2}(?:[:.]\d{2})?\s*(?:pm|p\.m\.)(?!\w)", re.IGNORECASE)
_TIME = re.compile(r"(?<!\d)(\d{1,2})(?::(\d{2})(?!\d)|\.(\d{2})(?=\s*(?:h|ч|часа|uhr|uur|am|a\.m)\b))", re.IGNORECASE)
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]*\w")
_URL = re.compile(r"(?:https?://|www\.)[^\s<>\"'”“„)]+", re.IGNORECASE)
_IBAN = re.compile(r"\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b")
_CODE = re.compile(r"\b(?=[A-Z0-9/-]*\d)(?=[A-Z0-9/-]*[A-Z])[A-Z0-9][A-Z0-9/-]{4,}\b")
_NUMBER_WORD = re.compile(
    r"\b(?:thousand|hundred|million|billion|hundert|tausend|million(?:en)?|honderd|duizend|miljoen|mille|cent|хиляд\w*|сто|милион\w*|"
    r"тысяч\w*|сотн\w*|миллион\w*|bin|yüz|milyon|dozen)\b",
    re.IGNORECASE,
)
_SMALL_WORDS = {
    "bg": {
        0: "нула|безплатн", 1: "един|една|едно|първ|еднократн", 2: "два|две|двама|втор|двойн", 3: "три|трет", 4: "четир|четвърт", 5: "пет",
        6: "шест", 7: "седем|седм", 8: "осем|осм", 9: "девет", 10: "десет", 11: "единадесет|единайсет", 12: "дванадесет|дванайсет",
    },
    "en": {
        0: "zero|free", 1: "one|first|single|once", 2: "two|second|twice|double", 3: "three|third", 4: "four", 5: "five|fifth", 6: "six",
        7: "seven", 8: "eight", 9: "nine|ninth", 10: "ten", 11: "eleven", 12: "twel",
    },
}
_CYRILLIC = {"bg", "ru", "uk", "mk", "sr"}
_HONORIFIC = re.compile(
    r"\b(?:Mr|Mrs|Ms|Miss|Dr|Herrn?|Frau|Dhr|Mevr|Mw|Mme|M|Sr|Sra|Sig|Signora|г-н|г-жа|господин|госпожа|д-р|гражданин|гражданка)\b\.?\s+"
    r"([A-ZА-ЯÀ-ÞĂȘȚŞĞİŁŚŻ][\w'’-]+(?:[ \t]+[A-ZА-ЯÀ-ÞĂȘȚŞĞİŁŚŻ][\w'’-]+){0,3})"
)
_LABEL = re.compile(
    r"\b(?:name|full name|seller|buyer|tenant|landlord|owner|naam|verkoper|koper|huurder|verhuurder|eigenaar|vorname|nachname|"
    r"käufer|verkäufer|mieter|vermieter|halter|nom|vendeur|acheteur|три имена|име|продавач|купувач|наемател|наемодател|собственик|"
    r"продавец|покупатель|фио|владелец)\s*:\s*"
    r"([A-ZА-ЯÀ-ÞĂȘȚŞĞİŁŚŻ][\w'’-]+(?:[ \t]+[A-ZА-ЯÀ-ÞĂȘȚŞĞİŁŚŻ][\w'’-]+){0,3})",
    re.IGNORECASE,
)
_WORD = re.compile(r"[^\W\d_]+")


def find_problems(source: str, text: str, source_lang: str, target_lang: str, own_terms: Sequence[Term] = (), unit: int = 0) -> list[Problem]:
    """Everything in this piece that the person or the model has to look at again."""
    start = f"„{_short(source)}“"
    if not text.strip():
        return [Problem("empty", unit, f"липсва преводът на {start}", f"{start} остана непреведено", 10)]
    if _untranslated(source, text, source_lang, target_lang):
        return [Problem("untranslated", unit, f"{start} не беше преведено", f"{start} остана на езика на оригинала", 8)]
    problems = []
    if missing := _missing_numbers(source, text, target_lang):
        listed = ", ".join(missing[:4])
        problems.append(Problem("numbers", unit, f"липсват числата {listed}", _named(missing), 2 + len(missing)))
    elif extra := _new_numbers(source, text):
        listed = ", ".join(extra[:4])
        problems.append(Problem("numbers", unit, f"числата {listed} ги няма в оригинала", _named(extra), 2 + len(extra)))
    for value in _missing_exact(source, text):
        problems.append(Problem("exact", unit, f"запази без промяна {value}", value))
    for name in _missing_names(source, text):
        problems.append(Problem("name", unit, f"липсва името {name}", f"името {name}"))
    for term in own_terms:
        if term.found_in(source) and not term.kept_in(text):
            problems.append(Problem("term", unit, f"{term.source} се превежда като {term.target}", f"термина „{term.target}“", 1))
    if _wrong_length(source, text, source_lang):
        problems.append(Problem("length", unit, f"преведи цялото {start}", f"дали е цял откъсът {start}", 3))
    return problems


def _named(numbers: Sequence[str]) -> str:
    return f"числото {numbers[0]}" if len(numbers) == 1 else f"числата {', '.join(numbers[:4])}"


def _short(text: str, limit: int = 40) -> str:
    line = " ".join(text.split())
    return line if len(line) <= limit else line[: line.rfind(" ", 0, limit) if " " in line[:limit] else limit].rstrip(" ,.;") + "…"


# ---------------------------------------------------------------------- numbers


def _digits(value: str) -> str:
    """12 500,00 and 12,500.00 and 12500 are one amount; a zero cent part is not written everywhere."""
    whole = re.sub(r"([.,]\d)0$", r"\1", re.sub(r"[.,]0{1,2}$", "", value))
    return re.sub(r"\D", "", whole).lstrip("0") or "0"


def _numbers(text: str) -> tuple[Counter[str], list[tuple[str, str, str]]]:
    """The numbers without the dates, and the dates as they are."""
    bare = _IBAN.sub(" ", _URL.sub(" ", _EMAIL.sub(" ", text)))
    dates = [(first, second, third) for first, second, third in _DATE.findall(bare)]
    bare = _DATE.sub(" ", bare)
    # 17:00 и 17 часа са едно; 5 pm става 17 и не се търси.
    bare = _TIME.sub(lambda match: f" {match.group(1)} " + ("" if (match.group(2) or match.group(3)) == "00" else f"{match.group(2) or match.group(3)} "), _AFTERNOON.sub(" ", bare))
    found: Counter[str] = Counter()
    for match in _NUMBER.finditer(bare):
        found[_digits(match.group(0))] += 1
    return found, dates


def _missing_numbers(source: str, text: str, target_lang: str) -> list[str]:
    wanted, dates = _numbers(source)
    have, target_dates = _numbers(text)
    # „3 април 2024“ и 03.04.2024 са една дата, затова частите на датите се броят и като отделни числа.
    pool = set(have) | {part.lstrip("0") or "0" for date in target_dates for part in date}
    joined = re.sub(r"\D", "", text)
    lowered = text.lower()
    missing = []
    for value in wanted:
        if value in pool or (len(value) >= 4 and value in joined):
            continue
        if len(value) <= 2 and _small_in_words(int(value), lowered, target_lang):
            continue
        # Два реда с по едно число могат да станат едно число: „1 200 - 1 300“. Търси се и в по-дългите.
        if len(value) >= 3 and any(value in other for other in pool):
            continue
        missing.append(_as_written(value, source))
    for first, second, third in dates:
        year = first if len(first) == 4 else third
        days = {part.lstrip("0") or "0" for part in ((second, third) if year is first else (first, second))}
        short_year = year[-2:].lstrip("0") or "0"
        if (year.lstrip("0") not in pool and short_year not in pool) or not days & pool:
            missing.append(f"{first}.{second}.{third}")
    return missing


def _small_in_words(value: int, text: str, target_lang: str) -> bool:
    words = _SMALL_WORDS.get(target_lang)
    if words is None:
        return value <= 12
    return value in words and bool(re.search(rf"\b(?:{words[value]})", text))


def _new_numbers(source: str, text: str) -> list[str]:
    """Numbers the model added by itself. Small ones may come from words, large ones may not."""
    if _NUMBER_WORD.search(source):
        return []
    have, dates = _numbers(source)
    pool = set(have) | {part.lstrip("0") or "0" for date in dates for part in date}
    joined = re.sub(r"\D", "", source)
    found, _ = _numbers(text)
    extra = [value for value in found if len(value) >= 3 and value not in pool and value not in joined]
    # „5 pm“ става 17, а двуцифрена година става четирицифрена.
    extra = [value for value in extra if not (len(value) == 4 and value[2:].lstrip("0") in pool)]
    return [_as_written(value, text) for value in extra]


def _as_written(value: str, text: str) -> str:
    return next((match.group(0) for match in _NUMBER.finditer(text) if _digits(match.group(0)) == value), value)


# ---------------------------------------------------------------------- codes and names


def _missing_exact(source: str, text: str) -> list[str]:
    """Mail addresses, links, bank accounts and codes that have to stay letter for letter."""
    values = [*_EMAIL.findall(source), *(url.rstrip(".,;") for url in _URL.findall(source))]
    bare = _URL.sub(" ", _EMAIL.sub(" ", source))
    ibans = _IBAN.findall(bare)
    values += ibans
    values += [code for code in _CODE.findall(_IBAN.sub(" ", bare))]
    squeezed = re.sub(r"[\s-]", "", text).lower()
    return [value for value in dict.fromkeys(values) if re.sub(r"[\s-]", "", value).lower() not in squeezed]


_LATIN = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sht",
    "ъ": "a", "ь": "y", "ю": "yu", "я": "ya", "ы": "y", "э": "e", "ё": "yo", "і": "i", "ї": "yi", "є": "ye", "ґ": "g", "ј": "y",
    "љ": "ly", "њ": "ny", "ћ": "ch", "ђ": "dzh", "џ": "dzh",
}
# Различните писания на един звук се свеждат до едно, иначе Schmidt и Шмит са чужди.
_SOUNDS = (
    ("sch", "s"), ("tsch", "c"), ("sh", "s"), ("ch", "c"), ("zh", "z"), ("ts", "c"), ("tz", "c"), ("ph", "f"), ("th", "t"), ("ck", "k"),
    ("x", "ks"), ("w", "v"), ("q", "k"), ("j", "y"), ("ij", "ei"), ("dt", "t"), ("ie", "i"), ("oe", "u"), ("ou", "u"), ("oo", "u"), ("ee", "i"),
)


def _sound(word: str) -> str:
    plain = "".join(_LATIN.get(letter, letter) for letter in word.lower())
    plain = "".join(letter for letter in unicodedata.normalize("NFD", plain) if not unicodedata.combining(letter))
    for left, right in _SOUNDS:
        plain = plain.replace(left, right)
    plain = plain.replace("c", "k")
    return re.sub(r"(.)\1+", r"\1", plain)


def _missing_names(source: str, text: str) -> list[str]:
    names = [match.group(1) for pattern in (_HONORIFIC, _LABEL) for match in pattern.finditer(source)]
    if not names:
        return []
    lowered = text.lower()
    sounds = {_sound(word) for word in _WORD.findall(text) if len(word) > 2}
    missing = []
    for name in dict.fromkeys(names):
        words = [word for word in _WORD.findall(name) if len(word) > 2 and word[0].isupper()]
        lost = [word for word in words if word.lower() not in lowered and not _heard(_sound(word), sounds)]
        if words and len(lost) * 2 > len(words):
            missing.append(name)
    return missing


def _heard(name: str, sounds: set[str]) -> bool:
    return any(SequenceMatcher(None, name, other).ratio() >= 0.6 for other in sounds if abs(len(other) - len(name)) <= 4)


# ---------------------------------------------------------------------- whether it is a translation


def _untranslated(source: str, text: str, source_lang: str, target_lang: str) -> bool:
    if source_lang == target_lang:
        return False
    left, right = _plain(source), _plain(text)
    words = _WORD.findall(source)
    # Име, марка или адрес могат да останат същите; изречение не може.
    lower_words = [word for word in words if word.islower() and len(word) > 2]
    if left == right:
        # Дума на кирилица в превод на английски или немски винаги е пропуск, дори да е име.
        foreign = script_counts(source)["cyrillic"] > 2 and target_lang not in _CYRILLIC
        return foreign or len(lower_words) >= 3
    counts = script_counts(text)
    cyrillic, latin = counts["cyrillic"], counts["latin"] + counts["greek"]
    if target_lang in _CYRILLIC - {"sr"} and latin > 40 and latin > 2 * cyrillic and len(lower_words) >= 6:
        return True
    return target_lang not in _CYRILLIC and cyrillic > 40 and cyrillic > 2 * latin


def _plain(text: str) -> str:
    return re.sub(r"\W+", " ", text.lower()).strip()


def _wrong_length(source: str, text: str, source_lang: str) -> bool:
    left, right = len(source.strip()), len(text.strip())
    if source_lang in SOURCE_ONLY or source_lang == UNKNOWN and script_counts(source)["han"]:
        return left >= 30 and right < left
    if left < 80:
        return right > 4 * left + 120
    return right < left * 0.45 or right > left * 2.6
