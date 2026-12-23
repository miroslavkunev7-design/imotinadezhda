"""A calendar without a Google project: CalDAV with an app password, or the private ICS link for reading only."""

from __future__ import annotations

import base64
import re
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import quote, unquote, urljoin, urlparse
from uuid import uuid4
from xml.etree import ElementTree

from core.connector_base import SYNC_LIMIT, BaseAdapter, Changes, ConnectorError, addresses, item, limit_of, need, same_owner, text_of, title_of, utc_now
from core.ics import change_event, read_events, write_event
from core.when import WhenError, event_span, shown, to_utc

DAV, CAL = "{DAV:}", "{urn:ietf:params:xml:ns:caldav}"
PRESETS = {
    ("icloud.com", "me.com", "mac.com"): "https://caldav.icloud.com/",
    ("yahoo.com",): "https://caldav.calendar.yahoo.com/",
}
_HEAD = '<?xml version="1.0" encoding="utf-8"?>'


def span_of(args: dict[str, Any]) -> tuple[datetime, datetime]:
    try:
        return event_span(args.get("start"), args.get("end"))
    except WhenError as exc:
        raise ConnectorError(str(exc)) from exc


def event_item(id: str, event: dict[str, Any], **more: Any) -> dict[str, Any]:
    start, end = event["start"], event.get("end") or event["start"]
    return item(
        id,
        event.get("title"),
        event.get("body"),
        event.get("updated_at") or event.get("stamp"),
        kind="event",
        start=start.isoformat(),
        end=end.isoformat(),
        when=f"{start:%d.%m.%Y}" if event.get("all_day") else f"{shown(start)} до {shown(end).rpartition(', ')[2]}",
        location=event.get("location"),
        **more,
    )


def matching(items: list[dict[str, Any]], query: str) -> list[dict[str, Any]]:
    words = query.lower().split()
    return [row for row in items if all(word in f"{row['title']} {row['body']} {row.get('location', '')}".lower() for word in words)]


