"""What every connection shares: the guarded HTTP road, the errors a person can read, and one shape for all items."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urljoin, urlparse

import httpx

from core.tools.ssrf import SSRFError, assert_safe_url
from core.when import to_utc

MAX_ANSWER = 15_000_000
SYNC_LIMIT = 200
_FOLLOWED = {"GET", "PROPFIND", "REPORT"}
_EMAIL = re.compile(r"[^@\s,;<>\"]+@[^@\s,;<>\"]+\.[^@\s,;<>\"]{2,}")


class ConnectorError(ValueError):
    pass


@dataclass
class Changes:
    """What is new on the other side since the cursor.

    ``seen`` are the ids that are certainly still there. None means the service was not asked for all of them, so
    nothing may be treated as deleted unless it is in ``deleted``.
    """

    items: list[dict[str, Any]] = field(default_factory=list)
    deleted: list[str] = field(default_factory=list)
    cursor: str | None = None
    seen: set[str] | None = None


class HttpTransport:
    """The only way out for the connections. Each address is checked, also after a redirect."""

    def request(
        self,
        method: str,
        url: str,
        headers: dict[str, str] | None = None,
        json_body: Any = None,
        params: dict[str, Any] | None = None,
        timeout: int = 20,
        content: bytes | None = None,
        form: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        headers = dict(headers or {})
        try:
            with httpx.Client(timeout=timeout, follow_redirects=False) as client:
                for _step in range(4):
                    assert_safe_url(url)
                    with client.stream(method, url, headers=headers, json=json_body, params=params, content=content, data=form) as response:
                        target = response.headers.get("location")
                        if not (response.is_redirect and target and method in _FOLLOWED):
                            return _answer(response)
                    onward = urljoin(url, target)
                    if not same_owner(url, onward):
                        headers.pop("Authorization", None)
                    url, params = onward, None
        except SSRFError as exc:
            raise ConnectorError(f"адресът не е позволен: {exc}") from exc
        except httpx.TimeoutException as exc:
            raise ConnectorError("услугата не отговори навреме; опитай пак след малко") from exc
        except (httpx.HTTPError, httpx.InvalidURL) as exc:
            raise ConnectorError("няма връзка с услугата; провери интернета и адреса") from exc
        raise ConnectorError("адресът препраща твърде много пъти")


def _answer(response: httpx.Response) -> dict[str, Any]:
    body = bytearray()
    for chunk in response.iter_bytes():
        body += chunk
        if len(body) > MAX_ANSWER:
            raise ConnectorError("отговорът на услугата е твърде голям")
    text = bytes(body).decode(response.encoding or "utf-8", errors="replace")
    try:
        data = json.loads(text)
    except ValueError:
        data = None
    return {"status": response.status_code, "ok": response.is_success, "data": data, "text": text, "headers": dict(response.headers)}


def same_owner(first: str, second: str) -> bool:
    """p34-caldav.icloud.com and caldav.icloud.com are one service. A password never goes to another one."""
    names = [".".join((urlparse(url).hostname or "").split(".")[-2:]) for url in (first, second)]
    return bool(names[0]) and names[0] == names[1] and urlparse(second).scheme == "https"


class BaseAdapter:
    """One service. ``run`` is for the chat and Studio, ``changes``, ``create_item`` and ``update_item`` are for sync."""

    provider = ""
    name = ""
    # Действията освен четенето: само те се предлагат и само те чакат одобрение.
    writes: tuple[str, ...] = ()
    reads: tuple[str, ...] = ("list", "search", "read")
    # Може ли синхронизацията да записва там, и губи ли се оформление, ако запише върху чужд текст.
    two_way = False
    rich = False

    def __init__(
        self,
        transport: Any,
        credentials: dict[str, Any],
        auth_type: str = "pat",
        refresh: Callable[[], dict[str, Any] | None] | None = None,
        files: Callable[[str], tuple[str, bytes]] | None = None,
    ) -> None:
        self.transport = transport
        self.credentials = credentials
        self.auth_type = auth_type
        self._refresh = refresh
        self._files = files

    # ------------------------------------------------------------------ HTTP

    def token(self) -> str:
        """Only a real access token. A refresh token or a client secret never goes to the service as a key."""
        token = str(self.credentials.get("access_token") or self.credentials.get("token") or "").strip()
        if not token:
            raise ConnectorError(f"{self.name}: липсва ключ за достъп")
        return token

    def headers(self) -> dict[str, str]:
        return {"Accept": "application/json", "Authorization": f"Bearer {self.token()}"}

    def call(self, method: str, url: str, headers: dict[str, str] | None = None, missing_ok: bool = False, **rest: Any) -> dict[str, Any]:
        """The whole answer. An expired key is renewed once when the service gave us a way to do it."""
        for attempt in (1, 2):
            result = self.transport.request(method, url, headers={**self.headers(), **(headers or {})}, **rest)
            status = int(result.get("status") or 0)
            if status == 401 and attempt == 1 and self._refresh and (renewed := self._refresh()):
                self.credentials = renewed
                continue
            break
        if status >= 400 and not (missing_ok and status in {404, 410}):
            raise ConnectorError(self.problem(status))
        return result

    def request(self, method: str, url: str, **rest: Any) -> Any:
        return self.call(method, url, **rest).get("data") or {}

    def problem(self, status: int) -> str:
        if status in {401, 403}:
            return f"{self.name} отказа достъп: ключът е грешен, изтекъл или няма нужните права"
        if status in {404, 410}:
            return f"{self.name}: няма такъв запис или ключът няма достъп до него"
        if status == 429:
            return f"{self.name} иска да изчакаме малко, преди да питаме пак"
        if status in {400, 409, 412, 422}:
            return f"{self.name} не прие данните ({status})"
        return f"{self.name} върна грешка {status}"

    # ------------------------------------------------------------------ for the chat

    def health(self) -> dict[str, Any]:
        """A real sign-in at the service. ``account`` is what the person sees as the name of the connection."""
        raise NotImplementedError

    def run(self, action: str, args: dict[str, Any]) -> dict[str, Any]:
        if action not in (*self.reads, *self.writes):
            can = ", ".join(ACTION_NAMES[name] for name in (*self.reads, *self.writes))
            raise ConnectorError(f"{self.name} не може това. Може: {can}")
        return getattr(self, f"do_{action}")(args)

    # ------------------------------------------------------------------ for sync

    def changes(self, cursor: str | None, known: set[str]) -> Changes:
        raise NotImplementedError

    def gone(self, remote_id: str) -> bool:
        """Is it really deleted. Asked before a local record is removed only because it was not listed."""
        return True

    def create_item(self, item: dict[str, Any]) -> dict[str, Any]:
        raise ConnectorError(f"в {self.name} синхронизацията само чете")

    def update_item(self, remote_id: str, item: dict[str, Any]) -> dict[str, Any]:
        raise ConnectorError(f"в {self.name} синхронизацията само чете")


ACTION_NAMES = {
    "list": "списък",
    "search": "търсене",
    "read": "четене",
    "send": "изпращане",
    "draft": "чернова",
    "create": "създаване",
    "update": "промяна",
    "comment": "коментар",
    "delete": "изтриване",
}


def item(id: Any, title: Any, body: Any = "", updated: Any = None, kind: str = "note", complete: bool = True, **more: Any) -> dict[str, Any]:
    """One shape for a mail, a meeting, a page and an issue. ``complete`` says the body is the whole text, not a piece."""
    moment = to_utc(updated)
    return {
        "id": str(id or ""),
        "title": " ".join(str(title or "").split())[:300] or "Без заглавие",
        "body": str(body or "").strip(),
        "updated_at": moment.isoformat() if moment else None,
        "kind": kind,
        "complete": complete,
        **{name: value for name, value in more.items() if value not in (None, "", [])},
    }


def need(args: dict[str, Any], name: str, question: str) -> str:
    value = str(args.get(name) or "").strip()
    if not value:
        raise ConnectorError(question)
    return value


def text_of(args: dict[str, Any]) -> str:
    return str(args.get("text") or args.get("body") or args.get("content") or "").strip()


def title_of(args: dict[str, Any]) -> str:
    return " ".join(str(args.get("title") or args.get("subject") or "").split())


def limit_of(args: dict[str, Any], most: int = 50) -> int:
    try:
        return min(most, max(1, int(args.get("limit") or 20)))
    except (TypeError, ValueError):
        return 20


def addresses(value: Any, question: str = "кажи на кого: пълния имейл адрес") -> list[str]:
    """Every address checked. A name without an address is asked for, never guessed."""
    parts = value if isinstance(value, list) else re.split(r"[,;]", str(value or ""))
    found = []
    for part in parts:
        text = str(part or "").strip()
        if not text:
            continue
        inner = re.search(r"<([^<>]+)>\s*$", text)
        address = (inner[1] if inner else text).strip()
        if not _EMAIL.fullmatch(address):
            raise ConnectorError(f"„{text[:80]}“ не е имейл адрес; {question}")
        found.append(address)
    if not found:
        raise ConnectorError(question)
    return found


def utc_now() -> datetime:
    return datetime.now(timezone.utc)
