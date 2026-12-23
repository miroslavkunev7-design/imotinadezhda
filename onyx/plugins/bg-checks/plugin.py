"""Check digits of Bulgarian numbers. Says only whether a number is written correctly, not whether it is in use."""

from __future__ import annotations

import re
from datetime import date

NOTE = "Проверката е по контролните цифри. Тя показва грешка при изписване, но не доказва, че номерът е действащ."
EGN_WEIGHTS = (2, 4, 8, 5, 10, 9, 7, 3, 6)
LNC_WEIGHTS = (21, 19, 17, 13, 11, 9, 7, 3, 1)
BANKS = {
    "UNCR": "УниКредит Булбанк", "STSA": "Банка ДСК", "UBBS": "ОББ", "RZBB": "ОББ (бивша Райфайзенбанк)", "BPBI": "Пощенска банка",
    "FINV": "Първа инвестиционна банка", "CECB": "Централна кооперативна банка", "BNBG": "Българска народна банка",
}


def list_tools() -> list[dict]:
    def one(name: str, label: str, about: str, field: str, title: str) -> dict:
        properties = {field: {"type": "string", "label": title}}
        return {"name": name, "label": label, "description": about, "parameters": {"required": [field], "properties": properties}}

    return [
        one("check_iban", "Проверка на IBAN", "Казва дали банкова сметка е изписана вярно", "iban", "IBAN"),
        one("check_egn", "Проверка на ЕГН", "Казва дали ЕГН или ЛНЧ е изписано вярно", "egn", "ЕГН или ЛНЧ"),
        one("check_eik", "Проверка на ЕИК", "Казва дали ЕИК (БУЛСТАТ) на фирма е изписан вярно", "eik", "ЕИК / БУЛСТАТ"),
    ]


def call_tool(name: str, arguments: dict) -> dict:
    checks = {"check_iban": ("iban", check_iban), "check_egn": ("egn", check_egn), "check_eik": ("eik", check_eik)}
    if name not in checks:
        raise ValueError("няма такава проверка")
    field, check = checks[name]
    return {**check(str(arguments.get(field) or "")), "note": NOTE}


def check_iban(value: str) -> dict:
    iban = re.sub(r"[\s-]", "", value).upper()
    if not re.fullmatch(r"[A-Z]{2}\d{2}[A-Z0-9]{8,30}", iban):
        return _wrong("това не прилича на IBAN: трябва да започва с две латински букви и две цифри")
    if iban.startswith("BG") and not re.fullmatch(r"BG\d{2}[A-Z]{4}\d{6}[A-Z0-9]{8}", iban):
        return _wrong(f"българският IBAN има 22 знака, а този е с {len(iban)} или подредбата му е друга")
    digits = "".join(str(int(char, 36)) for char in iban[4:] + iban[:4])
    if int(digits) % 97 != 1:
        return _wrong("контролните цифри не излизат, значи има сбъркан знак")
    bank = BANKS.get(iban[4:8]) if iban.startswith("BG") else None
    return {"valid": True, "message": "IBAN е изписан вярно.", "iban": " ".join(iban[i : i + 4] for i in range(0, len(iban), 4)), **({"bank": bank} if bank else {})}


def check_egn(value: str) -> dict:
    number = re.sub(r"\s", "", value)
    if not re.fullmatch(r"\d{10}", number):
        return _wrong("ЕГН и ЛНЧ имат точно 10 цифри")
    digits = [int(char) for char in number]
    born = _birth(digits)
    if born and sum(a * b for a, b in zip(digits, EGN_WEIGHTS)) % 11 % 10 == digits[9]:
        return {"valid": True, "message": "ЕГН е изписано вярно.", "kind": "ЕГН", "born": born.strftime("%d.%m.%Y"), "sex": "жена" if digits[8] % 2 else "мъж"}
    if sum(a * b for a, b in zip(digits, LNC_WEIGHTS)) % 10 == digits[9]:
        return {"valid": True, "message": "Номерът е верен като ЛНЧ (личен номер на чужденец).", "kind": "ЛНЧ"}
    return _wrong("датата или контролната цифра не излизат" if not born else "контролната цифра не излиза, значи има сбъркана цифра")


def _birth(digits: list[int]) -> date | None:
    year, month, day = digits[0] * 10 + digits[1], digits[2] * 10 + digits[3], digits[4] * 10 + digits[5]
    century, month = (2000, month - 40) if month > 40 else (1800, month - 20) if month > 20 else (1900, month)
    try:
        return date(century + year, month, day)
    except ValueError:
        return None


def check_eik(value: str) -> dict:
    number = re.sub(r"\s", "", value.upper()).removeprefix("BG")
    if not re.fullmatch(r"\d{9}|\d{13}", number):
        return _wrong("ЕИК има 9 цифри, а на клон или поделение 13")
    digits = [int(char) for char in number]
    if _check(digits[:8], range(1, 9), range(3, 11)) != digits[8]:
        return _wrong("контролната цифра не излиза, значи има сбъркана цифра")
    if len(digits) == 13 and _check(digits[8:12], (2, 7, 3, 5), (4, 9, 5, 7)) != digits[12]:
        return _wrong("последната контролна цифра на поделението не излиза")
    return {"valid": True, "message": "ЕИК е изписан вярно."}


def _check(digits: list[int], first, second) -> int:
    rest = sum(a * b for a, b in zip(digits, first)) % 11
    if rest == 10:
        rest = sum(a * b for a, b in zip(digits, second)) % 11
    return rest % 10


def _wrong(why: str) -> dict:
    return {"valid": False, "message": f"Не е изписан вярно: {why}."}
