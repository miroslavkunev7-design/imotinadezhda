"""Local computer: real Chromium against a local site, network guard, isolation, block detection."""

from __future__ import annotations

import asyncio
import os
import shutil
import signal
import socket
import subprocess
import sys
import textwrap
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import suppress
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from urllib.parse import unquote

import psutil
import pytest

from core.computer import session as computer
from core.computer.guards import BLOCK_KINDS, NetworkGuard, detect_block
from core.computer.session import ComputerError, ComputerRuntime, FakeDriver, PlaywrightDriver
from core.computer.ssrf import assert_computer_url, is_public_ip
from core.tools.ssrf import SSRFError
from core.tools.web_browse import BrowseError, web_browse

AGENT_A = "3f0c0a52-0000-4000-8000-00000000000a"
AGENT_B = "3f0c0a52-0000-4000-8000-00000000000b"
AGENT_C = "3f0c0a52-0000-4000-8000-00000000000c"


def _find_chromium() -> str | None:
    default = Path(os.environ.get("PLAYWRIGHT_BROWSERS_PATH") or Path.home() / ".cache" / "ms-playwright")
    candidates = [
        Path(os.environ.get("ONYX_CHROMIUM_PATH") or "/nonexistent"),
        Path("/opt/pw-browsers/chromium"),
        *sorted(default.glob("chromium-*/chrome-linux*/chrome"), reverse=True),
    ]
    return next((str(path) for path in candidates if path.is_file()), None)


CHROMIUM = _find_chromium()
needs_chromium = pytest.mark.skipif(
    CHROMIUM is None, reason="няма Chromium: задай ONYX_CHROMIUM_PATH или пусни scripts/setup-local-computer.sh"
)
HAS_XVFB = shutil.which("Xvfb") is not None

LISTING = """<title>BMW X5 xDrive30d, 2019 г.</title>
<h1>BMW X5 xDrive30d</h1><p>Цена: 38 500 EUR</p><p>Първа регистрация: 2019 г.</p><p>Пробег: 120 000 км</p><p>Дизел</p>
<a href="/photos">Виж снимките</a> <a href="/tab" target="_blank">Отвори в нов прозорец</a>
<label for="q">Търсене по марка</label><input id="q" name="q" placeholder="напр. Audi">
<input type="password" id="pw" name="pw">
<select id="fuel" name="fuel"><option>Бензин</option><option>Дизел</option></select>
<button onclick="document.title = 'Търсено: ' + document.getElementById('q').value">Търси</button>
<div style="height:3000px"></div><p>Продавач: Иван от Пловдив. Колата е обслужвана в сервиз и има пълна история.</p>
<p>Екстри: навигация, камера, кожен салон, панорамен покрив, подгряване на седалките и теглич.</p>"""
NOTICE = """<div id="cookie-notice" style="position:fixed;bottom:0">Този сайт използва бисквитки. %s</div>"""
CHOICE = "<button onclick=\"document.cookie='choice=%s';this.parentNode.remove()\">%s</button>"
SECRET = "вътрешна тайна"


class Site:
    """Small web site on 127.0.0.1 with public-looking names in front of it."""

    def __init__(self) -> None:
        self.hits: list[tuple[str, str, str]] = []
        self.stall = threading.Event()
        self.udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.udp.bind(("127.0.0.1", 0))
        self.udp_port = self.udp.getsockname()[1]
        site = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *args: Any) -> None:
                pass

            def do_GET(self) -> None:
                name = self.headers.get("Host", "").split(":")[0]
                site.hits.append((name, self.path, self.headers.get("Cookie") or ""))
                if self.path.startswith("/go?"):
                    self._send(302, "", {"Location": unquote(self.path[4:])})
                    return
                if self.path == "/slow":
                    site.stall.wait(20)
                status, body, headers = site.page(name, self.path)
                self._send(status, body, headers)

            def do_POST(self) -> None:
                size = int(self.headers.get("Content-Length") or 0)
                self._send(200, "получено: " + self.rfile.read(size).decode())

            def handle(self) -> None:
                # The browser hangs up on pages it was told to leave.
                with suppress(OSError):
                    super().handle()

            def _send(self, status: int, body: str, headers: dict[str, str] | None = None) -> None:
                data = f"<!doctype html><meta charset=utf-8>{body}".encode()
                self.send_response(status)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                for key, value in (headers or {}).items():
                    self.send_header(key, value)
                self.end_headers()
                self.wfile.write(data)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_port
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def page(self, name: str, path: str) -> tuple[int, str, dict[str, str]]:
        if name == "intranet.test":
            return 200, f"<title>{SECRET}</title>{SECRET}", {"Access-Control-Allow-Origin": "*"}
        inside = f"http://intranet.test:{self.port}"
        pages = {
            "/listing": (200, LISTING),
            "/photos": (200, "<title>Снимки</title>" + "<p>Снимка на колата отпред и отзад.</p>" * 10),
            "/tab": (200, "<title>Нов прозорец</title>" + "<p>Същата обява с повече подробности.</p>" * 10),
            "/both": (200, LISTING + NOTICE % (CHOICE % ("yes", "Приеми всички") + CHOICE % ("no", "Само необходими"))),
            "/accept": (200, LISTING + NOTICE % (CHOICE % ("yes", "Приемам"))),
            "/order": (200, LISTING + "<div>Поръчка<button onclick=\"document.title='поръчано'\">OK</button></div>"),
            "/hang": (200, "<title>Зависва</title><p>Текст</p><script>setTimeout(() => { while (true) {} }, 50)</script>"),
            "/script": (200, f"<p>Изчакай</p><script>location.href = '{inside}/admin'</script>"),
            "/parts": (
                200,
                LISTING + f"<img src='{inside}/img'><iframe src='{inside}/frame'></iframe><img src='/go?{inside}/hop'>"
                f"<script>fetch('{inside}/fetch').then(r => r.text()).then(t => document.title = t)</script>",
            ),
            "/denied": (
                403,
                "<title>Access Denied</title><h1>Access Denied</h1>You don't have permission to access this page on "
                "this server.<p>Reference #18.4f1c1402.1734862000.1a2b3c",
            ),
            "/slow": (200, LISTING),
            "/rtc": (
                200,
                LISTING + "<script>const p = new RTCPeerConnection({iceServers: [{urls: 'stun:127.0.0.1:%d'}]});"
                "p.createDataChannel('x'); p.createOffer().then(o => p.setLocalDescription(o))</script>" % self.udp_port,
            ),
            "/advert": (200, LISTING + "<iframe src='/slow'></iframe>"),
        }
        status, body = pages.get(path, (404, "<title>404</title><h1>Няма такава обява</h1>"))
        return status, body, {"Set-Cookie": "visit=1"} if path == "/listing" else {}

    def url(self, path: str) -> str:
        return f"http://cars.test:{self.port}{path}"

    def resolve(self, host: str) -> list[str]:
        if host in {"cars.test", "intranet.test"}:
            return ["127.0.0.1"]
        if host[:1].isdigit() or ":" in host:
            return [host]
        raise OSError(f"no such host: {host}")

    @property
    def allow(self) -> list[str]:
        return [f"cars.test:{self.port}"]


