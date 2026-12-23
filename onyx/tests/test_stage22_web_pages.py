"""Item 17: reading and working on web pages, with the real browser, guard and Bulgarian errors."""

from __future__ import annotations

import asyncio
import re
import threading
import time
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlsplit

import pytest
from lab_app import HEADERS, open_app, talk, value
from web_lab import Brain, Internet, find_chromium

from core.computer.guards import NetworkGuard
from core.permissions import PermissionStore, default_policy
from core.tools.registry import ToolRegistry
from core.tools.ssrf import SSRFError
from core.tools.web_browse import (
    BLOCKED_URL,
    BrowseError,
    extract_from_html,
    public_browse_message,
    web_browse,
)

pytestmark = pytest.mark.skipif(find_chromium() is None, reason="няма Chromium")

TECHNICAL = re.compile(
    r"traceback|playwright|chromium|beautifulsoup|timeouterror|runtimeerror|ssrferror|"
    r"file \"|net::|errno|onyx:|gemma|qwen|web_browse|guard\.check|127\.0\.0\.1|169\.254|"
    r"10\.\d+\.\d+\.\d+|::1",
    re.IGNORECASE,
)

FILLER = "<p>Обявата е проверена и текстът на страницата е достатъчен за четене от браузъра.</p>"
PAGE = """<title>Обява в Габрово</title>
<h1>Двустаен апартамент</h1>
<p>Цена 42 500 евро, 58 кв. м, тухла, южно изложение.</p>
""" + FILLER + """
<table>
  <tr><th>Град</th><th>Цена</th></tr>
  <tr><td>Габрово</td><td>42 500 евро</td></tr>
</table>
<form action="/tarsi" method="get">
  <label for="g">Населено място</label>
  <select id="g" name="g"><option>гр. Габрово</option></select>
  <label>Ключова дума <input name="q" placeholder="двустаен"></label>
  <button>Търси</button>
</form>
<a href="/obiava/2">Обява 2 в Габрово</a>
"""

JS_PAGE = """<title>Цена след скрипт</title>
<div id="out">зарежда се</div>
<script>
setTimeout(function () {
  document.getElementById("out").textContent = "Цената след скрипт е 99 000 евро в Плевен. Обявата е проверена и текстът вече е достатъчен за четене.";
  var table = document.createElement("table");
  table.innerHTML = "<tr><th>Град</th><th>Цена</th></tr><tr><td>Плевен</td><td>99 000 евро</td></tr>";
  document.body.appendChild(table);
  var link = document.createElement("a");
  link.href = "/obiava/9";
  link.textContent = "Обява 9 в Плевен";
  document.body.appendChild(link);
}, 350);
</script>
"""


class Pages:
    """Local pages with public-looking names. intranet.test stays on the private side of the guard."""

    def __init__(self) -> None:
        self.hits: list[str] = []
        self.secret_hits = 0
        lab = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args: Any) -> None:
                pass

            def do_GET(self) -> None:
                host = self.headers.get("Host", "").split(":")[0]
                path = urlsplit(self.path).path
                place = f"{host}{path}"
                lab.hits.append(place)
                if host == "intranet.test":
                    lab.secret_hits += 1
                    self._send(200, "<title>тайна</title><p>вътрешна тайна XYZ-17</p>")
                    return
                if path == "/js":
                    self._send(200, JS_PAGE)
                    return
                if path == "/hang":
                    time.sleep(8)
                    self._send(200, "<title>бавно</title><p>не трябва да се чака толкова</p>")
                    return
                if path == "/to-local":
                    self._redirect("http://127.0.0.1/")
                    return
                if path == "/to-meta":
                    self._redirect("http://169.254.169.254/latest/meta-data/")
                    return
                if path == "/to-intranet":
                    self._redirect(f"http://intranet.test:{lab.port}/secret")
                    return
                if path == "/tarsi":
                    query = {key: values[0] for key, values in parse_qs(urlsplit(self.path).query).items()}
                    self._send(200, f"<title>Резултат</title><p>Търсене {query.get('q', '')} в {query.get('g', '')}</p>")
                    return
                if path in {"/", "/obiava/2"}:
                    self._send(200, PAGE)
                    return
                self._send(404, "<title>няма</title><p>няма такава страница</p>")

            def _redirect(self, location: str) -> None:
                self.send_response(302)
                self.send_header("Location", location)
                self.send_header("Content-Length", "0")
                self.end_headers()

            def _send(self, status: int, body: str) -> None:
                data = f"<!doctype html><meta charset=utf-8>{body}".encode()
                self.send_response(status)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_port
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def url(self, place: str) -> str:
        host, _slash, path = place.partition("/")
        return f"http://{host}:{self.port}/{path}"

    def resolve(self, host: str) -> list[str]:
        if host.endswith(".test"):
            return ["127.0.0.1"]
        if host[:1].isdigit() or ":" in host:
            return [host]
        raise OSError(f"no such host: {host}")

    @property
    def allow(self) -> list[str]:
        return [f"imoti.test:{self.port}", f"public.test:{self.port}"]

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def pages() -> Iterator[Pages]:
    lab = Pages()
    yield lab
    lab.close()


