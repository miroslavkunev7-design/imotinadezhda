"""Small services with a memory of their own, answering as the real ones do: also with their errors and odd replies.

They stand behind the transport of the connections, so the tests see the exact requests that would have gone out.
"""

from __future__ import annotations

import base64
import imaplib
import json
import os
import re
import smtplib
import socketserver
import sys
import threading
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from email import message_from_bytes, policy
from email.message import EmailMessage
from typing import Any
from urllib.parse import unquote, urlparse
from uuid import uuid4

import pytest

from core.config import Settings
from core.db import Database
from core.integration_rows import IntegrationRows
from core.plugin_sandbox import Job

STAMP = "2026-12-20T10:00:00Z"


def answer(status: int = 200, data: Any = None, text: str | None = None, headers: dict[str, str] | None = None) -> dict[str, Any]:
    body = text if text is not None else json.dumps(data, ensure_ascii=False) if data is not None else ""
    return {"status": status, "ok": status < 400, "data": data, "text": body, "headers": headers or {}}


class FakeWeb:
    """The internet of the tests: each host is one service, everything asked for is kept."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.github, self.slack, self.notion = GitHub(), Slack(), Notion()
        self.gmail, self.calendar, self.drive, self.dav = Gmail(), GoogleCalendar(), Drive(), Dav()
        self.google_tokens = {"good"}
        self.token_server: Any = None

    def request(self, method: str, url: str, headers=None, json_body=None, params=None, timeout=20, content=None, form=None) -> dict[str, Any]:
        call = {"method": method, "url": url, "headers": dict(headers or {}), "json": json_body, "params": dict(params or {}), "content": content, "form": form}
        self.calls.append(call)
        host, path = urlparse(url).hostname, urlparse(url).path
        if path.endswith("/token") or path.endswith("/access_token") or path.endswith("oauth.v2.access"):
            return self.token_server(call)
        key = call["headers"].get("Authorization", "")
        if host == "api.github.com":
            return self.github(call, path, key)
        if host == "slack.com":
            return self.slack(call, path, key)
        if host == "api.notion.com":
            return self.notion(call, path, key)
        if host == "dav.example.com":
            return self.dav(call, path, key)
        if key.removeprefix("Bearer ") not in self.google_tokens:
            return answer(401, {"error": {"message": "Invalid Credentials"}})
        if host == "gmail.googleapis.com":
            return self.gmail(call, path.partition("/users/me")[2])
        if "/calendar/v3/" in path:
            return self.calendar(call, path.partition("/primary")[2])
        return self.drive(call, path)

    def writes(self, *hosts: str) -> list[dict[str, Any]]:
        """What would have changed something outside. Searches by POST are not among them."""
        reads = ("/search", "/auth.test")
        return [
            call for call in self.calls
            if call["method"] not in {"GET", "PROPFIND", "REPORT"} and not call["url"].endswith(reads) and (not hosts or urlparse(call["url"]).hostname in hosts)
        ]  # fmt: skip


class GitHub:
    def __init__(self) -> None:
        self.issues: dict[int, dict[str, Any]] = {}
        self.comments: dict[int, list[dict[str, Any]]] = {}
        self.clock = datetime(2026, 12, 20, 10, tzinfo=timezone.utc)

    def _now(self) -> str:
        self.clock += timedelta(minutes=1)
        return self.clock.strftime("%Y-%m-%dT%H:%M:%SZ")

    def add(self, title: str, body: str = "", pull: bool = False) -> int:
        number = len(self.issues) + 1
        row = {"number": number, "title": title, "body": body, "state": "open", "updated_at": self._now(), "html_url": f"https://github.com/ana/imoti/issues/{number}"}
        self.issues[number] = row | ({"pull_request": {}} if pull else {})
        return number

    def edit(self, number: int, **values: Any) -> None:
        self.issues[number].update(values, updated_at=self._now())

    def __call__(self, call: dict[str, Any], path: str, key: str) -> dict[str, Any]:
        if key != "Bearer good":
            return answer(401, {"message": "Bad credentials"})
        if path == "/user":
            return answer(200, {"login": "ana"})
        if path == "/search/issues":
            word = call["params"]["q"].split(" repo:")[0].lower()
            return answer(200, {"items": [row for row in self.issues.values() if word in row["title"].lower()]})
        if not path.startswith("/repos/ana/imoti"):
            return answer(404, {"message": "Not Found"})
        rest = path.removeprefix("/repos/ana/imoti")
        if not rest:
            return answer(200, {"full_name": "ana/imoti"})
        found = re.fullmatch(r"/issues(?:/(\d+))?(/comments)?", rest)
        number = int(found[1]) if found and found[1] else None
        if number is None:
            if call["method"] == "POST":
                return answer(201, self.issues[self.add(call["json"]["title"], call["json"].get("body") or "")])
            since = call["params"].get("since") or ""
            rows = [row for row in self.issues.values() if row["updated_at"] >= since and (call["params"]["state"] == "all" or row["state"] == "open")]
            page, size = int(call["params"]["page"]), int(call["params"]["per_page"])
            return answer(200, sorted(rows, key=lambda row: row["updated_at"])[(page - 1) * size : page * size])
        if number not in self.issues:
            return answer(404, {"message": "Not Found"})
        if found[2]:
            notes = self.comments.setdefault(number, [])
            if call["method"] == "POST":
                notes.append({"body": call["json"]["body"], "user": {"login": "ana"}, "html_url": f"https://github.com/ana/imoti/issues/{number}#c1"})
                return answer(201, notes[-1])
            return answer(200, notes)
        if call["method"] == "PATCH":
            self.edit(number, **call["json"])
        return answer(200, dict(self.issues[number]))


class Slack:
    def __init__(self) -> None:
        self.messages: list[dict[str, Any]] = [{"ts": "1766220000.000100", "text": "Оглед в Лозенец &amp; Изток", "user": "U1"}]

    def __call__(self, call: dict[str, Any], path: str, key: str) -> dict[str, Any]:
        name = path.removeprefix("/api/")
        if key != "Bearer good":
            # Slack отговаря с 200 и ok: false.
            return answer(200, {"ok": False, "error": "invalid_auth"})
        if name == "auth.test":
            return answer(200, {"ok": True, "team": "Агенция", "user": "onyx"})
        if name == "conversations.list":
            return answer(200, {"ok": True, "channels": [{"id": "C00000001", "name": "ogledi"}]})
        if name == "users.info":
            return answer(200, {"ok": True, "user": {"real_name": "Мария Петрова"}})
        if name in {"conversations.history", "conversations.replies"}:
            if call["params"]["channel"] != "C00000001":
                return answer(200, {"ok": False, "error": "channel_not_found"})
            oldest = call["params"].get("oldest") or "0"
            return answer(200, {"ok": True, "messages": [row for row in reversed(self.messages) if row["ts"] > oldest]})
        if name == "chat.postMessage":
            self.messages.append({"ts": f"17662300{len(self.messages):02d}.000100", "text": call["json"]["text"], "user": "U2"})
            return answer(200, {"ok": True, "ts": self.messages[-1]["ts"]})
        if name == "chat.getPermalink":
            return answer(200, {"ok": True, "permalink": "https://agencia.slack.com/archives/C00000001/p1"})
        return answer(200, {"ok": False, "error": "unknown_method"})


PARENT = "aaaaaaaabbbb4ccc8dddeeeeeeeeeeee"


class Notion:
    def __init__(self) -> None:
        self.pages: dict[str, dict[str, Any]] = {}
        self.blocks: dict[str, list[dict[str, Any]]] = {}
        self.minute = 0
        self.add("Имоти", [], PARENT)

    def add(self, title: str, lines: list[str], page_id: str | None = None, kind: str = "paragraph") -> str:
        page_id = page_id or f"{len(self.pages):032x}"
        self.blocks[page_id] = [self._block(line, kind) for line in lines]
        self.pages[page_id] = {
            "object": "page", "id": page_id, "url": f"https://www.notion.so/{page_id}", "last_edited_time": self._now(),
            "properties": {"title": {"type": "title", "title": [{"plain_text": title}]}},
        }  # fmt: skip
        return page_id

    def _now(self) -> str:
        self.minute += 1
        return f"2026-12-20T10:{self.minute:02d}:00.000Z"

    def _block(self, line: str, kind: str = "paragraph") -> dict[str, Any]:
        self.count = getattr(self, "count", 0) + 1
        return {"object": "block", "id": f"b{self.count}", "type": kind, "has_children": False, kind: {"rich_text": [{"plain_text": line}]}}

    def text(self, page_id: str) -> list[str]:
        return [block[block["type"]]["rich_text"][0]["plain_text"] for block in self.blocks[page_id]]

    def __call__(self, call: dict[str, Any], path: str, key: str) -> dict[str, Any]:
        if key != "Bearer good":
            return answer(401, {"object": "error", "code": "unauthorized"})
        path = path.removeprefix("/v1")
        if path == "/users/me":
            return answer(200, {"object": "user", "bot": {"workspace_name": "Агенция"}})
        if path == "/search":
            word = str(call["json"].get("query") or "").lower()
            rows = [row for row in self.pages.values() if word in row["properties"]["title"]["title"][0]["plain_text"].lower()]
            return answer(200, {"results": sorted(rows, key=lambda row: row["last_edited_time"], reverse=True), "has_more": False})
        if path == "/pages":
            title = next(iter(call["json"]["properties"].values()))["title"][0]["text"]["content"]
            page_id = self.add(title, [block["paragraph"]["rich_text"][0]["text"]["content"] for block in call["json"]["children"]])
            return answer(200, self.pages[page_id])
        found = re.fullmatch(r"/(pages|blocks|databases)/(\w+)(/children)?", path)
        kind, one = found[1], found[2]
        if kind == "blocks" and not found[3]:
            for page_id, rows in self.blocks.items():
                self.blocks[page_id] = [row for row in rows if row["id"] != one]
            return answer(200, {})
        if one not in self.pages:
            return answer(404, {"object": "error"})
        if kind == "pages":
            if call["method"] == "PATCH":
                title = next(iter(call["json"]["properties"].values()))["title"][0]["text"]["content"]
                self.pages[one]["properties"]["title"]["title"] = [{"plain_text": title}]
                self.pages[one]["last_edited_time"] = self._now()
            return answer(200, self.pages[one])
        if call["method"] == "PATCH":
            self.blocks[one] += [self._block(block["paragraph"]["rich_text"][0]["text"]["content"]) for block in call["json"]["children"]]
            self.pages[one]["last_edited_time"] = self._now()
        return answer(200, {"results": self.blocks[one], "has_more": False})


class Gmail:
    def __init__(self) -> None:
        self.box: dict[str, bytes] = {}
        self.sent: list[dict[str, Any]] = []
        self.drafts: list[dict[str, Any]] = []
        self.history: list[dict[str, Any]] = []

    def add(self, sender: str, subject: str, body: str) -> str:
        letter_id = f"m{len(self.box) + 1}"
        self.box[letter_id] = letter(sender, subject, body)
        self.history.append({"id": str(100 + len(self.history)), "messagesAdded": [{"message": {"id": letter_id}}]})
        return letter_id

    def __call__(self, call: dict[str, Any], path: str) -> dict[str, Any]:
        if path == "/profile":
            return answer(200, {"emailAddress": "ana@gmail.com", "historyId": str(99 + len(self.history))})
        if path == "/messages":
            # Истинският списък дава само номера, без тема и без дата.
            return answer(200, {"messages": [{"id": name, "threadId": f"t-{name}"} for name in reversed(self.box)], "resultSizeEstimate": len(self.box)})
        if path in {"/messages/send", "/drafts"}:
            store = self.sent if path == "/messages/send" else self.drafts
            store.append(call["json"])
            return answer(200, {"id": f"s{len(store)}"})
        if path == "/history":
            start = int(call["params"]["startHistoryId"])
            return answer(200, {"history": [row for row in self.history if int(row["id"]) > start], "historyId": str(99 + len(self.history))})
        name = path.removeprefix("/messages/")
        if name not in self.box:
            return answer(404, {"error": {"message": "Not Found"}})
        raw = base64.urlsafe_b64encode(self.box[name]).decode().rstrip("=")
        return answer(200, {"id": name, "threadId": f"t-{name}", "internalDate": "1766224800000", "raw": raw})


class GoogleCalendar:
    def __init__(self) -> None:
        self.events: dict[str, dict[str, Any]] = {}
        self.version = 0

    def add(self, summary: str, start: str, end: str, **more: Any) -> str:
        event_id = f"ev{len(self.events) + 1}"
        self._put(event_id, {"summary": summary, "start": {"dateTime": start}, "end": {"dateTime": end}, **more})
        return event_id

    def _put(self, event_id: str, values: dict[str, Any]) -> dict[str, Any]:
        self.version += 1
        old = self.events.get(event_id) or {"id": event_id, "status": "confirmed", "htmlLink": f"https://calendar.google.com/event?eid={event_id}"}
        self.events[event_id] = {**old, **values, "updated": f"2026-12-20T10:{self.version:02d}:00Z", "_v": self.version}
        return {name: value for name, value in self.events[event_id].items() if name != "_v"}

    def __call__(self, call: dict[str, Any], path: str) -> dict[str, Any]:
        event_id = unquote(path.removeprefix("/events").strip("/"))
        if not path:
            return answer(200, {"id": "ana@gmail.com", "summary": "Ана"})
        if not event_id:
            if call["method"] == "POST":
                return answer(200, self._put(f"ev{len(self.events) + 1}", call["json"]))
            since = int(call["params"].get("syncToken") or 0)
            word = str(call["params"].get("q") or "").lower()
            rows = [row for row in self.events.values() if row["_v"] > since and word in str(row.get("summary")).lower() and (since or row["status"] != "cancelled")]
            return answer(200, {"items": [{name: value for name, value in row.items() if name != "_v"} for row in rows], "nextSyncToken": str(self.version)})
        if event_id not in self.events:
            return answer(404, {"error": {"message": "Not Found"}})
        if call["method"] == "PATCH":
            return answer(200, self._put(event_id, call["json"]))
        if call["method"] == "DELETE":
            self._put(event_id, {"status": "cancelled"})
            return answer(204)
        return answer(200, {name: value for name, value in self.events[event_id].items() if name != "_v"})


class Drive:
    def __init__(self) -> None:
        self.files: dict[str, dict[str, Any]] = {}

    def add(self, name: str, text: str, kind: str = "application/vnd.google-apps.document") -> str:
        file_id = f"f{len(self.files) + 1}"
        self.files[file_id] = {
            "id": file_id, "name": name, "mimeType": kind, "modifiedTime": f"2026-12-20T10:{len(self.files):02d}:00Z",
            "webViewLink": f"https://docs.google.com/document/d/{file_id}", "text": text,
        }  # fmt: skip
        return file_id

    def __call__(self, call: dict[str, Any], path: str) -> dict[str, Any]:
        if path.endswith("/about"):
            return answer(200, {"user": {"emailAddress": "ana@gmail.com"}})
        if "/upload/" in path:
            parts = call["content"].decode().split("\r\n\r\n")
            about, text = json.loads(parts[1].split("\r\n--")[0]), parts[2].split("\r\n--")[0]
            file_id = path.rpartition("/files")[2].strip("/")
            if file_id:
                self.files[file_id].update(text=text, **about)
            else:
                file_id = self.add(about["name"], text, about.get("mimeType") or "application/octet-stream")
            return answer(200, self._shown(file_id))
        file_id = path.rpartition("/files")[2].strip("/").partition("/")[0]
        if not file_id:
            words = re.findall(r"name contains '([^']+)'", call["params"]["q"])
            return answer(200, {"files": [self._shown(name) for name, row in self.files.items() if not words or words[0].lower() in f"{row['name']} {row['text']}".lower()]})
        if file_id not in self.files:
            return answer(404, {"error": {"message": "File not found"}})
        if path.endswith("/export") or call["params"].get("alt") == "media":
            return answer(200, None, "\ufeff" + self.files[file_id]["text"])
        if call["method"] == "PATCH":
            self.files[file_id].update(call["json"])
        return answer(200, self._shown(file_id))

    def _shown(self, file_id: str) -> dict[str, Any]:
        return {name: value for name, value in self.files[file_id].items() if name != "text"}


class Dav:
    """One CalDAV server with one person and two calendars. Everything is asked in three steps, as RFC 6764 says."""

    HOME = "/calendars/ana/"

    def __init__(self) -> None:
        self.events: dict[str, str] = {}
        self.other = ""
        self.doctype = False

    def add(self, name: str, text: str) -> str:
        path = f"{self.HOME}work/{name}.ics"
        self.events[path] = text
        return path

    def __call__(self, call: dict[str, Any], path: str, key: str) -> dict[str, Any]:
        path = unquote(path)
        if path == "/private.ics":
            return answer(200, None, next(iter(self.events.values()), "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"))
        if key != "Basic " + base64.b64encode(b"ana@example.com:app-pass").decode():
            return answer(401)
        method = call["method"]
        body = (call["content"] or b"").decode()
        if method == "PROPFIND" and "current-user-principal" in body:
            return self._xml(path, f"<d:current-user-principal><d:href>{self.other or '/principals/ana/'}</d:href></d:current-user-principal>")
        if method == "PROPFIND" and "calendar-home-set" in body:
            return self._xml(path, f"<c:calendar-home-set><d:href>{self.HOME}</d:href></c:calendar-home-set>")
        if method == "PROPFIND":
            rows = "".join(self._row(f"{self.HOME}{name}/", f"<d:resourcetype><d:collection/>{mark}</d:resourcetype><d:displayname>{label}</d:displayname>{kind}")
                for name, label, mark, kind in (
                    ("inbox", "Входящи", "", ""),
                    ("tasks", "Задачи", "<c:calendar/>", '<c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set>'),
                    ("work", "Работа", "<c:calendar/>", '<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>'),
                ))  # fmt: skip
            return answer(207, None, self._wrap(rows))
        if method == "REPORT":
            rows = "".join(self._row(name, f"<c:calendar-data><![CDATA[{text}]]></c:calendar-data>") for name, text in self.events.items())
            return answer(207, None, self._wrap(rows))
        if method == "PUT":
            if call["headers"].get("If-None-Match") == "*" and path in self.events or call["headers"].get("If-Match") not in (None, self._tag(path)):
                return answer(412)
            self.events[path] = body
            return answer(201)
        if path not in self.events:
            return answer(404)
        if method == "DELETE":
            del self.events[path]
            return answer(204)
        return answer(200, None, self.events[path], {"ETag": self._tag(path)})

    def _tag(self, path: str) -> str:
        return f'"{abs(hash(self.events.get(path)))}"'

    def _xml(self, path: str, prop: str) -> dict[str, Any]:
        return answer(207, None, self._wrap(self._row(path, prop)))

    @staticmethod
    def _row(path: str, prop: str) -> str:
        return f"<d:response><d:href>{path}</d:href><d:propstat><d:prop>{prop}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>"

    def _wrap(self, rows: str) -> str:
        head = '<?xml version="1.0"?>' + ('<!DOCTYPE x [<!ENTITY a "b">]>' if self.doctype else "")
        return f'{head}<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">{rows}</d:multistatus>'


def letter(sender: str, subject: str, body: str, html: bool = False) -> bytes:
    message = EmailMessage(policy=policy.SMTP)
    message["From"], message["To"], message["Subject"] = sender, "ana@example.com", subject
    message["Date"], message["Message-ID"] = "Sun, 20 Dec 2026 12:00:00 +0200", f"<{abs(hash(subject))}@example.com>"
    message.set_content(body, subtype="html" if html else "plain")
    return message.as_bytes()


class MailServer:
    """A mailbox on this machine that speaks real IMAP and SMTP over sockets. The TLS in front of it is the only thing left out."""

    def __init__(self, user: str = "ana@example.com", password: str = "app-pass") -> None:
        self.user, self.password = user, password
        self.inbox: dict[int, bytes] = {}
        self.folders: dict[str, list[bytes]] = {"Drafts": [], "Sent": []}
        self.sent: list[dict[str, Any]] = []
        self.logins: list[tuple[str, bool]] = []
        self.commands: list[str] = []
        self.smtp_down = False
        self.imap = self._serve(_Imap)
        self.smtp = self._serve(_Smtp)

    def _serve(self, handler: Any) -> socketserver.ThreadingTCPServer:
        server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
        server.daemon_threads = True
        server.box = self  # type: ignore[attr-defined]
        threading.Thread(target=server.serve_forever, daemon=True).start()
        return server

    def add(self, sender: str, subject: str, body: str, html: bool = False) -> int:
        uid = max(self.inbox, default=0) + 1
        self.inbox[uid] = letter(sender, subject, body, html)
        return uid

    def close(self) -> None:
        for server in (self.imap, self.smtp):
            server.shutdown()
            server.server_close()

    def open_imap(self, _host: str) -> imaplib.IMAP4:
        return imaplib.IMAP4("127.0.0.1", self.imap.server_address[1], timeout=5)

    def open_smtp(self, _host: str, _port: int) -> smtplib.SMTP:
        if self.smtp_down:
            raise OSError("closed")
        return smtplib.SMTP("127.0.0.1", self.smtp.server_address[1], timeout=5)


class _Imap(socketserver.StreamRequestHandler):
    def _say(self, text: str) -> None:
        self.wfile.write(text.encode() + b"\r\n")

    def handle(self) -> None:
        box: MailServer = self.server.box  # type: ignore[attr-defined]
        self._say("* OK ready")
        while line := self.rfile.readline():
            tag, _, rest = line.decode().strip().partition(" ")
            literal = b""
            if size := re.search(r"\{(\d+)\}$", rest):
                self._say("+ go on")
                literal = self.rfile.read(int(size[1]))
                self.rfile.readline()
            command = rest.split(" ")[0].upper()
            box.commands.append(rest)
            if command == "CAPABILITY":
                self._say("* CAPABILITY IMAP4rev1")
            elif command == "LOGIN":
                user, password = re.fullmatch(r'LOGIN "?([^" ]+)"? "?([^"]*?)"?', rest).groups()
                good = (user, password) == (box.user, box.password)
                box.logins.append((password, good))
                if not good:
                    self._say(f"{tag} NO [AUTHENTICATIONFAILED] Invalid credentials")
                    continue
            elif command in {"SELECT", "EXAMINE"}:
                self._say(f"* {len(box.inbox)} EXISTS")
                self._say("* OK [UIDVALIDITY 7] UIDs valid")
            elif command == "LIST":
                self._say('* LIST (\\HasNoChildren \\Drafts) "/" "Drafts"')
                self._say('* LIST (\\HasNoChildren \\Sent) "/" "Sent"')
            elif command == "APPEND":
                box.folders[rest.split(" ")[1].strip('"')].append(literal)
            elif command == "UID" and "SEARCH" in rest:
                self._say(f"* SEARCH {' '.join(map(str, self._search(box, rest, literal)))}")
            elif command == "UID":
                for uid in (int(number) for number in rest.split(" ")[2].split(",")):
                    if uid in box.inbox:
                        raw = box.inbox[uid]
                        self.wfile.write(f'* {uid} FETCH (UID {uid} INTERNALDATE "20-Dec-2026 12:00:00 +0200" BODY[]<0> {{{len(raw)}}}\r\n'.encode() + raw + b")\r\n")
            elif command == "LOGOUT":
                self._say("* BYE")
                self._say(f"{tag} OK")
                return
            self._say(f"{tag} OK done")

    @staticmethod
    def _search(box: MailServer, rest: str, literal: bytes) -> list[int]:
        if literal:
            word = literal.decode().lower()
            texts = {uid: message_from_bytes(raw, policy=policy.default) for uid, raw in box.inbox.items()}
            return [uid for uid, mail in texts.items() if word in f"{mail['subject']} {mail.get_content()}".lower()]
        if found := re.search(r"UID (\S+)$", rest):
            start, _, end = found[1].partition(":")
            return [uid for uid in box.inbox if (uid >= int(start) if end else uid in {int(number) for number in start.split(",")})] or ([max(box.inbox)] if end and box.inbox else [])
        return list(box.inbox)


class _Smtp(socketserver.StreamRequestHandler):
    def _say(self, text: str) -> None:
        self.wfile.write(text.encode() + b"\r\n")

    def handle(self) -> None:
        box: MailServer = self.server.box  # type: ignore[attr-defined]
        self._say("220 ready")
        to: list[str] = []
        while line := self.rfile.readline().decode().strip():
            command = line[:4].upper()
            if command in {"EHLO", "HELO"}:
                self._say("250-here")
                self._say("250 AUTH PLAIN")
            elif command == "AUTH":
                _, user, password = base64.b64decode(line.split(" ")[2]).decode().split("\0")
                self._say("235 ok" if (user, password) == (box.user, box.password) else "535 bad password")
            elif command == "RCPT":
                address = re.search(r"<([^>]+)>", line)[1]
                if address.startswith("nobody"):
                    self._say("550 no such user")
                    continue
                to.append(address)
                self._say("250 ok")
            elif command == "DATA":
                self._say("354 go")
                body = b""
                while (row := self.rfile.readline()) != b".\r\n":
                    body += row
                box.sent.append({"to": to, "raw": body, "letter": message_from_bytes(body, policy=policy.default)})
                to = []
                self._say("250 queued")
            elif command == "QUIT":
                self._say("221 bye")
                return
            else:
                self._say("250 ok")


class LocalRunner:
    """The container of the plugins, played by this machine: the same line protocol, an empty environment and no network."""

    def __init__(self) -> None:
        self.started: list[dict] = []

    def start(self, folder, plugin_id: str, argv: list[str], network: bool = False) -> Job:
        self.started.append({"folder": folder, "plugin": plugin_id, "argv": argv, "network": network})
        return Job(["unshare", "-rn", sys.executable, "-I", "-u", *argv], cwd=folder)


@contextmanager
def postgres_rows(folder):
    """The rows in a real Postgres with two agents, when ONYX_TEST_DATABASE_URL points to one."""
    url = os.environ.get("ONYX_TEST_DATABASE_URL", "")
    if not url:
        pytest.skip("няма тестов Postgres")
    where = urlparse(url)
    db = Database(
        Settings(
            postgres_host=where.hostname, postgres_port=where.port, postgres_user=where.username,
            postgres_password=where.password or "x", postgres_db=where.path[1:], onyx_workspace_dir=folder,
        )
    )  # fmt: skip
    db.open()
    db.apply_migrations()
    db.apply_migrations()  # всеки старт на сървъра ги пуска наново
    agent = {
        "slug": "", "icon": "agent", "role": "custom", "system_prompt": "x", "default_mode": "ops",
        "default_depth": "auto", "allowed_tools": [], "memory_scope": "shared", "is_default": False,
    }  # fmt: skip
    names = [f"Проба {uuid4().hex[:8]}" for _ in range(2)]
    made = [str(db.create_agent({**agent, "name": name, "slug": name})["id"]) for name in names]
    try:
        yield IntegrationRows(db), *made
    finally:
        for agent_id in made:
            db.delete_agent(agent_id)
        db.close()