@pytest.fixture(scope="module")
def site() -> Iterator[Site]:
    row = Site()
    yield row
    row.stall.set()
    row.server.shutdown()
    row.server.server_close()
    row.udp.close()


@pytest.fixture()
def make_driver(settings, site: Site) -> Iterator[Callable[..., PlaywrightDriver]]:
    made: list[PlaywrightDriver] = []

    def build(**changes: Any) -> PlaywrightDriver:
        values = {"onyx_chromium_path": CHROMIUM or "", "onyx_computer_headed": "false", **changes}
        driver = PlaywrightDriver(settings.model_copy(update=values), resolver=site.resolve, allow=site.allow)
        made.append(driver)
        return driver

    yield build
    for driver in made:
        driver.close()


@pytest.fixture(scope="module")
def driver(site: Site) -> Iterator[PlaywrightDriver]:
    """One headless browser for the tests that only look at pages."""
    settings = SimpleNamespace(onyx_chromium_path=CHROMIUM, onyx_computer_headed="false")
    row = PlaywrightDriver(settings, resolver=site.resolve, allow=site.allow)
    yield row
    row.close()


@pytest.fixture()
def make_runtime(settings, site: Site, make_driver) -> Iterator[Callable[..., ComputerRuntime]]:
    made: list[ComputerRuntime] = []

    def build(**changes: Any) -> ComputerRuntime:
        guard = NetworkGuard(resolver=site.resolve, allow=site.allow)
        runtime = ComputerRuntime(settings, driver_factory=lambda: make_driver(**changes), url_check=guard.check)
        made.append(runtime)
        return runtime

    yield build
    for runtime in made:
        runtime.shutdown()


def _children() -> set[psutil.Process]:
    return set(psutil.Process().children(recursive=True))


def _names(processes: set[psutil.Process]) -> str:
    names = []
    for process in processes:
        try:
            names.append(process.name())
        except psutil.Error:
            pass
    return " ".join(names).lower()


def _assert_gone(processes: set[psutil.Process]) -> None:
    """Nothing runs and none of our own children is left unreaped; orphans are reaped by init in its own time."""

    def left() -> list[str]:
        rows = []
        for process in processes:
            with suppress(psutil.Error):
                if process.is_running() and (process.status() != psutil.STATUS_ZOMBIE or process.ppid() == os.getpid()):
                    rows.append(f"{process.pid} {process.name()} {process.status()}")
        return rows

    end = time.monotonic() + 5
    while left() and time.monotonic() < end:
        time.sleep(0.05)
    assert left() == []


# Real browser.


