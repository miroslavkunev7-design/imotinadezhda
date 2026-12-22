"""Calendar text (RFC 5545): read events from it and write one event into it."""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from dateutil.rrule import rruleset, rrulestr

from core.when import SOFIA

MAX_EVENTS = 2000
_LINE = re.compile(r"(?P<name>[A-Za-z0-9-]+)(?P<params>(?:;[^:\";]+(?:\"[^\"]*\")?[^:;]*)*):(?P<value>.*)", re.DOTALL)


def read_events(text: str, start: datetime | None = None, end: datetime | None = None) -> list[dict[str, Any]]:
    """The events of a calendar. With a window, repeating ones give every meeting that falls in it."""
    moved = {(uid, moment) for uid, moment in ((event.get("uid"), event.get("recurrence")) for event in _raw_events(text)) if moment}
    found: list[dict[str, Any]] = []
    for event in _raw_events(text):
        if event.get("start") is None or event.get("status") == "CANCELLED":
            continue
        length = (event.get("end") or event["start"]) - event["start"]
        rules = event.pop("rules", None)
        dropped = event.pop("exdates", [])
        for begins in _times(event["start"], rules, dropped, start, end):
            if rules and (event["uid"], begins) in moved:
                continue
            if (start and begins + length < start) or (end and begins >= end):
                continue
            found.append({**event, "start": begins, "end": begins + length, "repeats": bool(rules)})
            if len(found) >= MAX_EVENTS:
                return found
    return sorted(found, key=lambda event: event["start"])


def _times(first: datetime, rules: str | None, dropped: list[datetime], start: datetime | None, end: datetime | None) -> list[datetime]:
    if not rules or not (start and end):
        return [first]
    zone = first.tzinfo
    plain = first.replace(tzinfo=None)
    # Часът на срещата остава същият и след смяната на лятното време, затова правилото се развива по местно време.
    rules = re.sub(r"UNTIL=(\d{8}T\d{6})Z", lambda match: "UNTIL=" + _stamp(match[1], timezone.utc).astimezone(zone).strftime("%Y%m%dT%H%M%S"), rules)
    try:
        repeat = rruleset()
        repeat.rrule(rrulestr(rules, dtstart=plain, ignoretz=True))
    except (ValueError, TypeError):
        return [first]
    for moment in dropped:
        repeat.exdate(moment.astimezone(zone).replace(tzinfo=None))
    window = (start.astimezone(zone).replace(tzinfo=None) - timedelta(days=1), end.astimezone(zone).replace(tzinfo=None))
    return [moment.replace(tzinfo=zone) for moment in repeat.between(*window, inc=True)[:MAX_EVENTS]]


def _raw_events(text: str) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = []
    event: dict[str, Any] | None = None
    inner = 0
    for line in re.sub(r"\r?\n[ \t]", "", text).splitlines():
        upper = line.strip().upper()
        if upper == "BEGIN:VEVENT":
            event, inner = {"title": "", "body": "", "location": "", "exdates": []}, 0
        elif event is None:
            continue
        elif upper == "END:VEVENT":
            events.append(event)
            event = None
        elif upper.startswith(("BEGIN:", "END:")):
            inner += 1 if upper.startswith("BEGIN:") else -1
        elif not inner and (found := _LINE.fullmatch(line)):
            _read_line(event, found["name"].upper(), _params(found["params"]), found["value"])
    return events


def _read_line(event: dict[str, Any], name: str, params: dict[str, str], value: str) -> None:
    texts = {"SUMMARY": "title", "DESCRIPTION": "body", "LOCATION": "location", "UID": "uid", "URL": "url", "STATUS": "status"}
    if name in texts:
        event[texts[name]] = _unescape(value)
    elif name in {"DTSTART", "DTEND", "LAST-MODIFIED", "DTSTAMP", "RECURRENCE-ID"}:
        key = {"DTSTART": "start", "DTEND": "end", "LAST-MODIFIED": "updated_at", "RECURRENCE-ID": "recurrence"}.get(name, "stamp")
        event[key] = _moment(value, params)
        if name == "DTSTART":
            event["all_day"] = "T" not in value
    elif name == "DURATION" and event.get("start"):
        event["end"] = event["start"] + _duration(value)
    elif name == "RRULE":
        event["rules"] = value
    elif name == "EXDATE":
        event["exdates"] += [moment for part in value.split(",") if (moment := _moment(part, params))]


