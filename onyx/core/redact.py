"""Secret values in text and in structured data. Used for exports, the audit log and the approval cards."""

from __future__ import annotations

import re
from typing import Any

HIDDEN = "[премахнато]"

# „Паролата за рутера“, „ПИН кодът“, „код за сейфа“: след тях човек пише самата тайна с обикновени думи.
_WORD = (
    r"\b(?:парол\w{0,8}|password\w?|passwd|passphrase|pwd|пин(?:-?ът|а)?(?:[ -]?код\w{0,4})?|pin(?:[ -]?(?:code|код)\w{0,4})?|cv[vc]"
    r"|код\w{0,4} (?:[^\W\d]{1,15} ){0,2}(?:за|на|от) (?:[^\W\d]{1,15} )?(?:сейф|врат|вход|аларм|карт|домофон|портал|гараж|достъп|влизан|sim|сим)\w{0,8}"
    r"|(?:таен|тайни\w{0,2}|секретн\w{0,3}|секретен) код\w{0,4})\b"
)
_KEY = (
    r"(?:\b[\w.-]{0,40}(?:password|passwd|token|secret|credential|api[ _-]?key|access[ _-]?key|private[ _-]?key)\w{0,20}"
    r"|\b[A-Z][A-Z0-9_]{0,40}_(?:KEY|PASS|PWD)|\b(?:токен\w{0,4}|(?:api|апи|секрет\w{0,5})[ -]ключ\w{0,4}|ключ\w{0,4} за (?:api|апи)|jwt|pass|authorization))\b"
)
_GAP = r"(?:[ \t]+[^\s:=!?,;]{0,40}[^\s:=!?,;.]){0,5}?"
# „Паролата, която ползвам за банката, е …“
_ASIDE = r"(?:,[ \t]+ко(?:я|й|и)то[^,\n]{1,60},)?"
_IS = r"[ \t]+(?:[еe]|са|is|are|беше|бяха|бъде)[ \t]+"
# „Паролата е сменена вчера“ е обикновено изречение, а „сменена на X“ казва тайната.
_PLAIN = (
    r"(?!(?:не|поне|най-малко|в|във|при|под)[ \t])"
    r"(?!(?:таен|тайн|сменен|забравен|изтекл|важе?н|нуже?н|задължителе?н|различн|еднакв|валиде?н)\w{0,2}\b(?![ \t]+(?:на|с|за)\b))"
)
# В кавички или до края на израза: „зелен кон 77“ е една парола.
_VALUE = r"""(?:"[^"\n]{1,200}"|'[^'\n]{1,200}'|„[^“”"\n]{1,200}[“”"]|\S+(?:(?<![.!?,;])[ \t]+(?!(?:и|а|но|или|and|or|but)\b)\S+){0,5})"""
_SECRETS = (
    re.compile(r"()-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)"),
    # Няколко пароли в едно изречение: „паролите са X и Y“.
    re.compile(rf"(?i)(\b(?:пароли\w{{0,4}}|passwords){_GAP}(?:\s*[:=]\s*|{_IS}{_PLAIN}))[^.!?;\n]{{1,160}}"),
    re.compile(rf"(?i)({_WORD}{_GAP}{_ASIDE}[\"'“]?(?:\s*[:=]\s*|[ \t]+[–—-]+>?[ \t]+|{_IS}{_PLAIN})){_VALUE}"),
    re.compile(rf"(?im)({_WORD}{_GAP}[ \t]*\n[ \t]*)\S+[ \t]*$"),
    re.compile(rf"(?i)({_KEY}{_GAP}[\"'“]?\s*[:=]\s*){_VALUE}"),
    re.compile(rf"(?i)({_KEY}{_GAP}{_IS})(?=\S*\d)[\w.~+/=-]{{6,}}"),
    re.compile(rf"(?i)({_WORD}[ \t]+(?:[^\s\"'„]{{1,20}}[ \t]+)?)(?:\"[^\"\n]{{1,200}}\"|„[^“”\"\n]{{1,200}}[“”\"])"),
    re.compile(rf"(?i)({_WORD}(?:[ \t]+[^\s\d]{{1,20}}){{0,3}}[ \t]+)\d[\d-]{{2,11}}\b"),
    re.compile(rf"(?i)()(?<!\S)(?!(?:това|тази|тя|той|тук|ето|каква|коя|какъв|кой|не|това|this|what|here)\b)\S{{1,64}}(?=[ \t]+(?:[еe]|is)[ \t]+(?:my |the )?{_WORD})"),
    re.compile(r"(?i)(\bbearer\s+)[A-Za-z0-9._~+/=-]{12,}"),
    re.compile(r"()\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[abpr]|glpat|AIza|AKIA|hf)[-_A-Za-z0-9]{16,}"),
    re.compile(r"()\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*"),
    re.compile(r"()\b\d{8,10}:[A-Za-z0-9_-]{30,}"),
    re.compile(r"(://[^\s:/@]{1,100}:)[^\s@/]{1,200}(?=@)"),
)
# Дума с букви и цифри малко след „парола“ или „токен“, без знак между тях. Адресите не са тайни.
NEAR_SECRET = re.compile(rf"(?i){_WORD}|{_KEY}|\b(?:логин|login)")
_MIXED = re.compile(r"(?<!\S)(?=\S*\d)(?=\S*[^\W\d_]{2})(?!\S*(?:://|@|www\.))\S{5,}")
SECRET_NAME = re.compile(
    r"(?i)passw|passphrase|парол|secret|token|credential|authorization|cookie|jwt|(?:api|access|private)[ _-]?key|(?:^|[_-])(?:auth|pass|pwd|pin)(?:$|[_-])"
)


def hide_secrets(value: Any) -> Any:
    if isinstance(value, str):
        for pattern in _SECRETS:
            value = pattern.sub(rf"\g<1>{HIDDEN}", value)
        return _MIXED.sub(lambda found: HIDDEN if NEAR_SECRET.search(value, max(0, found.start() - 120), found.end()) else found[0], value)
    if isinstance(value, list):
        return [hide_secrets(item) for item in value]
    if isinstance(value, dict):
        return {key: HIDDEN if item and SECRET_NAME.search(str(key)) else hide_secrets(item) for key, item in value.items()}
    return value