@needs_chromium
def test_every_action_works_from_a_running_loop_and_on_one_thread(driver, site: Site, tmp_path: Path, monkeypatch) -> None:
    threads: set[int] = set()
    run_on_thread = driver._on_thread

    def spy(fn: Callable[[], Any]) -> Any:
        threads.add(threading.get_ident())
        return run_on_thread(fn)

    monkeypatch.setattr(driver, "_on_thread", spy)

    async def scenario() -> None:
        opened = driver.open_url(site.url("/go?/listing"))
        assert opened["url"] == site.url("/listing")
        assert opened["title"] == "BMW X5 xDrive30d, 2019 г."
        assert opened["status"] == 200

        for field in ("#q", "Търсене по марка", "напр. Audi", "q", "body"):
            assert driver.type_text(field, f"марка {field}")["typed"] == f"марка {field}"
            value = driver._call(lambda _: driver._page.input_value("#q"), soft=5)
            assert value == f"марка {field}"
        assert driver.type_text("#fuel", "Дизел")["typed"] == "Дизел"
        assert "тайна" not in str(driver.type_text("#pw", "тайна"))

        assert driver.click("Търси")["title"] == "Търсено: марка body"
        assert driver.scroll(700)["position"] > 0
        assert driver.press_key("End")["key"] == "End"

        page = driver.extract_page()
        assert "Иван от Пловдив" in page["text"]
        assert page["price"] == 38500 and page["currency"] == "EUR"
        assert page["listing"]["make"]
        assert site.url("/photos") in page["links"]

        shot = driver.screenshot(tmp_path / "shot.png")
        assert shot.read_bytes().startswith(b"\x89PNG") and shot.stat().st_size > 2000

        moved = driver.click("Виж снимките")
        assert moved["url"] == site.url("/photos") and moved["navigated"]

    asyncio.run(scenario())
    assert len(threads) == 1
    assert threading.get_ident() not in threads


@needs_chromium
def test_new_tab_is_followed_and_errors_are_plain_bulgarian(make_driver, driver, site: Site, monkeypatch) -> None:
    with pytest.raises(ComputerError, match="Няма отворена страница"):
        make_driver().click("Търси")
    monkeypatch.setattr(computer, "FIND_TIMEOUT_S", 0.5)
    driver.open_url(site.url("/listing"))
    for call in (lambda: driver.click("Купи сега!"), lambda: driver.press_key("Глупост")):
        with pytest.raises(ComputerError) as caught:
            call()
        assert "Error" not in str(caught.value) and "Timeout" not in str(caught.value)
        assert "„" in str(caught.value)
    assert driver.click("Отвори в нов прозорец")["title"] == "Нов прозорец"
    assert "повече подробности" in driver.extract_page()["text"]
    with pytest.raises(ComputerError, match="не беше намерен"):
        driver.open_url(site.url("/go?http://nosuch.test/"))
    with pytest.raises(ComputerError, match="Няма отворена страница"):
        driver.click("Търси")


@needs_chromium
def test_stalled_advert_does_not_stop_the_reading(driver, site: Site, monkeypatch) -> None:
    monkeypatch.setattr(computer, "LOAD_WAIT_S", 0.5)
    assert driver.open_url(site.url("/advert"))["title"].startswith("BMW")
    assert "Иван от Пловдив" in driver.extract_page()["text"]


@needs_chromium
def test_cookie_notice_prefers_refusal_and_leaves_other_buttons_alone(driver, site: Site) -> None:
    def cookies() -> str:
        return driver._call(lambda _: driver._page.evaluate("document.cookie"), soft=5)

    assert driver.open_url(site.url("/both"))["cookie_banner"] == "rejected"
    assert "choice=no" in cookies()
    assert driver.open_url(site.url("/accept"))["cookie_banner"] == "accepted"
    assert "choice=yes" in cookies()
    ordinary = driver.open_url(site.url("/order"))
    assert "cookie_banner" not in ordinary and ordinary["title"] != "поръчано"


@needs_chromium
def test_private_addresses_are_unreachable_from_a_public_page(driver, site: Site) -> None:
    site.hits.clear()
    inside = f"http://intranet.test:{site.port}"
    for target in (f"{inside}/admin", f"http://127.0.0.1:{site.port}/admin", "http://169.254.169.254/latest", "https://10.0.0.5/"):
        with pytest.raises(SSRFError, match="вътрешен адрес"):
            driver.open_url(site.url(f"/go?{target}"))
        with pytest.raises(ComputerError, match="Няма отворена страница"):
            driver.extract_page()
    with pytest.raises(SSRFError, match="вътрешен адрес"):
        driver.open_url(site.url("/script"))
    with pytest.raises(SSRFError):
        driver.open_url("file:///etc/passwd")

    opened = driver.open_url(site.url("/parts"))
    page = driver.extract_page()
    assert SECRET not in opened["title"] + page["title"] + page["text"]
    assert ("cars.test", f"/go?{inside}/hop") in [hit[:2] for hit in site.hits]
    assert not [hit for hit in site.hits if hit[0] != "cars.test"]


@needs_chromium
def test_close_leaves_no_process_behind(make_driver, site: Site) -> None:
    before = _children()
    driver = make_driver(onyx_computer_headed="auto")
    driver.open_url(site.url("/listing"))
    started = _children() - before
    assert "chrom" in _names(started) or "node" in _names(started)
    assert driver.headed is HAS_XVFB
    assert ("xvfb" in _names(started)) is HAS_XVFB
    profile = driver._profile
    assert profile is not None and profile.is_dir()
    driver.close()
    driver.close()
    _assert_gone(started)
    assert not profile.exists()
    assert driver.dead
    with pytest.raises(ComputerError):
        driver.open_url(site.url("/listing"))