def _params(text: str) -> dict[str, str]:
    return {key.upper(): value.strip('"') for key, _, value in (part.partition("=") for part in text.split(";") if part)}


def _moment(value: str, params: dict[str, str]) -> datetime | None:
    try:
        zone: Any = ZoneInfo(params["TZID"]) if params.get("TZID") else SOFIA
    except (ZoneInfoNotFoundError, ValueError):
        zone = SOFIA
    return _stamp(value.strip().removesuffix("Z"), timezone.utc if value.strip().endswith("Z") else zone)


def _stamp(value: str, zone: Any) -> datetime | None:
    for shape in ("%Y%m%dT%H%M%S", "%Y%m%dT%H%M", "%Y%m%d"):
        try:
            return datetime.strptime(value, shape).replace(tzinfo=zone)
        except ValueError:
            continue
    return None


def _duration(value: str) -> timedelta:
    found = re.fullmatch(r"\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", value.strip())
    weeks, days, hours, minutes, seconds = (int(part or 0) for part in found.groups()) if found else (0, 0, 1, 0, 0)
    return timedelta(weeks=weeks, days=days, hours=hours, minutes=minutes, seconds=seconds)


def write_event(uid: str, title: str, start: datetime, end: datetime, body: str = "", location: str = "", attendees: list[str] | None = None) -> str:
    """A calendar with one event. Times are in UTC, so no reader can move the meeting."""
    lines = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Onyx 7.3//BG", "BEGIN:VEVENT", f"UID:{_escape(uid)}",
        f"DTSTAMP:{_utc(datetime.now(timezone.utc))}", f"DTSTART:{_utc(start)}", f"DTEND:{_utc(end)}", f"SUMMARY:{_escape(title)}",
    ]  # fmt: skip
    lines += [f"DESCRIPTION:{_escape(body)}"] if body else []
    lines += [f"LOCATION:{_escape(location)}"] if location else []
    lines += [f"ATTENDEE:mailto:{address}" for address in attendees or []]
    return "\r\n".join(_folded(line) for line in [*lines, "END:VEVENT", "END:VCALENDAR", ""])


def change_event(text: str, changes: dict[str, Any]) -> str:
    """The same calendar text with only the given fields replaced. Alarms, people and everything else stay."""
    new = {}
    for key, name in (("title", "SUMMARY"), ("body", "DESCRIPTION"), ("location", "LOCATION")):
        if changes.get(key) is not None:
            new[name] = f"{name}:{_escape(str(changes[key]))}"
    if changes.get("start") and changes.get("end"):
        new["DTSTART"], new["DTEND"] = f"DTSTART:{_utc(changes['start'])}", f"DTEND:{_utc(changes['end'])}"
        new["DURATION"] = ""
    new["DTSTAMP"] = f"DTSTAMP:{_utc(datetime.now(timezone.utc))}"
    kept, inside, inner, done = [], False, 0, False
    for line in re.sub(r"\r?\n[ \t]", "", text).splitlines():
        upper = line.upper()
        name = re.split(r"[;:]", upper, maxsplit=1)[0]
        if upper == "BEGIN:VEVENT" and not done:
            inside = True
        elif inside and upper == "END:VEVENT":
            kept += [value for value in new.values() if value]
            inside, done = False, True
        elif inside and upper.startswith(("BEGIN:", "END:")):
            inner += 1 if upper.startswith("BEGIN:") else -1
        elif inside and not inner and name in new:
            continue
        kept.append(line)
    return "\r\n".join(_folded(line) for line in [*kept, ""])


def _utc(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def _escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\r\n", "\n").replace("\n", "\\n").replace("\r", "")


def _unescape(text: str) -> str:
    return re.sub(r"\\(.)", lambda found: "\n" if found[1] in "nN" else found[1], text)


def _folded(line: str) -> str:
    """No more than 75 bytes on a line, without cutting a Cyrillic letter in two."""
    parts, current = [], ""
    for char in line:
        if len((current + char).encode()) > (75 if not parts else 74):
            parts.append(current)
            current = ""
        current += char
    return "\r\n ".join([*parts, current])
