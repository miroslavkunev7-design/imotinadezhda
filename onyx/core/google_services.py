"""Gmail, Google Calendar and Google Drive through their own REST addresses."""

from __future__ import annotations

import base64
import json
from datetime import timedelta
from typing import Any
from urllib.parse import quote
from uuid import uuid4

from core.connector_base import SYNC_LIMIT, BaseAdapter, Changes, ConnectorError, addresses, item, limit_of, need, text_of, title_of, utc_now
from core.calendar_dav import span_of
from core.mail_text import read_letter, write_letter
from core.when import shown, to_utc

GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me"
CALENDAR = "https://www.googleapis.com/calendar/v3/calendars/primary/events"
DRIVE = "https://www.googleapis.com/drive/v3"
UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"
DOC, SHEET = "application/vnd.google-apps.document", "application/vnd.google-apps.spreadsheet"
FILE_FIELDS = "id,name,mimeType,modifiedTime,description,webViewLink,trashed"


class GmailAdapter(BaseAdapter):
    provider = "gmail"
    name = "Gmail"
    writes = ("draft", "send")

    def health(self) -> dict[str, Any]:
        return {"ok": True, "account": self.request("GET", f"{GMAIL}/profile").get("emailAddress")}

    def _letter(self, letter_id: str, snippet: bool = False, missing_ok: bool = False) -> dict[str, Any] | None:
        """The list gives only numbers. The letter itself comes whole, as it was sent."""
        answer = self.call("GET", f"{GMAIL}/messages/{quote(letter_id, safe='')}", params={"format": "raw"}, missing_ok=missing_ok)
        data = answer.get("data") or {}
        if not data.get("raw"):
            return None
        raw = base64.urlsafe_b64decode(data["raw"] + "=" * (-len(data["raw"]) % 4))
        received = to_utc(str(data.get("internalDate") or ""))
        return read_letter(raw, str(data["id"]), received, snippet=snippet, thread=data.get("threadId"), url=f"https://mail.google.com/mail/u/0/#all/{data['id']}")

    def _ids(self, params: dict[str, Any], most: int) -> list[str]:
        ids: list[str] = []
        token = None
        while len(ids) < most:
            data = self.request("GET", f"{GMAIL}/messages", params={**params, "maxResults": min(100, most - len(ids)), **({"pageToken": token} if token else {})})
            ids += [str(row["id"]) for row in data.get("messages") or []]
            token = data.get("nextPageToken")
            if not token:
                break
        return ids[:most]

    def do_list(self, args: dict[str, Any]) -> dict[str, Any]:
        found = self._ids({"labelIds": ["INBOX", "UNREAD"] if args.get("unread") else ["INBOX"]}, limit_of(args))
        return {"items": [letter for letter_id in found if (letter := self._letter(letter_id, snippet=True))]}

    def do_search(self, args: dict[str, Any]) -> dict[str, Any]:
        found = self._ids({"q": need(args, "query", "кажи какво да търся в пощата")}, limit_of(args))
        return {"items": [letter for letter_id in found if (letter := self._letter(letter_id, snippet=True))]}

    def do_read(self, args: dict[str, Any]) -> dict[str, Any]:
        letter = self._letter(need(args, "id", "кажи кое писмо: първо ги потърси или изброй"))
        if not letter:
            raise ConnectorError("това писмо вече го няма в пощата")
        return {"item": letter}

    def _message(self, args: dict[str, Any]) -> tuple[Any, dict[str, Any]]:
        original = self.do_read(args)["item"] if args.get("id") else None
        attachment = self._files(str(args["file"])) if args.get("file") and self._files else None
        letter = write_letter(args, str(self.credentials.get("account") or ""), original, attachment)
        raw = base64.urlsafe_b64encode(letter.as_bytes()).decode()
        return letter, {"raw": raw, **({"threadId": original["thread"]} if original and original.get("thread") else {})}

    def do_draft(self, args: dict[str, Any]) -> dict[str, Any]:
        letter, message = self._message(args)
        data = self.request("POST", f"{GMAIL}/drafts", json_body={"message": message})
        return {"ok": True, "id": data.get("id"), "to": letter["To"], "title": letter["Subject"], "url": "https://mail.google.com/mail/u/0/#drafts", "done": "черновата е в пощата"}

    def do_send(self, args: dict[str, Any]) -> dict[str, Any]:
        letter, message = self._message(args)
        data = self.request("POST", f"{GMAIL}/messages/send", json_body=message)
        if not data.get("id"):
            raise ConnectorError("Gmail не потвърди изпращането; провери в „Изпратени“")
        return {
            "ok": True, "id": data["id"], "to": letter["To"], "title": letter["Subject"],
            "url": f"https://mail.google.com/mail/u/0/#sent/{data['id']}", "done": "писмото е изпратено",
        }  # fmt: skip

    def changes(self, cursor: str | None, known: set[str]) -> Changes:
        fresh = self._history(cursor) if cursor else None
        if fresh is None:
            start = str(self.request("GET", f"{GMAIL}/profile").get("historyId") or "") or None
            ids, deleted = self._ids({"q": "newer_than:30d", "labelIds": ["INBOX"]}, SYNC_LIMIT // 2), []
        else:
            ids, deleted, start = fresh
        letters = [letter for letter_id in ids[: SYNC_LIMIT // 2] if (letter := self._letter(letter_id, missing_ok=True))]
        return Changes(letters, deleted, start)

    def _history(self, cursor: str) -> tuple[list[str], list[str], str] | None:
        added: list[str] = []
        deleted: list[str] = []
        token, last = None, cursor
        while True:
            params: dict[str, Any] = {"startHistoryId": cursor, "historyTypes": ["messageAdded", "messageDeleted"], "maxResults": 100, "labelId": "INBOX"}
            answer = self.call("GET", f"{GMAIL}/history", params={**params, **({"pageToken": token} if token else {})}, missing_ok=True)
            if answer.get("status") == 404:
                # Google пази историята около седмица. След това се чете наново.
                return None
            data = answer.get("data") or {}
            for row in data.get("history") or []:
                added += [str(entry["message"]["id"]) for entry in row.get("messagesAdded") or []]
                deleted += [str(entry["message"]["id"]) for entry in row.get("messagesDeleted") or []]
                last = str(row.get("id") or last)
            token = data.get("nextPageToken")
            if not token:
                return list(dict.fromkeys(added)), deleted, str(data.get("historyId") or last)
            if len(added) >= SYNC_LIMIT // 2:
                return list(dict.fromkeys(added)), deleted, last

    def gone(self, remote_id: str) -> bool:
        return self._letter(remote_id, missing_ok=True) is None


class GoogleCalendarAdapter(BaseAdapter):
    provider = "google_calendar"
    name = "Google Calendar"
    writes = ("create", "update", "delete")
    two_way = True

    def health(self) -> dict[str, Any]:
        data = self.request("GET", CALENDAR.removesuffix("/events"))
        return {"ok": True, "account": data.get("summary") or data.get("id")}

    @staticmethod
    def _item(row: dict[str, Any]) -> dict[str, Any]:
        start, end = row.get("start") or {}, row.get("end") or {}
        begins = start.get("dateTime") or start.get("date")
        return item(
            row.get("id"),
            row.get("summary"),
            row.get("description"),
            row.get("updated"),
            kind="event",
            start=begins,
            end=end.get("dateTime") or end.get("date"),
            when=shown(begins) if start.get("dateTime") else begins,
            location=row.get("location"),
            attendees=[guest["email"] for guest in row.get("attendees") or [] if guest.get("email")],
            url=row.get("htmlLink"),
        )

    def _events(self, params: dict[str, Any], most: int) -> dict[str, Any]:
        rows: list[dict[str, Any]] = []
        token = None
        while True:
            page = {**params, "maxResults": min(250, most), **({"pageToken": token} if token else {})}
            answer = self.call("GET", CALENDAR, params=page, missing_ok=True)
            if answer.get("status") == 410:
                return {"expired": True, "rows": [], "cursor": None}
            if int(answer.get("status") or 0) >= 400:
                raise ConnectorError(self.problem(int(answer["status"])))
            data = answer.get("data") or {}
            rows += data.get("items") or []
            token = data.get("nextPageToken")
            if not token or len(rows) >= most:
                return {"rows": rows, "cursor": None if token else data.get("nextSyncToken")}

    def do_list(self, args: dict[str, Any]) -> dict[str, Any]:
        start = span_of(args)[0] if args.get("start") else utc_now()
        params = {"timeMin": start.isoformat(), "singleEvents": "true", "orderBy": "startTime"}
        return {"items": [self._item(row) for row in self._events(params, limit_of(args))["rows"]][: limit_of(args)]}

    def do_search(self, args: dict[str, Any]) -> dict[str, Any]:
        params = {
            "q": need(args, "query", "кажи какво да търся в календара"),
            "timeMin": (utc_now() - timedelta(days=90)).isoformat(),
            "singleEvents": "true",
            "orderBy": "startTime",
        }
        return {"items": [self._item(row) for row in self._events(params, limit_of(args))["rows"]][: limit_of(args)]}

    def _url(self, event_id: str) -> str:
        return f"{CALENDAR}/{quote(event_id, safe='')}"

    def do_read(self, args: dict[str, Any]) -> dict[str, Any]:
        return {"item": self._item(self.request("GET", self._url(need(args, "id", "кажи коя среща: първо я потърси или изброй"))))}

    @staticmethod
    def _body(args: dict[str, Any], creating: bool) -> dict[str, Any]:
        body: dict[str, Any] = {}
        for name, value in (("summary", title_of(args)), ("description", text_of(args)), ("location", str(args.get("location") or ""))):
            if value:
                body[name] = value
        if creating or args.get("start"):
            start, end = span_of(args)
            body["start"] = {"dateTime": start.isoformat(), "timeZone": "Europe/Sofia"}
            body["end"] = {"dateTime": end.isoformat(), "timeZone": "Europe/Sofia"}
        if args.get("attendees"):
            body["attendees"] = [{"email": address} for address in addresses(args["attendees"], "кажи имейлите на поканените")]
        return body

    def do_create(self, args: dict[str, Any]) -> dict[str, Any]:
        if not title_of(args):
            raise ConnectorError("кажи как да се казва срещата")
        body = self._body(args, creating=True)
        data = self.request("POST", CALENDAR, json_body=body, params={"sendUpdates": "all" if body.get("attendees") else "none"})
        return self._done(data, "срещата е записана в календара")

    def do_update(self, args: dict[str, Any]) -> dict[str, Any]:
        event_id = need(args, "id", "кажи коя среща: първо я потърси или изброй")
        if args.get("start") and not args.get("end"):
            old = self.do_read(args)["item"]
            start = span_of(args)[0]
            begins, ends = to_utc(old.get("start")), to_utc(old.get("end"))
            args = {**args, "end": (start + (ends - begins)).isoformat() if begins and ends else None}
        body = self._body(args, creating=False)
        if not body:
            raise ConnectorError("кажи какво да се промени в срещата")
        return self._done(self.request("PATCH", self._url(event_id), json_body=body), "срещата е променена")

    def do_delete(self, args: dict[str, Any]) -> dict[str, Any]:
        event_id = need(args, "id", "кажи коя среща: първо я потърси или изброй")
        old = self.do_read(args)["item"]
        self.call("DELETE", self._url(event_id))
        return {"ok": True, "id": event_id, "title": old["title"], "done": "срещата е изтрита"}

    def _done(self, data: dict[str, Any], what: str) -> dict[str, Any]:
        event = self._item(data)
        return {"ok": True, "id": event["id"], "title": event["title"], "when": event.get("when"), "url": event.get("url"), "done": what}

    def changes(self, cursor: str | None, known: set[str]) -> Changes:
        found = self._events({"syncToken": cursor}, SYNC_LIMIT * 5) if cursor else {"expired": True}
        whole = bool(found.get("expired"))
        if whole:
            found = self._events({"timeMin": (utc_now() - timedelta(days=30)).isoformat()}, SYNC_LIMIT * 5)
        rows = [row for row in found["rows"] if row.get("status") != "cancelled"]
        deleted = [str(row["id"]) for row in found["rows"] if row.get("status") == "cancelled"]
        return Changes([self._item(row) for row in rows], deleted, found["cursor"], {str(row["id"]) for row in rows} if whole and found["cursor"] else None)

    def gone(self, remote_id: str) -> bool:
        answer = self.call("GET", self._url(remote_id), missing_ok=True)
        return int(answer.get("status") or 0) in {404, 410} or (answer.get("data") or {}).get("status") == "cancelled"

    def create_item(self, item: dict[str, Any]) -> dict[str, Any]:
        if not item.get("start"):
            raise ConnectorError("бележка без ден и час не може да стане среща")
        return self.do_create({**item, "id": None, "text": item["body"]})

    def update_item(self, remote_id: str, item: dict[str, Any]) -> dict[str, Any]:
        body = {"summary": item["title"], "description": item["body"], "location": item.get("location") or ""}
        old = self.do_read({"id": remote_id})["item"]
        if item.get("start") and (to_utc(item["start"]), to_utc(item.get("end"))) != (to_utc(old.get("start")), to_utc(old.get("end"))):
            body.update({name: value for name, value in self._body(item, creating=False).items() if name in {"start", "end"}})
        return self.request("PATCH", self._url(remote_id), json_body=body)


class DriveAdapter(BaseAdapter):
    provider = "google_drive"
    name = "Google Drive"
    writes = ("create", "update")
    two_way = True
    rich = True

    def health(self) -> dict[str, Any]:
        user = self.request("GET", f"{DRIVE}/about", params={"fields": "user"}).get("user") or {}
        return {"ok": True, "account": user.get("emailAddress") or user.get("displayName")}

    @staticmethod
    def _item(row: dict[str, Any], body: str | None = None) -> dict[str, Any]:
        text = body if body is not None else row.get("description")
        return item(row.get("id"), row.get("name"), text, row.get("modifiedTime"), kind="file", complete=body is not None, url=row.get("webViewLink"), type=row.get("mimeType"))

    def _files_page(self, query: str, most: int, newest: bool = True) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        token = None
        while len(rows) < most:
            params = {"q": query, "pageSize": min(100, most - len(rows)), "fields": f"nextPageToken,files({FILE_FIELDS})"}
            params |= {"orderBy": "modifiedTime desc"} if newest else {}
            data = self.request("GET", f"{DRIVE}/files", params={**params, **({"pageToken": token} if token else {})})
            rows += data.get("files") or []
            token = data.get("nextPageToken")
            if not token:
                break
        return rows[:most]

    def do_list(self, args: dict[str, Any]) -> dict[str, Any]:
        return {"items": [self._item(row) for row in self._files_page("trashed = false", limit_of(args))]}

    def do_search(self, args: dict[str, Any]) -> dict[str, Any]:
        words = need(args, "query", "кажи какво да търся в Drive").replace("\\", "\\\\").replace("'", "\\'")
        query = f"trashed = false and (name contains '{words}' or fullText contains '{words}')"
        return {"items": [self._item(row) for row in self._files_page(query, limit_of(args), newest=False)]}

    def do_read(self, args: dict[str, Any]) -> dict[str, Any]:
        file_id = need(args, "id", "кажи кой файл: първо го потърси или изброй")
        row = self.request("GET", self._url(file_id), params={"fields": FILE_FIELDS})
        text = self._text(row)
        if text is None:
            return {"item": self._item(row), "message": "Този файл не е текст. Отвори го от връзката."}
        return {"item": self._item(row, text[:20_000])}

    @staticmethod
    def _url(file_id: str, base: str = f"{DRIVE}/files") -> str:
        return f"{base}/{quote(file_id, safe='')}"

    def _text(self, row: dict[str, Any]) -> str | None:
        kind = str(row.get("mimeType") or "")
        if kind in {DOC, SHEET}:
            answer = self.call("GET", f"{self._url(row['id'])}/export", params={"mimeType": "text/plain" if kind == DOC else "text/csv"})
        elif kind.startswith("text/") or kind == "application/json":
            answer = self.call("GET", self._url(row["id"]), params={"alt": "media"})
        else:
            return None
        return str(answer.get("text") or "").lstrip("\ufeff")

    def _upload(self, method: str, url: str, about: dict[str, Any], kind: str, content: bytes) -> dict[str, Any]:
        mark = f"onyx-{uuid4().hex}"
        head = f"--{mark}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{json.dumps(about, ensure_ascii=False)}\r\n--{mark}\r\nContent-Type: {kind}\r\n\r\n"
        body = head.encode() + content + f"\r\n--{mark}--".encode()
        params = {"uploadType": "multipart", "fields": "id,name,webViewLink"}
        return self.request(method, url, headers={"Content-Type": f"multipart/related; boundary={mark}"}, params=params, content=body)

    def do_create(self, args: dict[str, Any]) -> dict[str, Any]:
        """A Google document from text, or a file of the agent as it is."""
        if args.get("file") and self._files:
            name, content = self._files(str(args["file"]))
            about, kind = {"name": title_of(args) or name}, "application/octet-stream"
        else:
            if not title_of(args) or not text_of(args):
                raise ConnectorError("кажи името на документа и какво да пише в него")
            about, kind, content = {"name": title_of(args), "mimeType": DOC}, "text/plain; charset=UTF-8", text_of(args).encode()
        data = self._upload("POST", UPLOAD, about, kind, content)
        return {"ok": True, "id": data.get("id"), "title": data.get("name") or about["name"], "url": data.get("webViewLink"), "done": "файлът е в Drive"}

    def do_update(self, args: dict[str, Any]) -> dict[str, Any]:
        file_id = need(args, "id", "кажи кой файл: първо го потърси или изброй")
        about = {"name": title_of(args)} if title_of(args) else {}
        if text_of(args):
            data = self._upload("PATCH", self._url(file_id, UPLOAD), about, "text/plain; charset=UTF-8", text_of(args).encode())
        elif about:
            data = self.request("PATCH", self._url(file_id), json_body=about, params={"fields": "id,name,webViewLink"})
        else:
            raise ConnectorError("кажи какво да се промени във файла")
        return {"ok": True, "id": file_id, "title": data.get("name"), "url": data.get("webViewLink"), "done": "файлът е променен"}

    def changes(self, cursor: str | None, known: set[str]) -> Changes:
        """Text files and documents. At first the 50 newest ones, then only what has changed."""
        if not cursor:
            start = self.request("GET", f"{DRIVE}/changes/startPageToken").get("startPageToken")
            readable = f"mimeType = '{DOC}' or mimeType = '{SHEET}' or mimeType contains 'text/'"
            rows, deleted = self._files_page(f"trashed = false and ({readable})", 50), []
            return Changes(self._whole(rows), deleted, str(start or "") or None)
        rows, deleted, token = [], [], cursor
        for _page in range(10):
            fields = f"nextPageToken,newStartPageToken,changes(fileId,removed,file({FILE_FIELDS}))"
            data = self.request("GET", f"{DRIVE}/changes", params={"pageToken": token, "pageSize": 100, "fields": fields})
            for change in data.get("changes") or []:
                if change.get("removed") or (change.get("file") or {}).get("trashed"):
                    deleted.append(str(change.get("fileId")))
                elif change.get("file"):
                    rows.append(change["file"])
            token = data.get("newStartPageToken") or data.get("nextPageToken") or token
            if not data.get("nextPageToken") or len(rows) >= SYNC_LIMIT:
                break
        return Changes(self._whole(rows), deleted, token)

    def _whole(self, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        texts = ((row, self._text(row)) for row in {row["id"]: row for row in rows}.values())
        return [self._item(row, text) for row, text in texts if text is not None]

    def create_item(self, item: dict[str, Any]) -> dict[str, Any]:
        return self.do_create({"title": item["title"], "text": item["body"] or item["title"]})

    def update_item(self, remote_id: str, item: dict[str, Any]) -> dict[str, Any]:
        return self.do_update({"id": remote_id, "title": item["title"], "text": item["body"] or item["title"]})