def test_failed_launch_leaves_no_process_behind(make_runtime, site: Site) -> None:
    pytest.importorskip("playwright")
    before = _children()
    runtime = make_runtime(onyx_chromium_path=shutil.which("false"), onyx_computer_headed="auto")
    with pytest.raises(ComputerError, match="не можа да тръгне"):
        runtime.navigate(site.url("/listing"))
    _assert_gone(_children() - before)
    assert runtime.status()["active"] is False
    assert "не можа да тръгне" in runtime.status()["last_error"]
    with pytest.raises(ComputerError, match="ONYX_CHROMIUM_PATH"):
        make_runtime(onyx_chromium_path="/няма/такъв").navigate(site.url("/listing"))


def test_display_that_does_not_come_up_is_given_up_and_stopped(tmp_path: Path, monkeypatch) -> None:
    fake = tmp_path / "Xvfb"
    fake.write_text("#!/bin/sh\nexec sleep 30\n")
    fake.chmod(0o755)
    monkeypatch.setenv("PATH", f"{tmp_path}:{os.environ['PATH']}")
    monkeypatch.setattr(computer, "XVFB_TIMEOUT_S", 0.3)
    before = _children()
    assert computer.VirtualDisplay.start() is None
    _assert_gone(_children() - before)


@needs_chromium
def test_hung_page_is_killed_and_the_next_call_gets_a_fresh_browser(make_runtime, site: Site, monkeypatch) -> None:
    monkeypatch.setattr(computer, "READ_TIMEOUT_S", 1.5)
    before = _children()
    runtime = make_runtime(onyx_computer_headed="auto")
    result = runtime.browse_platform(site.url("/hang"), 2)
    assert result["ok"] is True and result["blocked"] is True
    assert result["block_kind"] == "timeout" and "спря да отговаря" in result["message"]
    _assert_gone(_children() - before)
    assert runtime.status()["active"] is False
    assert runtime.status()["blocked"]["kind"] == "timeout"
    monkeypatch.undo()
    again = runtime.navigate(site.url("/listing"))
    assert again["blocked"] is False and again["title"].startswith("BMW")


@needs_chromium
def test_killed_browser_is_replaced(make_runtime, site: Site) -> None:
    runtime = make_runtime()
    first = runtime.navigate(site.url("/listing"))
    runtime.sessions[first["session_id"]].driver._chromium.kill()
    second = runtime.navigate(site.url("/listing"))
    assert second["session_id"] != first["session_id"] and second["screenshot"]
    assert runtime.status()["sessions"] == 1


@needs_chromium
def test_browse_keeps_the_event_loop_free_and_reads_the_listing(make_runtime, site: Site) -> None:
    runtime = make_runtime()

    async def scenario() -> tuple[dict[str, Any], float, list[dict[str, Any]]]:
        task = asyncio.create_task(runtime.abrowse_platform(site.url("/listing"), 2, agent_id=AGENT_A))
        worst, seen = 0.0, []
        while not task.done():
            started = time.perf_counter()
            await asyncio.sleep(0.01)
            worst = max(worst, time.perf_counter() - started)
            seen.append(runtime.status(agent_id=AGENT_A))
        return await task, worst, seen

    result, worst, seen = asyncio.run(scenario())
    assert worst < 0.5
    assert any(row["busy"] for row in seen)
    assert result["ok"] is True and result["blocked"] is False and "block_kind" not in result
    assert result["opened"]["url"] == result["url"] == site.url("/listing")
    assert len(result["steps"]) == 2
    assert result["text"].count("Иван от Пловдив") == 1
    assert result["listing"]["price"] == 38500
    assert runtime.screenshot_path(result["screenshot"], agent_id=AGENT_A).is_file()
    after = runtime.status(agent_id=AGENT_A)
    assert after["busy"] is False and after["active"] is True and after["title"].startswith("BMW")


@needs_chromium
def test_refusals_and_slow_pages_are_results_not_errors(make_runtime, site: Site, monkeypatch) -> None:
    runtime = make_runtime()
    denied = runtime.browse_platform(site.url("/denied"), 3)
    assert denied["ok"] is True and denied["blocked"] is True and denied["block_kind"] == "bot_wall"
    assert "403" in denied["message"] and "Access Denied" in denied["text"]
    assert len(denied["steps"]) == 1 and denied["screenshot"]
    missing = runtime.navigate(site.url("/nope"))
    assert missing["blocked"] is True and missing["block_kind"] == "http_error" and "404" in missing["message"]

    inside = runtime.browse_platform(site.url("/go?http://10.0.0.5/"), 2)
    assert inside["blocked"] is True and "вътрешен адрес" in inside["message"] and inside["text"] == ""

    monkeypatch.setattr(computer, "BROWSE_TIMEOUT_S", 10)
    started = time.monotonic()
    slow = runtime.browse_platform(site.url("/slow"), 3)
    assert slow["block_kind"] == "timeout" and "навреме" in slow["message"]
    assert slow["text"] == "" and slow["url"] == site.url("/slow")
    assert time.monotonic() - started < 11
    assert runtime.status()["busy"] is False and runtime.status()["active"] is True


