"""Network guard for the browser and honest detection of pages that refuse automation."""

from __future__ import annotations

import asyncio
import re
import socket
import threading
import time
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from typing import Any
from urllib.parse import urlsplit
from urllib.request import getproxies, proxy_bypass

from core.computer.ssrf import is_public_ip
from core.tools.ssrf import BLOCKED_HOSTS, SSRFError

Resolver = Callable[[str], list[str]]

DNS_TTL_S = 120
DNS_TIMEOUT_S = 6
CONNECT_TIMEOUT_S = 8
MAX_HEAD = 256 * 1024
_HOP_HEADERS = {"connection", "proxy-connection", "proxy-authorization", "keep-alive"}


def system_resolver(host: str) -> list[str]:
    return list(dict.fromkeys(str(info[4][0]) for info in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)))


class _NoAddress(SSRFError):
    """The name does not resolve; unlike the other refusals this is not about safety."""


class _Refused(Exception):
    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


class NetworkGuard:
    """Loopback proxy that carries all traffic of one browser and lets it reach public addresses only.

    Playwright's route() does not see redirect hops, web sockets or service workers, and a name that was
    checked once can resolve to something else a moment later. Here every connection is checked, and the
    checked address is the one that gets dialled.

    `resolver` and `allow` ("host:port" entries that skip the public-address rule) exist for tests only.
    """

    def __init__(self, resolver: Resolver | None = None, allow: Iterable[str] = ()) -> None:
        self._resolver = resolver or system_resolver
        self._allow = frozenset(item.lower() for item in allow)
        self._cache: dict[str, tuple[float, list[str]]] = {}
        # "host:port" -> "private" | "dns" | "unreachable", for connections that were not made.
        self.failures: dict[str, str] = {}
        self.port: int | None = None
        self._thread: threading.Thread | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._stop: asyncio.Event | None = None
        self._tasks: set[asyncio.Task[Any]] = set()
        self._dns_pool: ThreadPoolExecutor | None = None
        self._error: BaseException | None = None

    @property
    def server(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def check(self, url: str) -> str:
        """Raise SSRFError unless the URL is http(s) on a public address."""
        parts = urlsplit((url or "").strip())
        if parts.scheme.lower() not in {"http", "https"}:
            raise SSRFError("разрешени са само http/https URL адреси")
        self.addresses(parts.hostname or "", _port_of(parts))
        return url

    def failure_for(self, url: str) -> str | None:
        try:
            parts = urlsplit(url)
            return self.failures.get(_endpoint(parts.hostname or "", _port_of(parts)))
        except ValueError:
            return None

    def addresses(self, host: str, port: int) -> list[str]:
        name = host.strip().strip("[]").rstrip(".").lower()
        if not name:
            raise SSRFError("липсва hostname")
        allowed = _endpoint(name, port) in self._allow
        if not allowed and (name in BLOCKED_HOSTS or name.endswith(".localhost")):
            raise SSRFError("localhost е блокиран")
        found = self._resolve(name)
        if not allowed and not all(is_public_ip(address) for address in found):
            raise SSRFError(f"вътрешен или reserved адрес е блокиран: {name}")
        return found

    def _resolve(self, name: str) -> list[str]:
        cached = self._cache.get(name)
        if cached and cached[0] > time.monotonic():
            return cached[1]
        try:
            found = self._resolver(name)
        except (OSError, UnicodeError) as exc:
            raise _NoAddress(f"DNS грешка за {name}") from exc
        if not found:
            raise _NoAddress(f"няма DNS запис за {name}")
        self._cache[name] = (time.monotonic() + DNS_TTL_S, found)
        return found

    def start(self) -> None:
        if self._thread is not None:
            return
        ready = threading.Event()
        self._dns_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="onyx-dns")
        self._thread = threading.Thread(target=self._serve_thread, args=(ready,), name="onyx-net-guard", daemon=True)
        self._thread.start()
        if not ready.wait(5) or self._error is not None:
            raise OSError("мрежовата защита на браузъра не тръгна") from self._error

    def stop(self) -> None:
        loop, stop = self._loop, self._stop
        if loop is not None and stop is not None:
            with suppress(RuntimeError):
                loop.call_soon_threadsafe(stop.set)
        if self._thread is not None and self._thread is not threading.current_thread():
            self._thread.join(3)
        if self._dns_pool is not None:
            self._dns_pool.shutdown(wait=False, cancel_futures=True)

    def _serve_thread(self, ready: threading.Event) -> None:
        try:
            asyncio.run(self._serve(ready))
        except Exception as exc:
            self._error = exc
        finally:
            ready.set()

    async def _serve(self, ready: threading.Event) -> None:
        self._loop = asyncio.get_running_loop()
        self._stop = asyncio.Event()
        server = await asyncio.start_server(self._handle, "127.0.0.1", 0, limit=MAX_HEAD)
        self.port = server.sockets[0].getsockname()[1]
        ready.set()
        await self._stop.wait()
        server.close()
        for task in list(self._tasks):
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)

    async def _handle(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        task = asyncio.current_task()
        if task is not None:
            self._tasks.add(task)
            task.add_done_callback(self._tasks.discard)
        upstream: asyncio.StreamWriter | None = None
        try:
            head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), 120)
            method, target, headers = _parse_head(head)
            try:
                if method == "CONNECT":
                    host, port = _split_endpoint(target)
                    source, upstream = await self._dial("https", host, port)
                    writer.write(b"HTTP/1.1 200 Connection Established\r\n\r\n")
                    await _join(_pump(reader, upstream), _pump(source, writer))
                    return
                parts = urlsplit(target)
                if parts.scheme != "http" or not parts.hostname:
                    raise _Refused("private")
                source, upstream = await self._dial("http", parts.hostname, _port_of(parts))
            except _Refused as exc:
                writer.write(_refusal(exc.reason))
                await writer.drain()
                return
            # One request per connection: a reused one could carry the next request to another host.
            path = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
            upstream.write(_build_head(f"{method} {path} HTTP/1.1", headers))
            await _join(_forward_body(reader, upstream, headers), _relay_response(source, writer))
        except (OSError, ValueError, TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
            pass
        finally:
            for stream in (upstream, writer):
                if stream is not None:
                    with suppress(Exception):
                        stream.close()

    async def _dial(self, scheme: str, host: str, port: int) -> tuple[asyncio.StreamReader, asyncio.StreamWriter]:
        key = _endpoint(host, port)
        loop = asyncio.get_running_loop()
        try:
            found = await asyncio.wait_for(
                loop.run_in_executor(self._dns_pool, self.addresses, host, port), DNS_TIMEOUT_S
            )
        except SSRFError as exc:
            self.failures[key] = "dns" if isinstance(exc, _NoAddress) else "private"
            raise _Refused(self.failures[key]) from exc
        except TimeoutError as exc:
            self.failures[key] = "dns"
            raise _Refused("dns") from exc
        outer = None if key in self._allow else _outer_proxy(scheme, host)
        for address in found[:4]:
            try:
                if outer is not None:
                    pair = await asyncio.wait_for(_through_proxy(outer, host, port), CONNECT_TIMEOUT_S)
                else:
                    pair = await asyncio.wait_for(
                        asyncio.open_connection(address, port, limit=MAX_HEAD), CONNECT_TIMEOUT_S
                    )
            except (OSError, TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
                if outer is not None:
                    break
                continue
            self.failures.pop(key, None)
            return pair
        self.failures[key] = "unreachable"
        raise _Refused("unreachable")


def _outer_proxy(scheme: str, host: str) -> tuple[str, int] | None:
    """The proxy this machine is configured to use, if any: the browser must not go around it."""
    raw = getproxies().get(scheme)
    if not raw or proxy_bypass(host):
        return None
    parts = urlsplit(raw if "://" in raw else f"http://{raw}")
    return (parts.hostname, parts.port or 80) if parts.hostname else None


async def _through_proxy(outer: tuple[str, int], host: str, port: int) -> tuple[asyncio.StreamReader, asyncio.StreamWriter]:
    reader, writer = await asyncio.open_connection(*outer, limit=MAX_HEAD)
    endpoint = _endpoint(host, port)
    writer.write(f"CONNECT {endpoint} HTTP/1.1\r\nHost: {endpoint}\r\n\r\n".encode("latin-1"))
    head = await reader.readuntil(b"\r\n\r\n")
    if b" 200" not in head.split(b"\r\n", 1)[0]:
        writer.close()
        raise ConnectionRefusedError("отказ от прокси сървъра")
    return reader, writer


def _port_of(parts: Any) -> int:
    return parts.port or (443 if parts.scheme.lower() in {"https", "wss"} else 80)


def _endpoint(host: str, port: int) -> str:
    name = host.strip("[]").rstrip(".").lower()
    return f"[{name}]:{port}" if ":" in name else f"{name}:{port}"


def _split_endpoint(target: str) -> tuple[str, int]:
    host, _, port = target.rpartition(":")
    return host.strip("[]"), int(port)


def _parse_head(head: bytes) -> tuple[str, str, list[tuple[str, str]]]:
    lines = head.decode("latin-1").split("\r\n")
    method, target, _ = lines[0].split(" ", 2)
    return method.upper(), target, _headers(lines[1:])


def _headers(lines: list[str]) -> list[tuple[str, str]]:
    pairs = (line.partition(":") for line in lines if ":" in line)
    return [(name.strip(), value.strip()) for name, _, value in pairs]


def _build_head(first_line: str, headers: list[tuple[str, str]]) -> bytes:
    kept = [f"{name}: {value}" for name, value in headers if name.lower() not in _HOP_HEADERS]
    return "\r\n".join([first_line, *kept, "Connection: close", "", ""]).encode("latin-1")


def _refusal(reason: str) -> bytes:
    body = {
        "private": "Адресът е вътрешен и е блокиран.",
        "dns": "Адресът не беше намерен.",
        "unreachable": "Няма връзка с този адрес.",
    }[reason].encode()
    status = "403 Forbidden" if reason == "private" else "502 Bad Gateway"
    return (
        f"HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\n"
        f"Content-Length: {len(body)}\r\nConnection: close\r\n\r\n"
    ).encode() + body


async def _pump(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    while data := await reader.read(65536):
        writer.write(data)
        await writer.drain()


async def _forward_body(reader: asyncio.StreamReader, writer: asyncio.StreamWriter, headers: list[tuple[str, str]]) -> None:
    sent = {name.lower(): value for name, value in headers}
    if "chunked" in sent.get("transfer-encoding", "").lower():
        await _pump(reader, writer)
        return
    left = int(sent.get("content-length") or 0)
    while left > 0 and (data := await reader.read(min(left, 65536))):
        writer.write(data)
        await writer.drain()
        left -= len(data)
    # Wait for the browser to hang up, so that an abandoned download stops too.
    while await reader.read(65536):
        pass


async def _relay_response(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    while True:
        head = await reader.readuntil(b"\r\n\r\n")
        lines = head.decode("latin-1").split("\r\n")
        interim = lines[0].split(" ", 2)[1:2][0].startswith("1") if " " in lines[0] else False
        writer.write(head if interim else _build_head(lines[0], _headers(lines[1:])))
        if not interim:
            break
    await _pump(reader, writer)


async def _join(upload: Any, download: Any) -> None:
    """Run both directions until the answer is complete or one side hangs up."""
    up, down = asyncio.ensure_future(upload), asyncio.ensure_future(download)
    try:
        await asyncio.wait({up, down}, return_when=asyncio.FIRST_COMPLETED)
        if not down.done():
            await asyncio.wait({down}, timeout=0.5)
    finally:
        up.cancel()
        down.cancel()
        await asyncio.gather(up, down, return_exceptions=True)


BLOCK_KINDS = ("captcha", "bot_wall", "login", "http_error", "empty", "timeout")

_HELP = "Отвори страницата в своя браузър и ми прати текста или снимка на екрана, или ми дай друг линк."
_BLOCK_TEXT = {
    "captcha": f"Сайтът иска проверка, че посетителят е човек, и не пуска автоматичния браузър. {_HELP}",
    "bot_wall": f"Сайтът не допуска автоматични посещения{{code}}. {_HELP}",
    "login": "Страницата се отваря само след вход в профил, а аз не влизам вместо теб. "
    "Влез сам в своя браузър и ми прати текста или снимка на екрана, или ми дай линк, който се вижда без вход.",
    "http_error": f"Сайтът върна грешка{{code}}. {_HELP}",
    "empty": f"Страницата се отвори, но в нея не се появи текст за четене. {_HELP}",
    "timeout": f"Страницата не се зареди навреме. Опитай пак след малко. {_HELP}",
}

# Wording of the checks themselves. A bare "captcha" is not enough: articles and contact forms use the word too.
_CAPTCHA_SIGNS = (
    "verify you are human",
    "verifying you are human",
    "verify that you are human",
    "verify you are not a robot",
    "confirm you are human",
    "confirm you are a human",
    "confirm that you are human",
    "prove you are human",
    "prove that you are human",
    "press & hold",
    "press and hold to confirm",
    "complete the security check to access",
    "complete the captcha",
    "solve the captcha",
    "solve this captcha",
    "enter the characters you see below",
    "enter the characters shown in the image",
    "unusual traffic from your computer network",
    "потвърдете, че сте човек",
    "потвърдете, че не сте робот",
    "потвърди, че си човек",
    "докажете, че не сте робот",
    "докажете, че сте човек",
    "въведете кода от картинката",
    "въведете символите от картинката",
    "bestätigen sie, dass sie ein mensch sind",
    "bestätigen sie, dass sie kein roboter sind",
)
_WEAK_CAPTCHA_SIGNS = ("i'm not a robot", "i am not a robot", "не съм робот", "ich bin kein roboter", "captcha")
_WALL_SIGNS = (
    "checking your browser before accessing",
    "checking if the site connection is secure",
    "needs to review the security of your connection",
    "enable javascript and cookies to continue",
    "please enable js and disable any ad blocker",
    "sorry, you have been blocked",
    "you have been blocked",
    "you don't have permission to access",
    "you do not have permission to access",
    "access to this page has been denied",
    "request unsuccessful. incapsula",
    "incapsula incident id",
    "pardon our interruption",
    "the requested url was rejected",
    "automated access to",
    "you are using automation tools",
    "something about your browser made us think you were a bot",
    "ddos protection by",
    "ddos-guard",
    "достъпът ви е блокиран",
    "вашият достъп е блокиран",
    "достъпът ви е ограничен",
    "достъпът е отказан",
    "вашият ip адрес е блокиран",
    "ihr zugriff wurde blockiert",
    "zugriff verweigert",
)
_WALL_TITLES = (
    "just a moment",
    "един момент",
    "nur einen moment",
    "attention required!",
    "access denied",
    "access to this page has been denied",
    "pardon our interruption",
    "request rejected",
    "zugriff verweigert",
    "достъпът е отказан",
    "ddos-guard",
)
_CAPTCHA_TITLES = (
    "robot check",
    "human verification",
    "bot verification",
    "captcha",
    "are you a robot",
    "are you human",
    "verify you are human",
    "security check",
    "проверка за сигурност",
)
_LOGIN_SIGNS = (
    "you must log in to continue",
    "log in to continue",
    "login to continue",
    "sign in to continue",
    "sign in to view",
    "you need to sign in",
    "please log in",
    "please sign in",
    "трябва да влезете",
    "трябва да влезеш",
    "необходимо е да влезете",
    "влезте, за да продължите",
    "влезте в профила си",
    "влезте в акаунта си",
    "bitte melden sie sich an",
    "bitte loggen sie sich ein",
)
_LOGIN_TITLE = re.compile(r"(?:^|[|\-–—·:]\s*)(?:вход|влез|влизане|log ?in|log into|sign ?in|anmelden|anmeldung|einloggen)\b")
_PASSWORD_WORDS = ("парола", "password", "passwort", "kennwort")


def block_info(kind: str, status: int | None = None, reason: str | None = None) -> dict[str, Any]:
    """Block row for the API: what happened and what the person can do about it."""
    if reason:
        message = f"{reason} {_HELP}"
    elif status in {404, 410}:
        message = (
            f"Страницата не е намерена (код {status}). Обявата може да е свалена или линкът да е сгрешен. "
            "Провери линка или ми дай друг."
        )
    elif status == 429:
        message = f"Сайтът спря заявките за малко, защото са много (код 429). Опитай пак след няколко минути. {_HELP}"
    elif kind == "http_error" and status is not None and status >= 500:
        message = f"Сайтът има проблем в момента (код {status}). Опитай по-късно или ми дай друг линк."
    else:
        message = _BLOCK_TEXT[kind].replace("{code}", f" (код {status})" if status and status >= 400 else "")
    info: dict[str, Any] = {"kind": kind, "message": message}
    if status is not None:
        info["status"] = status
    return info


def detect_block(
    status: int | None = None,
    title: str | None = "",
    text: str | None = "",
    html_len: int | None = None,
) -> dict[str, Any] | None:
    """Tell a page with content from a page that refuses, asks for a check or has nothing to read."""
    body = " ".join((text or "").split()).casefold().replace("’", "'")
    head = " ".join((title or "").split()).casefold().replace("’", "'")
    size = len(body)
    failed = status is not None and status >= 400
    # A refusal page is short. Long text with the same words is an article about the subject.
    if size < (6000 if failed else 1500):
        if _has(body, _CAPTCHA_SIGNS) or head.startswith(_CAPTCHA_TITLES):
            return block_info("captcha", status)
        if _has(body, _WEAK_CAPTCHA_SIGNS) and (status in {403, 429, 503} or size < 200):
            return block_info("captcha", status)
        if status not in {404, 410} and (_has(body, _WALL_SIGNS) or head.startswith(_WALL_TITLES)):
            return block_info("bot_wall", status)
    if status == 401:
        return block_info("login", status)
    if status in {403, 429}:
        return block_info("bot_wall", status)
    if failed:
        return block_info("http_error", status)
    asks_password = _has(body, _PASSWORD_WORDS)
    login_title = bool(_LOGIN_TITLE.search(head))
    if (size < 2500 and login_title and asks_password) or (
        size < 1200 and _has(body, _LOGIN_SIGNS) and (asks_password or login_title or size < 300)
    ):
        return block_info("login", status)
    readable = sum(char.isalnum() for char in body)
    if readable == 0 or (readable < 20 and (html_len or 0) > 1500):
        return block_info("empty", status)
    return None


def _has(body: str, signs: tuple[str, ...]) -> bool:
    return any(sign in body for sign in signs)