class CalendarAdapter(BaseAdapter):
    provider = "calendar"
    name = "Календарът"
    writes = ("create", "update", "delete")

    @property
    def two_way(self) -> bool:  # type: ignore[override]
        return self.auth_type != "ics"

    def headers(self) -> dict[str, str]:
        if self.auth_type == "ics":
            return {"Accept": "text/calendar"}
        user = str(self.credentials.get("email") or self.credentials.get("username") or "").strip()
        password = str(self.credentials.get("password") or "")
        if not user or not password:
            raise ConnectorError("попълни потребителя и паролата за приложение на календара")
        return {"Authorization": "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()}

    # ------------------------------------------------------------------ where the calendar is

    def _address(self) -> str:
        address = str(self.credentials.get("url") or "").strip()
        address = re.sub(r"^webcals?://", "https://", address, flags=re.IGNORECASE)
        domain = str(self.credentials.get("email") or "").lower().rpartition("@")[2]
        address = address or next((url for names, url in PRESETS.items() if domain in names), "")
        if not address:
            raise ConnectorError("попълни адреса на календара")
        if urlparse(address).scheme != "https":
            raise ConnectorError("адресът на календара трябва да започва с https")
        return address

    def _calendar(self) -> str:
        return str(self.credentials.get("calendar_url") or "") or self._discover()["calendar_url"]

    def _discover(self) -> dict[str, str]:
        """From the address of the service to the calendar itself: the person, his home folder, his calendars."""
        base = self._address()
        principal = self._property(base, "current-user-principal", DAV) or self._property(urljoin(base, "/.well-known/caldav"), "current-user-principal", DAV)
        home = self._property(principal, "calendar-home-set", CAL) if principal else None
        body = f'{_HEAD}<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:resourcetype/><d:displayname/><c:supported-calendar-component-set/></d:prop></d:propfind>'
        found = []
        for url, row in self._multistatus("PROPFIND", home or base, body, depth="1"):
            kinds = [node.get("name") for node in row.iter(f"{CAL}comp")]
            if row.find(f".//{DAV}resourcetype/{CAL}calendar") is not None and (not kinds or "VEVENT" in kinds):
                found.append((url, row.findtext(f".//{DAV}displayname") or "Календар"))
        wanted = str(self.credentials.get("calendar_name") or "").strip().lower()
        chosen = next((row for row in found if row[1].strip().lower() == wanted), None) if wanted else (found[0] if found else None)
        if not chosen:
            names = ", ".join(name for _url, name in found)
            raise ConnectorError(f"няма календар с това име; има: {names}" if found and wanted else "на този адрес няма календар")
        return {"calendar_url": chosen[0], "calendar_name": chosen[1]}

    def _property(self, url: str, name: str, space: str) -> str | None:
        prefix = "c" if space == CAL else "d"
        body = f'{_HEAD}<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><{prefix}:{name}/></d:prop></d:propfind>'
        for _url, row in self._multistatus("PROPFIND", url, body, depth="0", missing_ok=True):
            href = row.findtext(f".//{space}{name}/{DAV}href")
            if href:
                return self._same(urljoin(url, href.strip()))
        return None

    def _same(self, url: str) -> str:
        """The password goes only to the service the person named, whatever the answer says."""
        if not same_owner(self._address(), url):
            raise ConnectorError("календарът сочи към чужд адрес и беше отказан")
        return url

    def _multistatus(self, method: str, url: str, body: str, depth: str, missing_ok: bool = False) -> list[tuple[str, ElementTree.Element]]:
        answer = self.call(
            method,
            self._same(url),
            headers={"Depth": depth, "Content-Type": "application/xml; charset=utf-8"},
            content=body.encode(),
            missing_ok=missing_ok,
        )
        text = str(answer.get("text") or "")
        if not answer.get("ok") or not text.strip():
            return []
        if re.search(r"<!(?:DOCTYPE|ENTITY)", text, re.IGNORECASE):
            raise ConnectorError("календарът върна непозволен отговор")
        try:
            root = ElementTree.fromstring(text.encode("utf-8"))
        except ElementTree.ParseError as exc:
            raise ConnectorError("на този адрес не отговаря календар") from exc
        return [(urljoin(url, (row.findtext(f"{DAV}href") or "").strip()), row) for row in root.findall(f"{DAV}response")]

    # ------------------------------------------------------------------ actions

    def health(self) -> dict[str, Any]:
        if self.auth_type == "ics":
            self._ics_text()
            return {"ok": True, "account": "Календар по връзка (само за четене)"}
        found = self._discover()
        self._window(utc_now(), utc_now() + timedelta(days=1))
        return {"ok": True, "account": found["calendar_name"], "remember": found}

    def _ics_text(self) -> str:
        text = str(self.call("GET", self._address()).get("text") or "")
        if "BEGIN:VCALENDAR" not in text[:2000].upper():
            raise ConnectorError("на тази връзка няма календар; нужна е връзката във формат iCal (.ics)")
        return text

    def _window(self, start: datetime, end: datetime, expand: bool = True) -> list[dict[str, Any]]:
        if self.auth_type == "ics":
            return [event_item(event["uid"], event) for event in read_events(self._ics_text(), start, end) if event.get("uid")]
        body = (
            f'{_HEAD}<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop>'
            f'<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">'
            f'<c:time-range start="{start:%Y%m%dT%H%M%SZ}" end="{end:%Y%m%dT%H%M%SZ}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>'
        )
        found = []
        for url, row in self._multistatus("REPORT", self._calendar(), body, depth="1"):
            events = read_events(row.findtext(f".//{CAL}calendar-data") or "", *((start, end) if expand else ()))
            found += [event_item(unquote(urlparse(url).path), event) for event in (events if expand else events[:1])]
        return sorted(found, key=lambda event: event["start"])

    def do_list(self, args: dict[str, Any]) -> dict[str, Any]:
        start = span_of(args)[0].astimezone(utc_now().tzinfo) if args.get("start") else utc_now()
        return {"items": self._window(start, start + timedelta(days=60))[: limit_of(args)]}

    def do_search(self, args: dict[str, Any]) -> dict[str, Any]:
        query = need(args, "query", "кажи какво да търся в календара")
        events = self._window(utc_now() - timedelta(days=90), utc_now() + timedelta(days=365))
        return {"items": matching(events, query)[: limit_of(args)]}

    def do_read(self, args: dict[str, Any]) -> dict[str, Any]:
        event_id = need(args, "id", "кажи коя среща: първо я потърси или изброй")
        if self.auth_type == "ics":
            found = next((event for event in read_events(self._ics_text()) if event.get("uid") == event_id), None)
        else:
            found = next(iter(read_events(self._event(event_id)[0])), None)
        if not found:
            raise ConnectorError("няма такава среща в календара")
        return {"item": event_item(event_id, found)}

    def _event(self, event_id: str) -> tuple[str, str]:
        answer = self.call("GET", self._url(event_id))
        headers = {name.lower(): value for name, value in (answer.get("headers") or {}).items()}
        return str(answer.get("text") or ""), headers.get("etag", "")

    def _url(self, event_id: str) -> str:
        """An event is a file in this calendar. Any other path of the server is refused."""
        calendar = self._calendar()
        folder = unquote(urlparse(calendar).path).rstrip("/") + "/"
        path = unquote(str(event_id))
        if not path.startswith(folder) or ".." in path or "?" in path or "#" in path:
            raise ConnectorError("няма такава среща в този календар")
        return urljoin(calendar, "/".join(_quoted(part) for part in path.split("/")))

    def _writable(self) -> None:
        if self.auth_type == "ics":
            raise ConnectorError("този календар е свързан само за четене; за запис го свържи с парола за приложение")

    def do_create(self, args: dict[str, Any]) -> dict[str, Any]:
        self._writable()
        title = title_of(args)
        if not title:
            raise ConnectorError("кажи как да се казва срещата")
        start, end = span_of(args)
        uid = str(uuid4())
        guests = addresses(args["attendees"], "кажи имейлите на поканените") if args.get("attendees") else []
        text = write_event(uid, title, start, end, text_of(args), str(args.get("location") or ""), guests)
        url = urljoin(self._calendar().rstrip("/") + "/", f"{uid}.ics")
        self.call("PUT", url, headers={"Content-Type": "text/calendar; charset=utf-8", "If-None-Match": "*"}, content=text.encode())
        return {"ok": True, "id": unquote(urlparse(url).path), "title": title, "when": shown(start), "done": "срещата е записана в календара"}

    def do_update(self, args: dict[str, Any]) -> dict[str, Any]:
        self._writable()
        event_id = need(args, "id", "кажи коя среща: първо я потърси или изброй")
        text, etag = self._event(event_id)
        old = next(iter(read_events(text)), None)
        if not old:
            raise ConnectorError("няма такава среща в календара")
        changes: dict[str, Any] = {"title": title_of(args) or None, "body": text_of(args) or None, "location": args.get("location")}
        if args.get("start"):
            _one_time(text)
            start, end = span_of(args)
            # Преместена среща пази колко е дълга, ако никой не е казал друго.
            changes.update(start=start, end=end if args.get("end") else start + (old["end"] - old["start"]))
        self._put(event_id, change_event(text, changes), etag)
        return {"ok": True, "id": event_id, "title": changes["title"] or old["title"], "when": shown(changes.get("start") or old["start"]), "done": "срещата е променена"}

    def _put(self, event_id: str, text: str, etag: str) -> None:
        guard = {"If-Match": etag} if etag else {}
        self.call("PUT", self._url(event_id), headers={"Content-Type": "text/calendar; charset=utf-8", **guard}, content=text.encode())

    def do_delete(self, args: dict[str, Any]) -> dict[str, Any]:
        self._writable()
        event_id = need(args, "id", "кажи коя среща: първо я потърси или изброй")
        old = next(iter(read_events(self._event(event_id)[0])), None)
        self.call("DELETE", self._url(event_id))
        return {"ok": True, "id": event_id, "title": (old or {}).get("title"), "done": "срещата е изтрита"}

    # ------------------------------------------------------------------ sync

    def changes(self, cursor: str | None, known: set[str]) -> Changes:
        start, end = utc_now() - timedelta(days=30), utc_now() + timedelta(days=365)
        if self.auth_type == "ics":
            events = [event_item(event["uid"], event) for event in read_events(self._ics_text()) if event.get("uid")]
            recent = [event for event in events if (to_utc(event["end"]) or start) >= start]
            return Changes(recent[:SYNC_LIMIT], [], None, {event["id"] for event in events})
        items = self._window(start, end, expand=False)
        return Changes(items[:SYNC_LIMIT], [], None, {event["id"] for event in items})

    def gone(self, remote_id: str) -> bool:
        """An old meeting leaves the window but is still in the calendar."""
        if self.auth_type == "ics":
            return True
        return int(self.call("GET", self._url(remote_id), missing_ok=True).get("status") or 0) in {404, 410}

    def create_item(self, item: dict[str, Any]) -> dict[str, Any]:
        if not item.get("start"):
            raise ConnectorError("бележка без ден и час не може да стане среща")
        return self.do_create({"title": item["title"], "text": item["body"], **{name: item.get(name) for name in ("start", "end", "location")}})

    def update_item(self, remote_id: str, item: dict[str, Any]) -> dict[str, Any]:
        text, etag = self._event(remote_id)
        old = next(iter(read_events(text)), {})
        span: tuple[datetime | None, datetime | None] = span_of(item) if item.get("start") else (None, None)
        if span == (old.get("start"), old.get("end")):
            span = (None, None)
        elif span[0]:
            _one_time(text)
        changes = {"title": item["title"], "body": item["body"], "location": item.get("location") or "", "start": span[0], "end": span[1]}
        self._put(remote_id, change_event(text, changes), etag)
        return {"id": remote_id}


def _one_time(text: str) -> None:
    """Moving a whole series by one date would move every meeting in it, so that is left to the calendar itself."""
    if re.search(r"^RRULE:", text, re.MULTILINE | re.IGNORECASE):
        raise ConnectorError("срещата се повтаря; часът на такава среща се сменя само в самия календар")


def _quoted(part: str) -> str:
    return quote(part, safe="@:!$&'()*+,;=~-._")