@needs_chromium
def test_agents_do_not_share_cookies_pages_or_pictures(make_runtime, site: Site) -> None:
    runtime = make_runtime()
    first = runtime.navigate(site.url("/listing"), agent_id=AGENT_A)
    site.hits.clear()
    runtime.navigate(site.url("/photos"), agent_id=AGENT_B)
    assert site.hits[0][1:] == ("/photos", "")
    runtime.navigate(site.url("/photos"), agent_id=AGENT_A)
    assert "visit=1" in site.hits[-1][2]
    assert runtime.status(agent_id=AGENT_B)["session_id"] != first["session_id"]
    with pytest.raises(ComputerError):
        runtime.screenshot_path(first["screenshot"], agent_id=AGENT_B)
    runtime.stop(agent_id=AGENT_A)
    assert runtime.status(agent_id=AGENT_A)["active"] is False
    assert runtime.action("extract_page", agent_id=AGENT_B)["title"] == "Снимки"


@needs_chromium
def test_nothing_survives_the_server_process(site: Site) -> None:
    script = textwrap.dedent(
        f"""
        import sys, time
        from types import SimpleNamespace
        import psutil
        from core.computer.session import PlaywrightDriver
        settings = SimpleNamespace(onyx_chromium_path={CHROMIUM!r}, onyx_computer_headed="auto")
        driver = PlaywrightDriver(settings, resolver=lambda host: ["127.0.0.1"], allow={site.allow!r})
        driver.open_url({site.url("/photos")!r})
        print(*[row.pid for row in psutil.Process().children(recursive=True)], flush=True)
        time.sleep(float(sys.argv[1]))
        """
    )
    root = Path(__file__).resolve().parents[1]
    servers = [
        subprocess.Popen([sys.executable, "-c", script, pause], stdout=subprocess.PIPE, text=True, cwd=root)
        for pause in ("0", "60")
    ]
    leaving, killed = servers
    try:
        rows: set[psutil.Process] = set()
        for process in servers:
            pids = process.stdout.readline().split()
            assert pids
            rows |= {psutil.Process(int(pid)) for pid in pids if psutil.pid_exists(int(pid))}
        killed.send_signal(signal.SIGKILL)
        assert leaving.wait(10) == 0
    finally:
        for process in servers:
            process.kill()
            process.wait()
            process.stdout.close()
    _assert_gone(rows)


# Network guard without a browser.


def _talk(port: int, request: str) -> str:
    with socket.create_connection(("127.0.0.1", port), 5) as link:
        link.sendall(request.encode())
        answer = b""
        while chunk := link.recv(65536):
            answer += chunk
    return answer.decode(errors="replace")


@pytest.fixture()
def make_guard(site: Site) -> Iterator[Callable[..., NetworkGuard]]:
    made: list[NetworkGuard] = []

    def build(**options: Any) -> NetworkGuard:
        guard = NetworkGuard(**{"resolver": site.resolve, "allow": site.allow, **options})
        guard.start()
        made.append(guard)
        return guard

    yield build
    for guard in made:
        guard.stop()


def test_guard_forwards_public_and_refuses_private(make_guard, site: Site) -> None:
    guard = make_guard()
    host = f"cars.test:{site.port}"
    body = "марка=BMW"
    posted = _talk(
        guard.port,
        f"POST http://{host}/form HTTP/1.1\r\nHost: {host}\r\nProxy-Connection: keep-alive\r\n"
        f"Content-Length: {len(body.encode())}\r\n\r\n{body}",
    )
    assert posted.startswith("HTTP/1.1 200") and "получено: марка=BMW" in posted and "Connection: close" in posted

    tunnel = _talk(guard.port, f"CONNECT {host} HTTP/1.1\r\n\r\nGET /photos HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")
    assert "200 Connection Established" in tunnel and "Снимка на колата" in tunnel

    site.hits.clear()
    for target in (f"intranet.test:{site.port}", f"127.0.0.1:{site.port}", f"localhost:{site.port}", "[::1]:80", "[::ffff:10.0.0.1]:80", "100.100.1.1:80"):
        assert _talk(guard.port, f"CONNECT {target} HTTP/1.1\r\n\r\n").startswith("HTTP/1.1 403"), target
        assert _talk(guard.port, f"GET http://{target}/x HTTP/1.1\r\nHost: x\r\n\r\n").startswith("HTTP/1.1 403"), target
    assert site.hits == []
    assert guard.failure_for(f"http://intranet.test:{site.port}/x") == "private"


def test_guard_checks_the_address_it_dials(make_guard, site: Site, monkeypatch) -> None:
    """DNS rebinding: public when checked, private when the connection is made."""
    monkeypatch.setattr("core.computer.guards.DNS_TTL_S", 0)
    answers = iter([["93.184.216.34"], ["127.0.0.1"]])
    guard = make_guard(resolver=lambda host: next(answers), allow=())
    url = f"http://rebind.test:{site.port}/listing"
    assert guard.check(url) == url
    site.hits.clear()
    assert _talk(guard.port, f"GET {url} HTTP/1.1\r\nHost: rebind.test\r\n\r\n").startswith("HTTP/1.1 403")
    assert site.hits == []