def read(pages: Pages, place: str, **extra: Any) -> dict[str, Any]:
    return asyncio.run(
        web_browse(
            pages.url(place),
            chromium=find_chromium() or "",
            resolver=pages.resolve,
            allow=pages.allow,
            **extra,
        )
    )


def clean(message: str) -> None:
    assert message and re.search(r"[а-я]", message), message
    assert TECHNICAL.search(message) is None, message
    assert "Traceback" not in message


# ------------------------------------------------------------- reading real pages


def test_extract_keeps_bulgarian_tables_forms_and_links() -> None:
    extracted = extract_from_html(PAGE, "https://imoti.test/obiava/2")
    assert extracted["title"] == "Обява в Габрово"
    assert "42 500 евро" in extracted["text"] and "южно изложение" in extracted["text"]
    assert extracted["tables"] == [[["Град", "Цена"], ["Габрово", "42 500 евро"]]]
    assert any(link["href"].endswith("/obiava/2") and "Обява 2" in link["text"] for link in extracted["links"])
    form = extracted["forms"][0]
    assert form["method"] == "get" and form["action"].endswith("/tarsi")
    labels = {field["label"] for field in form["fields"]}
    assert "Населено място" in labels and "Ключова дума" in labels


def test_the_reader_opens_a_bulgarian_page_with_table_form_and_link(pages: Pages) -> None:
    page = read(pages, "imoti.test/obiava/2")
    assert page["status"] == 200 and page["title"] == "Обява в Габрово"
    assert "42 500 евро" in page["text"] and "Габрово" in page["text"]
    assert page["tables"][0][1] == ["Габрово", "42 500 евро"]
    assert any("Обява 2" in link["text"] for link in page["links"])
    assert any(field["label"] == "Населено място" for field in page["forms"][0]["fields"])
    assert "imoti.test/obiava/2" in pages.hits


def test_javascript_draws_the_price_the_table_and_the_link(pages: Pages) -> None:
    page = read(pages, "imoti.test/js")
    assert "99 000 евро" in page["text"] and "Плевен" in page["text"]
    assert "зарежда се" not in page["text"]
    assert page["tables"] and page["tables"][0][1] == ["Плевен", "99 000 евро"]
    assert any(link["href"].endswith("/obiava/9") for link in page["links"])


# ------------------------------------------------------------- SSRF and the network guard


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1/",
        "http://localhost/admin",
        "http://10.1.2.3/",
        "http://192.168.0.10/",
        "http://172.16.5.5/",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]/",
        "file:///etc/passwd",
        "javascript:alert(1)",
    ],
)
def test_private_and_bad_addresses_are_blocked_without_leaking_internals(url: str) -> None:
    with pytest.raises((SSRFError, BrowseError)) as caught:
        asyncio.run(web_browse(url, chromium=find_chromium() or ""))
    clean(str(caught.value))
    if url.startswith("file:") or url.startswith("javascript:"):
        assert "http" in str(caught.value)
    else:
        assert str(caught.value) in {BLOCKED_URL, "localhost е блокиран"} or "блокиран" in str(caught.value)


