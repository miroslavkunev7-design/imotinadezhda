"""The date a web page itself gives: from its tags, its structured data or the line „Обновено на …“."""

from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Any

_MONTHS = ("януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември")
_META = re.compile(r"<meta\b[^>]{0,600}>", re.IGNORECASE)
_NAME = re.compile(r"(?:property|name|itemprop|http-equiv)\s*=\s*[\"']?([\w:.-]+)", re.IGNORECASE)
_CONTENT = re.compile(r"content\s*=\s*[\"']([^\"']{4,60})", re.IGNORECASE)
_CHANGED = {"article:modified_time", "og:updated_time", "datemodified", "last-modified", "dcterms.modified", "dc.date.modified"}
_PUBLISHED = {
    "article:published_time", "datepublished", "date", "pubdate", "publishdate", "publish-date", "dc.date", "dc.date.issued",
    "dcterms.created", "og:published_time", "article:published",
}
_LD = re.compile(r"\"(dateModified|datePublished)\"\s*:\s*\"([^\"]{4,40})\"")
_TIME = re.compile(r"<time\b[^>]{0,300}?\bdatetime\s*=\s*[\"']([^\"']{4,40})", re.IGNORECASE)
_SAID = re.compile(
    r"(?:публикуван[аои]?|обновен[аои]?|актуализиран[аои]?|последна\s+(?:промяна|актуализация|редакция)|дата\s+на\s+публикуване"
    r"|в\s+сила\s+от|updated|published|last\s+modified)\s*(?:на|от|on|:)?\s*:?\s*([^\n]{6,40})",
    re.IGNORECASE,
)
_ISO = re.compile(r"((?:19|20)\d\d)-(\d\d)-(\d\d)")
_NUMERIC = re.compile(r"(?<!\d)(\d{1,2})[./](\d{1,2})[./]((?:19|20)\d\d)(?!\d)")
_WORDS = re.compile(rf"(?<!\d)(\d{{1,2}})\s+({'|'.join(_MONTHS)})\s+((?:19|20)\d\d)", re.IGNORECASE)


def read_date(value: Any) -> str:
    """„2026-02-01T10:00:00“, „01.02.2026“ or „1 февруари 2026“ as „2026-02-01“. Empty when it is no believable date."""
    text = str(value or "")
    if match := _ISO.search(text):
        year, month, day = (int(part) for part in match.groups())
    elif match := _NUMERIC.search(text):
        day, month, year = (int(part) for part in match.groups())
    elif match := _WORDS.search(text):
        day, month, year = int(match[1]), _MONTHS.index(match[2].lower()) + 1, int(match[3])
    else:
        return ""
    try:
        found = date(year, month, day)
    except ValueError:
        return ""
    return found.isoformat() if date(1995, 1, 1) <= found <= date.today() + timedelta(days=2) else ""


def page_date(html: str, text: str = "") -> str:
    """The day of the last change, or of publishing when the page does not say it was changed."""
    head = (html or "")[:400_000]
    changed: list[str] = []
    published: list[str] = []
    for tag in _META.findall(head):
        name, content = _NAME.search(tag), _CONTENT.search(tag)
        if not name or not content or not (day := read_date(content[1])):
            continue
        if name[1].lower() in _CHANGED:
            changed.append(day)
        elif name[1].lower() in _PUBLISHED:
            published.append(day)
    for kind, value in _LD.findall(head):
        if day := read_date(value):
            (changed if kind == "dateModified" else published).append(day)
    if changed or published:
        return max(changed) if changed else published[0]
    if said := next((day for match in _SAID.finditer((text or "")[:60_000]) if (day := read_date(match[1]))), ""):
        return said
    # Списък от новини носи много дати; само една дата е датата на самата страница.
    times = {day for value in _TIME.findall(head) if (day := read_date(value))}
    return times.pop() if len(times) == 1 else ""