def test_guard_goes_through_the_configured_proxy(make_guard, site: Site, monkeypatch) -> None:
    outer = make_guard()
    monkeypatch.setenv("http_proxy", outer.server)
    monkeypatch.setenv("no_proxy", "")
    inner = make_guard(resolver=lambda host: ["93.184.216.34"], allow=())
    host = f"cars.test:{site.port}"
    answer = _talk(inner.port, f"GET http://{host}/photos HTTP/1.1\r\nHost: {host}\r\n\r\n")
    assert answer.startswith("HTTP/1.1 200") and "Снимка на колата" in answer


def test_public_address_rule() -> None:
    for address in ("1.1.1.1", "2606:4700:4700::1111", "::ffff:1.1.1.1"):
        assert is_public_ip(address), address
    for address in (
        "10.1.2.3", "172.16.0.1", "192.168.1.1", "127.0.0.2", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1",
        "::1", "::", "fe80::1%eth0", "fd00::1", "::ffff:192.168.1.1", "64:ff9b::a00:1", "2002:a00:1::", "не е адрес",
    ):
        assert not is_public_ip(address), address
    for url in ("http://100.64.1.1/", "http://[::ffff:127.0.0.1]/", "http://0.0.0.0/", "ftp://1.1.1.1/", "http://2130706433/"):
        with pytest.raises(SSRFError):
            assert_computer_url(url)


# Pages that refuse.

ARTICLE = (
    "Как работи CAPTCHA и защо сайтовете я използват. Проверката „не съм робот“ пази формулярите от спам. "
    "Много магазини показват надпис Verify you are human, когато забележат необичаен трафик, а други връщат Access Denied. "
) + "Статията разказва подробно за историята на тези проверки, за достъпността и за хората с нарушено зрение. " * 25

BLOCK_SAMPLES = [
    (
        403, "Just a moment...",
        "www.cars.example\nVerify you are human by completing the action below.\nwww.cars.example needs to review the "
        "security of your connection before proceeding.\nRay ID: 8f5b1c2d3e4f5a6b\nPerformance & security by Cloudflare",
        "captcha",
    ),
    (
        503, "Just a moment...",
        "Checking your browser before accessing cars.example.\nThis process is automatic. Your browser will redirect to "
        "your requested content shortly.\nDDoS protection by Cloudflare\nRay ID: 6f1d",
        "bot_wall",
    ),
    (
        403, "Attention Required! | Cloudflare",
        "Sorry, you have been blocked\nYou are unable to access cars.example\nWhy have I been blocked?\nThis website is "
        "using a security service to protect itself from online attacks.\nCloudflare Ray ID: 8f5b",
        "bot_wall",
    ),
    (
        403, "Access Denied",
        "Access Denied\nYou don't have permission to access \"http://www.cars.example/lot/1\" on this server.\n"
        "Reference #18.2f1c1402.1734862000.5f3a1b",
        "bot_wall",
    ),
    (200, "Pardon Our Interruption", "Pardon Our Interruption\nAs you were browsing something about your browser made us think you were a bot.", "bot_wall"),
    (200, "Robot Check", "Enter the characters you see below\nSorry, we just need to make sure you're not a robot.", "captcha"),
    (200, "Access to this page has been denied", "Press & Hold to confirm you are\na human (and not a bot).\nReference ID 1f2e", "captcha"),
    (403, "", "Forbidden", "bot_wall"),
    (429, "Too Many Requests", "Too Many Requests", "bot_wall"),
    (200, "Проверка", "Моля, потвърдете, че не сте робот, за да продължите към сайта.", "captcha"),
    (200, "Log into Facebook", "Log into Facebook\nYou must log in to continue.\nEmail or phone number\nPassword\nLog in\nForgot account?", "login"),
    (200, "Вход | Търгове", "Вход в профил\nПотребителско име\nПарола\nЗапомни ме\nЗабравена парола?", "login"),
    (401, "", "Unauthorized", "login"),
    (404, "Страницата не е намерена", "Начало Обяви Контакти " * 60, "http_error"),
    (502, "502 Bad Gateway", "502 Bad Gateway\nnginx/1.24.0", "http_error"),
    (200, "Обяви", "", "empty"),
    (200, "App", "Зареждане", "empty"),
]


@pytest.mark.parametrize(("status", "title", "text", "kind"), BLOCK_SAMPLES)
def test_refusal_pages_are_recognised(status: int, title: str, text: str, kind: str) -> None:
    found = detect_block(status, title, text, 40000)
    assert found is not None and found["kind"] == kind and kind in BLOCK_KINDS
    assert found["message"][0].isupper() and found["message"].endswith(".")
    assert "{" not in found["message"]


@pytest.mark.parametrize(
    ("title", "text"),
    [
        ("Какво е CAPTCHA?", ARTICLE),
        ("Access Denied: рецензия на филма", ARTICLE),
        (
            "BMW X5 2019",
            "BMW X5, 38 500 EUR, 2019 г., 120 000 км, дизел, Пловдив. Телефон: 0888 123 456. Вход Регистрация Любими "
            "Изпрати запитване: Име, Имейл, Съобщение. Не съм робот. Този сайт е защитен с reCAPTCHA. "
            "Продавачът показва колата всеки ден след 17 часа. Колата е обслужвана и има сервизна книжка.",
        ),
        ("Търг 125/2026", "Начална цена 45 000 лв. Влезте в профила си, за да наддавате. " + "Подробно описание на имота. " * 60),
    ],
)
def test_ordinary_pages_are_not_refusals(title: str, text: str) -> None:
    assert detect_block(200, title, text, 40000) is None
    assert detect_block(None, "Fake page", "Demo listing 18500 EUR") is None