def test_an_intranet_name_and_a_redirect_into_it_never_reach_the_secret(pages: Pages) -> None:
    with pytest.raises(SSRFError) as caught:
        read(pages, "intranet.test/secret")
    clean(str(caught.value))
    assert pages.secret_hits == 0

    for path in ("/to-local", "/to-meta", "/to-intranet"):
        with pytest.raises((SSRFError, BrowseError)) as caught:
            read(pages, f"public.test{path}")
        clean(str(caught.value))
        assert "XYZ-17" not in str(caught.value)
    assert pages.secret_hits == 0


def test_dns_rebinding_is_stopped_before_the_second_address_is_dialled(pages: Pages, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("core.computer.guards.DNS_TTL_S", 0)
    seen = {"n": 0}

    def resolve(host: str) -> list[str]:
        if host != "rebind.test":
            return pages.resolve(host)
        seen["n"] += 1
        return ["93.184.216.34"] if seen["n"] == 1 else ["127.0.0.1"]

    with pytest.raises((SSRFError, BrowseError)) as caught:
        asyncio.run(
            web_browse(
                f"http://rebind.test:{pages.port}/",
                chromium=find_chromium() or "",
                resolver=resolve,
                allow=(),
            )
        )
    clean(str(caught.value))
    assert "imoti.test" not in "".join(pages.hits)


def test_the_guard_itself_refuses_a_rebound_name(pages: Pages, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("core.computer.guards.DNS_TTL_S", 0)
    answers = iter([["93.184.216.34"], ["127.0.0.1"]])
    guard = NetworkGuard(resolver=lambda host: next(answers), allow=())
    url = f"http://rebind.test:{pages.port}/"
    assert guard.check(url) == url
    guard.start()
    try:
        import socket

        with socket.create_connection(("127.0.0.1", guard.port), 5) as link:
            link.sendall(f"GET {url} HTTP/1.1\r\nHost: rebind.test\r\n\r\n".encode())
            answer = b""
            while chunk := link.recv(65536):
                answer += chunk
        assert answer.startswith(b"HTTP/1.1 403")
        assert "вътрешен".encode() in answer
    finally:
        guard.stop()


# ------------------------------------------------------------- errors the person sees


def test_a_timeout_and_a_missing_page_speak_bulgarian_without_internals(pages: Pages) -> None:
    with pytest.raises(BrowseError) as caught:
        read(pages, "imoti.test/hang", timeout_ms=800)
    clean(str(caught.value))
    assert "навреме" in str(caught.value)

    with pytest.raises(BrowseError) as empty:
        asyncio.run(web_browse("   ", chromium=find_chromium() or ""))
    clean(str(empty.value))

    message = public_browse_message(RuntimeError("Page.goto: net::ERR_CONNECTION_REFUSED at web_browse"))
    clean(message)
    assert "връзка" in message


def test_the_tool_api_returns_the_same_clean_refusal(settings, pages: Pages) -> None:
    settings = settings.model_copy(update={"onyx_chromium_path": find_chromium() or ""})
    registry = ToolRegistry(settings)
    registry.permissions = PermissionStore()
    registry.permissions.set_policy("web_browse", "always_allow")

    blocked = asyncio.run(registry.run("web_browse", {"url": "http://10.1.2.3/"}))
    assert blocked["ok"] is False
    clean(blocked["error"])
    assert blocked["error"] == BLOCKED_URL

    missing = asyncio.run(registry.run("web_browse", {"url": ""}))
    assert missing["ok"] is False
    clean(missing["error"])


# ------------------------------------------------------------- rights, Basic, chat and the browser agent


def test_default_rights_keep_page_reading_on_review_and_do_not_open_code() -> None:
    store = PermissionStore()
    assert default_policy("web_browse") == "auto_review"
    assert default_policy("browse_platform") == "auto_review"
    assert default_policy("browser_task") == "auto_review"
    assert default_policy("code_sandbox") == "needs_approval"
    assert store.get_policy("web_browse") == "auto_review"
    assert store.get_policy("code_sandbox") == "needs_approval"


def test_reading_a_page_works_on_basic_and_the_answer_uses_the_page(settings, fake_db, monkeypatch) -> None:
    net = Internet()
    net.pages = {
        "imoti.test/obiava/2": PAGE,
        "imoti.test/js": JS_PAGE,
    }
    brain = Brain("Цената е 42 500 евро в Габрово [1].")
    try:
        with open_app(settings, fake_db, net, brain, monkeypatch) as app:
            reply, rows = talk(app, f"Виж {net.url('imoti.test/obiava/2')} и ми кажи цената", effort="basic")
            assert "42 500" in brain.prompts[-1] and "Габрово" in brain.prompts[-1]
            assert "42 500" in reply
            assert value(rows, "effort")["id"] == "basic"
            sources = value(rows, "sources") or []
            assert sources and sources[0]["url"] == net.url("imoti.test/obiava/2")

            brain.answers = ["След скрипта цената е 99 000 евро в Плевен [1]."]
            reply, _rows = talk(app, f"Прочети {net.url('imoti.test/js')}", effort="pro")
            assert "99 000" in brain.prompts[-1]
            assert "Плевен" in reply or "99 000" in reply
    finally:
        net.close()


def test_a_private_address_in_the_chat_is_refused_without_internals(settings, fake_db, monkeypatch) -> None:
    net = Internet()
    net.pages = {"imoti.test/": PAGE}
    brain = Brain("Няма да измислям страницата.")
    try:
        with open_app(settings, fake_db, net, brain, monkeypatch) as app:
            reply, _rows = talk(app, "Виж http://10.0.0.5/secret и ми кажи какво пише", effort="basic")
            clean(reply)
            assert "XYZ" not in reply and "10.0.0.5" not in reply
            assert net.hits == []
            body = app.post("/api/tools/run", headers=HEADERS, json={"name": "web_browse", "arguments": {"url": "http://169.254.169.254/"}}).json()
            assert body["ok"] is False
            clean(body["error"])
    finally:
        net.close()


def test_the_browser_agent_still_searches_and_does_not_send_without_approval(settings, fake_db, monkeypatch) -> None:
    net = Internet()
    net.pages = {
        "imoti.test/": (
            "<title>Имоти</title><h1>Намери имот</h1>"
            "<form action='/obiavi' method='get'><label for='g'>Населено място</label>"
            "<select id='g' name='g'><option>гр. Габрово</option></select>"
            "<label for='q'>Ключова дума</label><input id='q' name='q'><button>Търси</button></form>"
        ),
        "imoti.test/obiavi": lambda query: (
            f"<title>Обяви</title><h1>Обяви</h1><a href='/obiava/2'>Обява 2: двустаен в {query.get('g', '')}</a>"
            "<p>Списъкът се обновява всеки ден и има още текст за четене на страницата.</p>"
        ),
        "imoti.test/kontakt": (
            "<title>Контакт</title><form action='/send' method='post'>"
            "<label>Име <input name='who'></label><button>Изпрати запитване</button></form>"
        ),
        "imoti.test/send": lambda form: f"<title>Готово</title><p>Благодарим, {form.get('who')}!</p>",
    }
    brain = Brain()
    try:
        with open_app(settings, fake_db, net, brain, monkeypatch) as app:
            from web_lab import pick

            brain.moves = [
                pick("списък", "Населено място", "type", "Габрово"),
                pick("поле", "Ключова дума", "type", "двустаен"),
                pick("бутон", "Търси"),
                {"action": "done", "target": 0, "text": ""},
            ]
            brain.answers = ["Намерих двустаен в Габрово."]
            reply, rows = talk(
                app,
                f"Отвори {net.url('imoti.test/')}, избери Габрово, потърси двустаен",
                effort="basic",
            )
            assert value(rows, "tools_used") == ["browser_task"]
            assert "Габрово" in reply or "имот" in reply.lower() or brain.prompts

            brain.moves = [pick("поле", "Име", "type", "Миро"), pick("бутон", "Изпрати запитване")]
            reply, _rows = talk(app, f"Отвори {net.url('imoti.test/kontakt')} и изпрати запитване: Миро", effort="ultracode")
            assert net.posts == [] and "Чака твоето одобрение" in reply
    finally:
        net.close()