# Runtime rules with the in-memory browser.


@pytest.fixture()
def runtime(settings) -> ComputerRuntime:
    return ComputerRuntime(settings, driver_factory=FakeDriver)


def test_status_and_results_keep_their_keys(runtime: ComputerRuntime) -> None:
    assert set(runtime.status()) == {
        "ok", "active", "session_id", "url", "sessions", "max_sessions", "latest_screenshot", "xvfb",
        "busy", "title", "updated_at", "last_error", "blocked", "action_count",
    }
    result = runtime.browse_platform("https://1.1.1.1/car", 3)
    assert {"ok", "opened", "steps", "screenshot", "url", "title", "text", "listing", "blocked"} <= set(result)
    assert result["blocked"] is False and result["text"] == "Demo listing 18500 EUR"
    assert result["listing"] == {"price": 18500, "currency": "EUR", "make": "BMW", "model": "X5"}
    status = runtime.status()
    assert status["latest_screenshot"] == result["screenshot"]
    assert status["action_count"] == len(runtime.history) == 6
    assert time.time() - status["updated_at"] < 5
    with pytest.raises(SSRFError):
        runtime.navigate("http://127.0.0.1/")
    assert "localhost" in runtime.status()["last_error"]
    with pytest.raises(ComputerError, match="непознато действие"):
        runtime.action("format_disk")


def test_listing_is_merged_from_the_surest_reading() -> None:
    merged = computer._merge_listing(
        [
            {"listing": {"make": "BMW", "price": 9000, "currency": "USD", "vin": "WBA123", "confidence": 0.4}},
            {"listing": {"make": "BMW", "price": 8500, "price_kind": "buy_now", "missing": ["vin", "fuel"], "confidence": 0.9}},
            {"listing": {}},
        ]
    )
    assert merged == {
        "make": "BMW", "price": 8500, "price_kind": "buy_now", "vin": "WBA123", "missing": ["fuel"], "confidence": 0.9,
    }


def test_history_stays_light(settings) -> None:
    runtime = ComputerRuntime(settings, driver_factory=lambda: FakeDriver(text="много текст " * 900))
    for _ in range(15):
        runtime.browse_platform("https://1.1.1.1/car", 2)
    assert len(runtime.history) == computer.MAX_HISTORY
    assert len(str(runtime.history)) < 40000
    page = next(row for row in runtime.history if row["action"] == "extract_page")
    assert page["payload"]["text_chars"] == 10800 and "text" not in page["payload"]


def test_agents_are_isolated_and_the_oldest_idle_session_gives_way(runtime: ComputerRuntime) -> None:
    shot = runtime.navigate("https://1.1.1.1/a", agent_id=AGENT_A)["screenshot"]
    first = runtime.sessions[runtime.status(agent_id=AGENT_A)["session_id"]].driver
    runtime.navigate("https://1.1.1.1/b", agent_id=AGENT_B)
    assert runtime.history == [] and runtime.status()["active"] is False
    assert runtime.status()["latest_screenshot"] is None
    assert [row["payload"]["url"] for row in runtime.history_for(AGENT_A)] == ["https://1.1.1.1/a"]
    assert AGENT_A not in shot
    for stranger in (AGENT_B, None):
        with pytest.raises(ComputerError, match="липсва"):
            runtime.screenshot_path(shot, agent_id=stranger)

    runtime.navigate("https://1.1.1.1/c", agent_id=AGENT_C)
    assert first.closed
    assert runtime.status(agent_id=AGENT_A)["active"] is False
    assert runtime.status(agent_id=AGENT_B)["url"] == "https://1.1.1.1/b"
    assert runtime.screenshot_path(shot, agent_id=AGENT_A).is_file()

    assert runtime.forget_agent(AGENT_A)["deleted_screenshots"] == 1
    assert runtime.history_for(AGENT_A) == []
    with pytest.raises(ComputerError):
        runtime.screenshot_path(agent_id=AGENT_A)
    assert runtime.screenshot_path(agent_id=AGENT_B).is_file()


def test_busy_sessions_are_never_taken_and_stop_interrupts(settings) -> None:
    runtime = ComputerRuntime(settings, driver_factory=lambda: FakeDriver(delay=1.0))
    errors: list[str] = []

    def work(agent_id: str) -> None:
        try:
            runtime.browse_platform("https://1.1.1.1/x", 2, agent_id=agent_id)
        except ComputerError as exc:
            errors.append(str(exc))

    threads = [threading.Thread(target=work, args=(agent,)) for agent in (AGENT_A, AGENT_B)]
    for thread in threads:
        thread.start()
    time.sleep(0.3)
    started = time.monotonic()
    assert runtime.status(agent_id=AGENT_A)["busy"] is True
    with pytest.raises(ComputerError, match="всички са заети"):
        runtime.navigate("https://1.1.1.1/y", agent_id=AGENT_C)
    assert runtime.close_idle(time.time() + 10_000) == 0
    runtime.stop(agent_id=AGENT_A)
    assert time.monotonic() - started < 0.3
    for thread in threads:
        thread.join()
    assert errors == [computer.STOPPED]
    assert runtime.status(agent_id=AGENT_A)["busy"] is False
    assert runtime.status(agent_id=AGENT_B)["active"] is True


def test_idle_sessions_are_closed(runtime: ComputerRuntime, settings) -> None:
    runtime.navigate("https://1.1.1.1/a")
    driver = runtime.sessions[runtime.active_id].driver
    limit = settings.onyx_computer_idle_seconds
    assert runtime.close_idle(time.time() + limit - 5) == 0
    assert runtime.close_idle(time.time() + limit + 1) == 1
    assert driver.closed and runtime.status()["active"] is False
    assert runtime.history
    runtime.navigate("https://1.1.1.1/b", agent_id=AGENT_A)
    runtime.shutdown()
    runtime.shutdown()
    assert runtime.sessions == {}


def test_screenshots_are_pruned_and_cannot_leave_their_folder(runtime: ComputerRuntime, settings, monkeypatch) -> None:
    monkeypatch.setattr(computer, "MAX_SHOTS", 5)
    names = [runtime.navigate("https://1.1.1.1/a")["screenshot"] for _ in range(8)]
    assert len(set(names)) == 8
    kept = {path.name for path in runtime.shots_dir.glob("*.png")}
    assert kept == set(names[-5:])
    (settings.onyx_computer_shots_dir.parent / "outside.png").write_bytes(b"x")
    (runtime.shots_dir / "link.png").symlink_to("/etc/hostname")
    for name in ("../outside.png", "/etc/passwd", "..", "link.png", names[0], "a b.png"):
        with pytest.raises(ComputerError):
            runtime.screenshot_path(name)
    (runtime.shots_dir / "link.png").unlink()
    assert ComputerRuntime(settings, driver_factory=FakeDriver).status()["latest_screenshot"] == names[-1]


def test_failures_become_plain_results(settings) -> None:
    def runtime_with(**options: Any) -> ComputerRuntime:
        return ComputerRuntime(settings, driver_factory=lambda: FakeDriver(**options))

    walled = runtime_with(status=403, title="Access Denied", text="Access Denied. Reference #18.1").navigate("https://1.1.1.1/")
    assert walled["ok"] is True and walled["blocked"] is True and walled["block_kind"] == "bot_wall"
    assert "probe" not in walled

    slow = runtime_with(fail=ComputerError("Страницата не се зареди навреме.", kind="timeout")).browse_platform("https://1.1.1.1/")
    assert slow["ok"] is True and slow["block_kind"] == "timeout"

    def unknown(url: str) -> str:
        raise SSRFError("DNS грешка") from OSError("no such host")

    lost = ComputerRuntime(settings, driver_factory=FakeDriver, url_check=unknown)
    for result in (lost.navigate("https://nosuch.test/"), lost.browse_platform("https://nosuch.test/")):
        assert result["ok"] is True and result["block_kind"] == "http_error" and "не беше намерен" in result["message"]
    assert lost.sessions == {} and lost.status()["blocked"]["kind"] == "http_error"

    broken = runtime_with(fail=RuntimeError("Traceback: node exploded"))
    with pytest.raises(ComputerError) as caught:
        broken.navigate("https://1.1.1.1/")
    assert "Traceback" not in str(caught.value) and "Traceback" not in broken.status()["last_error"]


def test_setup_script_is_valid_bash() -> None:
    script = Path(__file__).resolve().parents[1] / "scripts" / "setup-local-computer.sh"
    subprocess.run(["bash", "-n", str(script)], check=True)


@needs_chromium
@pytest.mark.parametrize("headed", ["false", "true"])
def test_calls_from_a_page_do_not_leave_past_the_guard(site: Site, make_driver, headed: str) -> None:
    make_driver(onyx_computer_headed=headed).open_url(site.url("/rtc"))
    site.udp.settimeout(2)
    with pytest.raises(TimeoutError):
        site.udp.recv(2048)


@needs_chromium
def test_simple_reader_stays_on_the_open_internet(site: Site) -> None:
    def read(path: str) -> dict[str, Any]:
        return asyncio.run(web_browse(site.url(path), chromium=CHROMIUM or "", resolver=site.resolve, allow=site.allow))

    assert "38 500 EUR" in read("/listing")["text"]
    site.hits.clear()
    assert SECRET not in str(read("/parts"))
    with pytest.raises((SSRFError, BrowseError)):
        read(f"/go?http://intranet.test:{site.port}/admin")
    with suppress(SSRFError, BrowseError):
        assert SECRET not in str(read("/script"))
    assert not [hit for hit in site.hits if hit[0] == "intranet.test"]
    with pytest.raises(SSRFError):
        asyncio.run(web_browse(f"http://intranet.test:{site.port}/", chromium=CHROMIUM or "", resolver=site.resolve))
