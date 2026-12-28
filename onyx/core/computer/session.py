"""Playwright computer sessions: one isolated browser per agent, screenshots, history and network checks."""

from __future__ import annotations

import asyncio
import atexit
import concurrent.futures
import hashlib
import logging
import os
import re
import select
import shutil
import signal
import subprocess
import tempfile
import threading
import time
import weakref
from collections.abc import Callable, Iterable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, suppress
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from uuid import uuid4

import psutil

from core.computer.guards import BLOCK_KINDS, NetworkGuard, Resolver, block_info, detect_block
from core.computer.look import CONTROL_JS, FOCUSED_JS, LOOK_JS, MAX_CONTROLS, PAGE_TEXT, POINTED_JS, SCREEN_TEXT
from core.computer.site import ComputerError, site_of
from core.computer.ssrf import assert_computer_url
from core.config import Settings, get_settings
from core.tools.page_date import page_date
from core.tools.ssrf import SSRFError

log = logging.getLogger(__name__)

MAX_SESSIONS = 2
BROWSE_STEP_CAP = 6
BROWSE_TIMEOUT_S = 45
NAVIGATE_TIMEOUT_S = 40
ACTION_TIMEOUT_S = 25
MAX_SHOTS = 120
MAX_HISTORY = 50
MAX_TEXT = 12000
MAX_CONTROLS = 220
MAX_HTML = 3_000_000

LAUNCH_TIMEOUT_S = 30
CLOSE_TIMEOUT_S = 8
READ_TIMEOUT_S = 12
FIND_TIMEOUT_S = 5
LOAD_WAIT_S = 4
XVFB_TIMEOUT_S = 5
# How long a call may overrun its own limit before the browser counts as hung.
HANG_GRACE_S = 3
VIEWPORT = {"width": 1280, "height": 720}
# WebRTC opens UDP sockets past the proxy, so it is kept to connections the guard can see.
LAUNCH_ARGS = [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    # The full browser and the headless one know this switch by different names.
    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    "--webrtc-ip-handling-policy=disable_non_proxied_udp",
]
# The service environment holds the API token and the database password; the browser gets none of it.
_BROWSER_ENV = re.compile(r"^(PATH|HOME|USER|LOGNAME|LANG|LANGUAGE|LC_\w+|TZ|TMPDIR|LD_LIBRARY_PATH|XDG_\w+|FONTCONFIG_\w+|CHROMIUM_\w+)$")
_PROFILE_ARG = "--user-data-dir="
_PROFILE_PREFIX = "playwright_chromiumdev_profile-"

FLAT_FIELDS = ("price", "currency", "make", "model", "year", "mileage")
ACTIONS = ("click", "click_at", "type_text", "press_key", "scroll", "back", "screenshot", "extract_page", "read_controls")
# Стъпката на агента и името ѝ в историята на компютъра.
STEPS = {"click": "click", "type": "type_text", "key": "press_key"}
# Толкова чака страницата, докато човекът реши за натискане, за което е попитан.
HOLD_SECONDS = 1800

STOPPED = "Виртуалният компютър беше спрян."
OUT_OF_TIME = "Времето за тази задача изтече."
UNKNOWN_SITE = "Адресът на сайта не беше намерен. Провери дали линкът е изписан вярно."
NO_PAGE = "Няма отворена страница. Първо отвори адрес."
CHANGED = "Страницата се е променила и това вече не е на нея. Погледни я пак."

# Какво ще се направи, както го казва страницата в този миг. Отказът и въпросът към човека идват като ComputerError.
Allow = Callable[[str, dict[str, Any] | None, str], None]


def browser_env() -> dict[str, str]:
    return {name: value for name, value in os.environ.items() if _BROWSER_ENV.match(name)}


class _UnknownSite(ComputerError):
    """The name of the site does not resolve."""


class FakeDriver:
    """In-memory browser used by tests."""

    def __init__(
        self,
        *,
        status: int | None = None,
        title: str = "Fake page",
        text: str = "Demo listing 18500 EUR",
        html_len: int | None = None,
        fail: Exception | None = None,
        delay: float = 0.0,
    ) -> None:
        self.url = ""
        self.title = title
        self.text = text
        self.typed = ""
        self.status = status
        self.html_len = html_len
        self.fail = fail
        self.delay = delay
        self.dead = False
        self.closed = False

    def open_url(self, url: str) -> dict[str, Any]:
        if self.delay:
            time.sleep(self.delay)
        if self.fail is not None:
            raise self.fail
        self.url = url
        result: dict[str, Any] = {"url": url, "title": self.title}
        if self.status is not None:
            result["status"] = self.status
            result["probe"] = {"text": self.text, "html_len": self.html_len}
        return result

    def click(self, selector: str) -> dict[str, Any]:
        return {"clicked": selector}

    def click_at(self, x: int, y: int) -> dict[str, Any]:
        return {"clicked_at": [x, y]}

    def read_controls(self) -> dict[str, Any]:
        return {"url": self.url, "title": self.title, "controls": [], "forms": []}

    def type_text(self, selector: str, text: str) -> dict[str, Any]:
        self.typed = text
        return {"typed": text, "selector": selector}

    def press_key(self, key: str) -> dict[str, Any]:
        return {"key": key}

    def scroll(self, dy: int) -> dict[str, Any]:
        return {"scrolled": dy}

    def back(self) -> dict[str, Any]:
        return {"url": self.url, "title": self.title}

    def click_at(self, x: int, y: int) -> dict[str, Any]:
        return {"clicked": f"{x}, {y}"}

    def look(self, whole: bool = False) -> dict[str, Any]:
        return {"url": self.url, "title": self.title, "text": self.text, "controls": [], "more": 0, "at_end": True}

    def operate(self, step: str, target: str, text: str, allow: Allow) -> dict[str, Any]:
        allow(step, {"kind": "button" if step == "click" else "field", "name": target, "form": None, "sends": False}, self.url)
        return {"clicked": target} if step == "click" else {"typed": text, "selector": target} if step == "type" else {"key": text}

    def screenshot(self, path: Path) -> Path:
        path.write_bytes(
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
            b"\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
        )
        return path

    def extract_page(self) -> dict[str, Any]:
        return {
            "title": self.title,
            "text": self.text,
            "links": [self.url] if self.url else [],
            "price": 18500,
            "currency": "EUR",
            "make": "BMW",
            "model": "X5",
        }

    def close(self) -> None:
        self.closed = True


class VirtualDisplay:
    """Xvfb on a display number it picks itself."""

    def __init__(self, process: subprocess.Popen[bytes], name: str) -> None:
        self.process = process
        self.name = name

    @classmethod
    def start(cls) -> VirtualDisplay | None:
        binary = shutil.which("Xvfb")
        if not binary:
            return None
        reader, writer = os.pipe()
        try:
            # -terminate: if this server is killed, the display goes away together with the browser.
            process = subprocess.Popen(
                [binary, "-displayfd", str(writer), "-screen", "0", "1280x720x24", "-nolisten", "tcp", "-terminate"],
                pass_fds=(writer,),
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except OSError:
            os.close(reader)
            os.close(writer)
            return None
        os.close(writer)
        answer = b""
        deadline = time.monotonic() + XVFB_TIMEOUT_S
        try:
            while not answer.endswith(b"\n"):
                ready, _, _ = select.select([reader], [], [], max(0.0, deadline - time.monotonic()))
                chunk = os.read(reader, 16) if ready else b""
                if not chunk:
                    break
                answer += chunk
        finally:
            os.close(reader)
        display = cls(process, f":{answer.decode(errors='replace').strip()}")
        if not answer.strip().isdigit():
            log.warning("Xvfb did not start, using a headless browser")
            display.stop()
            return None
        return display

    def stop(self) -> None:
        for step in (self.process.terminate, self.process.kill):
            if self.process.poll() is not None:
                return
            step()
            with suppress(subprocess.TimeoutExpired):
                self.process.wait(3)


# Finds the button of a plain cookie notice. Labels must match exactly and sit in a box that talks about cookies,
# so ordinary buttons of the page are never touched. Links that lead elsewhere are skipped.
_COOKIE_JS = """([reject, accept, framed]) => {
  const norm = (value) => (value || '').replace(/\\s+/g, ' ').trim().toLowerCase();
  const about = /cookie|бисквитк|consent|gdpr|datenschutz|съгласи/i;
  const visible = (el) => {
    const box = el.getBoundingClientRect(), style = getComputedStyle(el);
    return box.width > 1 && box.height > 1 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const roots = [document];
  for (let i = 0; i < roots.length && i < 20; i++)
    for (const el of roots[i].querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot);
  const inNotice = (el) => {
    let node = el;
    for (let i = 0; node && i < 14; i++) {
      node = node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentElement;
      if (!node || node === document.documentElement) return false;
      const text = node.textContent || '';
      if (node === document.body && !framed) return false;
      if (text.length > 6000) return false;
      if (about.test(node.id + ' ' + node.className) || about.test(text)) return true;
    }
    return false;
  };
  const buttons = roots.flatMap((root) =>
    [...root.querySelectorAll('button, a, [role=button], input[type=button], input[type=submit]')]);
  const pick = (labels) => buttons.find((el) => {
    const label = norm(el.innerText || el.value || el.getAttribute('aria-label'));
    if (!label || label.length > 60 || !labels.includes(label) || !visible(el)) return false;
    const href = el.tagName === 'A' ? el.getAttribute('href') || '' : '';
    return (!href || href.startsWith('#') || href.startsWith('javascript:')) && inNotice(el);
  });
  return pick(reject) || pick(accept) || null;
}"""
_COOKIE_REJECT = [
    "отхвърли", "отхвърли всички", "отхвърляне", "отхвърляне на всички", "отхвърлям", "отказ", "отказвам",
    "отказвам всички", "не приемам", "само необходими", "само необходимите", "само задължителни",
    "само задължителните", "приеми само необходимите", "приемам само необходимите", "само необходими бисквитки",
    "reject all", "reject", "reject all cookies", "reject cookies", "decline", "decline all", "deny", "deny all",
    "only necessary", "necessary only", "necessary cookies only", "use necessary cookies only", "only essential",
    "essential only", "essential cookies only", "accept only necessary", "accept necessary", "continue without accepting",
    "nur notwendige", "nur notwendige cookies", "nur notwendige cookies akzeptieren", "nur erforderliche",
    "nur erforderliche cookies", "nur essenzielle cookies akzeptieren", "ablehnen", "alle ablehnen", "alles ablehnen",
    "ohne einwilligung fortfahren", "weiter ohne einwilligung", "tout refuser", "refuser", "continuer sans accepter",
]
_COOKIE_ACCEPT = [
    "приеми", "приеми всички", "приемам", "приемам всички", "приемане", "приемане на всички", "съгласен съм",
    "съгласен/на съм", "съгласявам се", "разбрах", "добре", "accept", "accept all", "accept all cookies",
    "accept cookies", "allow all", "allow all cookies", "i agree", "agree", "i accept", "got it", "ok", "okay",
    "alle akzeptieren", "akzeptieren", "alles akzeptieren", "zustimmen", "alle zulassen", "einverstanden",
    "accepter", "tout accepter",
]
_PAGE_JS = """(limit) => ({
  title: document.title || '',
  text: (document.body ? document.body.innerText : '').slice(0, limit),
  html_len: document.documentElement ? document.documentElement.outerHTML.length : 0,
})"""
# Without scripts nothing more will appear, however short the page is.
_DRAWN_JS = "() => document.body && (document.body.innerText.trim().length > 200 || !document.scripts.length)"
# Everything a person could press or fill in, numbered. The number is written on the element, so the next action finds it.
_CONTROLS_JS = """(limit) => {
  const clean = (value) => (value || '').replace(/\\s+/g, ' ').trim();
  const seen = (el) => {
    const box = el.getBoundingClientRect(), style = getComputedStyle(el);
    return box.width > 2 && box.height > 2 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const label = (el) => {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean);
    const named = ids.map((id) => (document.getElementById(id) || {}).textContent || '').join(' ');
    const field = /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
    const button = /^(submit|button|reset|image)$/.test(el.type || '');
    const own = el.labels && el.labels[0] ? el.labels[0].innerText : '';
    const picture = el.querySelector ? el.querySelector('img[alt]') : null;
    const before = field && !button && el.previousElementSibling && !el.previousElementSibling.matches('input,select,textarea,button')
      ? el.previousElementSibling.innerText : '';
    return clean(el.getAttribute('aria-label') || named || own || (button && field ? el.value || el.alt : '') || (field ? '' : el.innerText)
      || el.placeholder || el.title || (picture && picture.alt) || before || el.name || '').slice(0, 90);
  };
  document.querySelectorAll('[data-onyx]').forEach((el) => el.removeAttribute('data-onyx'));
  const wanted = 'a[href], button, input:not([type=hidden]), select, textarea, [contenteditable=""], [contenteditable=true], summary,'
    + ' [role=button], [role=link], [role=tab], [role=option], [role=menuitem], [role=combobox], [role=checkbox]';
  const forms = [], controls = [];
  for (const el of document.querySelectorAll(wanted)) {
    if (controls.length >= limit) break;
    if (el.disabled || !seen(el)) continue;
    const tag = el.tagName, type = (el.type || '').toLowerCase();
    const press = /^(submit|button|reset|image)$/.test(type) || tag === 'BUTTON' || tag === 'SUMMARY' || el.getAttribute('role') === 'button';
    const kind = tag === 'A' ? 'link' : tag === 'SELECT' ? 'select' : /^(checkbox|radio)$/.test(type) ? 'check'
      : press ? 'button' : /^(INPUT|TEXTAREA)$/.test(tag) || el.isContentEditable ? 'field' : 'button';
    const form = el.form || el.closest('form');
    let at = -1;
    if (form) {
      at = forms.findIndex((row) => row.form === form);
      if (at < 0) at = forms.push({form}) - 1;
    }
    const n = controls.length + 1;
    el.setAttribute('data-onyx', String(n));
    controls.push({
      n, kind, label: label(el), type, name: el.name || '', form: at,
      href: tag === 'A' ? el.href : '',
      value: kind === 'select' ? clean((el.selectedOptions[0] || {}).text) : kind === 'check' ? String(el.checked)
        : kind === 'field' && type !== 'password' ? clean(el.value || '').slice(0, 80) : '',
      options: kind === 'select' ? [...el.options].map((option) => clean(option.text)).filter(Boolean).slice(0, 60) : [],
      submits: Boolean(form) && (type === 'submit' || type === 'image'),
    });
  }
  return {controls, forms: forms.map(({form}) => ({
    method: (form.getAttribute('method') || '').toLowerCase(),
    search: form.getAttribute('role') === 'search' || Boolean(form.querySelector('input[type=search]')),
    fields: [...form.elements].filter((el) => !/^(hidden|submit|button|reset|image|fieldset)$/.test(el.type || ''))
      .map((el) => ({type: (el.type || '').toLowerCase(), name: el.name || '', label: label(el)})).slice(0, 40),
  }))};
}"""
_LINKS_JS = "els => [...new Set(els.map(a => a.href))].filter(h => /^https?:/.test(h)).slice(0, 30)"
_EDITABLE = (
    "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button])"
    ":not([type=image]):not([type=file]), textarea, select, [contenteditable=''], [contenteditable=true]"
)


class PlaywrightDriver:
    """One Chromium with its own profile. Every Playwright call runs on one dedicated thread.

    `resolver` and `allow` are passed to NetworkGuard and exist for tests only.
    """

    def __init__(
        self,
        settings: Settings | None = None,
        *,
        resolver: Resolver | None = None,
        allow: Iterable[str] = (),
    ) -> None:
        self.settings = settings
        self.guard = NetworkGuard(resolver=resolver, allow=allow)
        # time.monotonic() moment the runtime sets before each call; no call runs past it.
        self.deadline: float | None = None
        self.headed = False
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="onyx-browser")
        self._state_lock = threading.Lock()
        self._dispose_lock = threading.RLock()
        self._hang_at = 0.0
        self._inflight = 0
        self._started = False
        self._closed = False
        self._disposed = False
        self._crashed = False
        self._killed = False
        self._manager: Any = None
        self._pw: Any = None
        self._browser: Any = None
        self._context: Any = None
        self._page: Any = None
        self._display: VirtualDisplay | None = None
        self._node: psutil.Process | None = None
        self._chromium: psutil.Process | None = None
        self._profile: Path | None = None
        self._visited = False
        self._nav: list[tuple[Any, str]] = []
        self._status: int | None = None
        # Frames that asked for a new address and have no answer yet.
        self._awaiting: set[Any] = set()
        self._cookie_choice: str | None = None
        # Елементите от последния поглед по номер и тези, за които човекът е попитан.
        self._seen: list[Any] = []
        self._held: dict[str, Any] = {}
        _LIVE_DRIVERS.add(self)

    @property
    def dead(self) -> bool:
        if self._closed or self._crashed:
            return True
        return any(process is not None and not _alive(process) for process in (self._chromium, self._node))

    # Public calls, made from any thread.

    def open_url(self, url: str) -> dict[str, Any]:
        self.guard.check(url)
        return self._call(self._do_open, url, soft=27)

    def click(self, selector: str) -> dict[str, Any]:
        return self._call(self._do_click, selector, soft=20)

    def click_at(self, x: int, y: int) -> dict[str, Any]:
        return self._call(self._do_click_at, x, y, soft=16)

    def read_controls(self) -> dict[str, Any]:
        return self._call(self._do_controls, soft=8)

    def type_text(self, selector: str, text: str) -> dict[str, Any]:
        return self._call(self._do_type, selector, text, soft=12)

    def press_key(self, key: str) -> dict[str, Any]:
        return self._call(self._do_press, key, soft=16)

    def scroll(self, dy: int) -> dict[str, Any]:
        return self._call(self._do_scroll, dy, soft=6)

    def back(self) -> dict[str, Any]:
        return self._call(self._do_back, soft=16)

    def click_at(self, x: int, y: int) -> dict[str, Any]:
        """Where a person pressed on the picture."""
        return self._call(self._do_click_at, x, y, soft=16)

    def look(self, whole: bool = False) -> dict[str, Any]:
        """What is on the screen now: its text and the numbered controls. ``whole`` reads the text of the entire page."""
        return self._call(self._do_look, whole, soft=10)

    def operate(self, step: str, target: str, text: str, allow: Allow) -> dict[str, Any]:
        """One step an agent takes: ``allow`` sees what the target is at that very moment and may stop it."""
        return self._call(self._do_operate, step, target, text, allow, soft=20)

    def screenshot(self, path: Path) -> Path:
        return self._call(self._do_screenshot, Path(path), soft=8)

    def leave(self) -> None:
        self._call(lambda _budget: self._leave_page(), soft=4)

    def extract_page(self) -> dict[str, Any]:
        page = self._call(self._do_extract, soft=12)
        html = page.pop("html")
        listing = _listing_fields(page["url"], html)
        return {
            **page,
            **{name: listing.get(name) for name in FLAT_FIELDS},
            "listing": listing,
            "property": _property_fields(page["url"], html),
            "listings": _advert_links(page["url"], html),
            "published": page_date(html, page["text"]),
        }

    def close(self) -> None:
        self._dispose(graceful=True)

    # Thread hand-over and clean-up.

    def _call(self, fn: Callable[..., Any], *args: Any, soft: float) -> Any:
        with self._state_lock:
            if self.dead:
                raise ComputerError("Браузърът е затворен. Отвори страницата отново.", kind="dead")
            self._inflight += 1
        try:
            if not self._started:
                if fn != self._do_open:
                    raise ComputerError(NO_PAGE)
                self._hand_over(self._launch, LAUNCH_TIMEOUT_S, "Браузърът не тръгна навреме. Опитай пак.")
                self._started = True
            budget = self._budget(soft)
            return self._hand_over(
                lambda: fn(budget, *args), budget, "Страницата спря да отговаря, затова я затворих. Опитай пак или с друг линк."
            )
        finally:
            with self._state_lock:
                self._inflight -= 1

    def _budget(self, soft: float) -> float:
        left = soft if self.deadline is None else min(soft, self.deadline - time.monotonic() - HANG_GRACE_S)
        if left < 0.5:
            raise ComputerError(OUT_OF_TIME, kind="timeout")
        return left

    def _hand_over(self, fn: Callable[[], Any], limit: float, hung_message: str) -> Any:
        try:
            future = self._executor.submit(self._on_thread, fn)
        except RuntimeError as exc:
            raise ComputerError(STOPPED, kind="stopped") from exc
        self._hang_at = time.monotonic() + limit + HANG_GRACE_S
        while not future.done() and time.monotonic() < self._hang_at:
            concurrent.futures.wait([future], timeout=max(0.01, min(1.0, self._hang_at - time.monotonic())))
        if not future.done():
            log.warning("browser call hung, killing Chromium")
            self._dispose(graceful=False)
            raise ComputerError(hung_message, kind="timeout")
        try:
            return future.result()
        except concurrent.futures.CancelledError as exc:
            raise ComputerError(STOPPED, kind="stopped") from exc

    def _on_thread(self, fn: Callable[[], Any]) -> Any:
        try:
            return fn()
        except (ComputerError, SSRFError):
            raise
        except Exception as exc:
            if self._closed:
                raise ComputerError(STOPPED, kind="stopped") from exc
            raise self._explain(exc) from exc

    def _explain(self, exc: Exception) -> ComputerError:
        """Playwright traceback to one plain sentence."""
        text = str(exc)
        if any(sign in text for sign in ("has been closed", "Target crashed", "Connection closed", "Browser closed")):
            self._crashed = True
            return ComputerError("Браузърът се затвори неочаквано. Опитай пак.", kind="dead")
        if "Timeout" in type(exc).__name__:
            return ComputerError(block_info("timeout")["message"], kind="timeout")
        for sign, reason in (
            ("ERR_CERT", "Сертификатът на сайта е невалиден, затова не го отворих."),
            ("ERR_SSL", "Сайтът няма изправна защитена връзка, затова не го отворих."),
            ("ERR_TOO_MANY_REDIRECTS", "Сайтът препраща в кръг и страницата не се отваря."),
            ("Download is starting", "Линкът води към файл за сваляне, а не към страница."),
            ("ERR_ABORTED", "Сайтът прекъсна отварянето на страницата."),
            ("net::", "Сайтът прекъсна връзката."),
        ):
            if sign in text:
                return ComputerError(block_info("http_error", reason=reason)["message"], kind="http_error")
        log.warning("unexpected browser error: %s", text.splitlines()[0] if text else type(exc).__name__)
        return ComputerError("Действието не стана на тази страница. Опитай с друг бутон или поле.")

    def _dispose(self, graceful: bool) -> None:
        """End the browser and everything it started. Safe to call many times and from any thread."""
        with self._state_lock:
            self._closed = True
            idle = self._inflight == 0
        with self._dispose_lock:
            if self._disposed:
                return
            self._disposed = True
            if graceful and idle and self._started and not self._crashed and self._node and _alive(self._node):
                self._teardown_from_outside(CLOSE_TIMEOUT_S)
            self._release()
            # A thread that was stuck in Playwright gets an error once its driver process is gone.
            self._teardown_from_outside(3)
            self._executor.shutdown(wait=False)
            if self._node is not None:
                with suppress(psutil.Error):
                    self._node.wait(1)

    def _teardown_from_outside(self, timeout: float) -> None:
        with suppress(RuntimeError):
            concurrent.futures.wait([self._executor.submit(self._teardown)], timeout=timeout)

    def _release(self) -> None:
        self._kill_processes()
        if self._display is not None:
            self._display.stop()
        self.guard.stop()

    def _teardown(self) -> None:
        """Runs on the browser thread."""
        for owner, method in ((self._context, "close"), (self._browser, "close"), (self._pw, "stop")):
            # Without its process Playwright answers stop() only; the other calls would wait forever.
            if owner is not None and (not self._killed or owner is self._pw):
                with suppress(Exception):
                    getattr(owner, method)()
        self._page = self._context = self._browser = self._pw = None

    def _kill_processes(self) -> None:
        self._killed = True
        found: dict[int, psutil.Process] = {}
        self._node = self._node or _driver_process(self._manager)
        for root in (self._chromium, self._node):
            if root is None:
                continue
            with suppress(psutil.Error):
                if _alive(root):
                    for process in [*root.children(recursive=True), root]:
                        found.setdefault(process.pid, process)
        if self._chromium is not None and self._chromium.pid in found:
            # Playwright gives Chromium a process group of its own; this also reaches re-parented helpers.
            with suppress(OSError):
                if os.getpgid(self._chromium.pid) == self._chromium.pid:
                    os.killpg(self._chromium.pid, signal.SIGKILL)
        for process in found.values():
            with suppress(psutil.Error):
                process.kill()
        # Playwright waits for its node process and init for the orphans; here it is enough that nothing runs.
        end = time.monotonic() + 3
        while any(map(_alive, found.values())) and time.monotonic() < end:
            time.sleep(0.02)
        if self._profile is not None:
            shutil.rmtree(self._profile, ignore_errors=True)

    # Everything below runs on the browser thread.

    def _launch(self) -> None:
        try:
            self._launch_steps()
            if self._closed:
                raise ComputerError(STOPPED, kind="stopped")
        except BaseException:
            self._closed = True
            self._teardown()
            self._release()
            raise

    def _launch_steps(self) -> None:
        try:
            from playwright.sync_api import Error, sync_playwright
        except ImportError as exc:
            raise ComputerError("Липсва Playwright. Пусни scripts/setup-local-computer.sh на сървъра.") from exc
        settings = self.settings or get_settings()
        binary = str(getattr(settings, "onyx_chromium_path", "") or "").strip()
        if binary and not Path(binary).is_file():
            raise ComputerError(f"Няма браузър на адрес {binary}. Провери ONYX_CHROMIUM_PATH.")
        self.guard.start()
        self._manager = sync_playwright()
        self._pw = self._manager.start()
        self._node = _driver_process(self._manager)
        if self._closed:
            return
        if _wants_display(settings):
            self._display = VirtualDisplay.start()
        for headed in (True, False) if self._display else (False,):
            env = browser_env()
            if headed and self._display:
                env["DISPLAY"] = self._display.name
            try:
                self._browser = self._pw.chromium.launch(
                    headless=not headed,
                    executable_path=binary or None,
                    args=LAUNCH_ARGS,
                    env=env,
                    proxy={"server": self.guard.server},
                    timeout=LAUNCH_TIMEOUT_S * 1000 / 2,
                )
                self.headed = headed
                break
            except Error as exc:
                if self._closed:
                    return
                if headed:
                    log.warning("headed browser failed, trying headless: %s", str(exc).splitlines()[0])
                    self._display.stop()
                    self._display = None
                    continue
                missing = "Executable doesn't exist" in str(exc)
                log.warning("browser launch failed: %s", str(exc).splitlines()[0])
                raise ComputerError(
                    "Chromium не е инсталиран. Пусни scripts/setup-local-computer.sh на сървъра."
                    if missing
                    else "Браузърът не можа да тръгне на сървъра."
                ) from exc
        self._track_chromium()
        self._context = self._browser.new_context(
            viewport=VIEWPORT,
            locale="bg-BG",
            timezone_id=str(getattr(settings, "onyx_timezone", "") or "Europe/Sofia"),
            accept_downloads=False,
        )
        self._context.set_default_timeout(8000)
        self._watch(self._context)
        self._page = self._context.new_page()

    def _track_chromium(self) -> None:
        if self._node is None:
            return
        with suppress(psutil.Error):
            for process in self._node.children():
                for arg in process.cmdline():
                    profile = Path(arg[len(_PROFILE_ARG) :]) if arg.startswith(_PROFILE_ARG) else None
                    if profile and profile.name.startswith(_PROFILE_PREFIX) and profile.parent == Path(tempfile.gettempdir()):
                        self._chromium, self._profile = process, profile

    def _watch(self, context: Any) -> None:
        def on_request(request: Any) -> None:
            frame = _navigating_frame(request)
            if frame is not None:
                self._awaiting.add(frame)
                if frame.parent_frame is None:
                    self._nav.append((frame.page, request.url))

        def on_response(response: Any) -> None:
            frame = _navigating_frame(response.request)
            self._awaiting.discard(frame)
            if frame is not None and frame == self._page.main_frame:
                self._status = response.status

        def on_failure(request: Any) -> None:
            self._awaiting.discard(_navigating_frame(request))

        def on_page(page: Any) -> None:
            page.on("crash", on_crash)

        def on_crash(page: Any) -> None:
            if page == self._page:
                self._crashed = True

        context.on("request", on_request)
        context.on("response", on_response)
        context.on("requestfailed", on_failure)
        context.on("page", on_page)

    def _begin(self) -> None:
        self._nav.clear()
        self.guard.failures.clear()

    def _need_page(self) -> None:
        if not self._visited or self._page.url.startswith("chrome-error:"):
            raise ComputerError(NO_PAGE)

    def _do_open(self, budget: float, url: str) -> dict[str, Any]:
        from playwright.sync_api import Error, TimeoutError as PlaywrightTimeout

        end = time.monotonic() + budget
        self._begin()
        self._awaiting.clear()
        self._status = None
        self._cookie_choice = None
        self._visited = True
        try:
            response = self._goto(url, min(20, budget * 0.75) * 1000)
            if response is not None:
                self._status = response.status
        except PlaywrightTimeout:
            self._stop_loading()
            if self._status is None:
                # The site never answered, so what is on the screen is still the previous page.
                self._leave_page()
                raise
            self._check_landing()
            info = self._page_info()
            if len(info["probe"]["text"].strip()) < 200:
                raise
            return info
        except Error:
            self._raise_refused(url)
            raise
        # The page is here; reading it takes moments, so a script that blocks it is noticed early.
        self._hang_at = min(self._hang_at, time.monotonic() + READ_TIMEOUT_S)
        self._check_landing()
        self._settle(end)
        self._close_other_pages()
        self._check_landing()
        info = self._page_info()
        return {**info, "cookie_banner": self._cookie_choice} if self._cookie_choice else info

    def _goto(self, url: str, timeout: float) -> Any:
        from playwright.sync_api import Error

        try:
            return self._page.goto(url, wait_until="domcontentloaded", timeout=timeout)
        except Error as exc:
            # The error page of an earlier address can land a moment late and cut into this one.
            if "interrupted by another navigation" not in str(exc):
                raise
            self._page.wait_for_timeout(200)
            self._begin()
            return self._page.goto(url, wait_until="domcontentloaded", timeout=timeout)

    def _stop_loading(self) -> None:
        self._awaiting.clear()
        with suppress(Exception):
            channel = self._context.new_cdp_session(self._page)
            channel.send("Page.stopLoading")
            channel.detach()

    def _await_answer(self, limit: float) -> bool:
        """Until the site answers a started navigation, Chromium does not run scripts and evaluate() would hang."""
        end = time.monotonic() + limit
        while self._page.main_frame in self._awaiting and time.monotonic() < end:
            self._page.wait_for_timeout(50)
        if self._page.main_frame not in self._awaiting:
            return True
        self._stop_loading()
        return False

    def _settle(self, end: float) -> None:
        """Give scripts a moment to draw the page, then put away the cookie notice."""
        from playwright.sync_api import Error

        def left(limit: float) -> float:
            return max(0.1, min(limit, end - time.monotonic())) * 1000

        self._await_answer(5)
        with suppress(Error):
            self._page.wait_for_load_state("load", timeout=left(LOAD_WAIT_S))
        if self._status is None or self._status < 400:
            with suppress(Error):
                self._page.wait_for_function(_DRAWN_JS, timeout=left(2))
        self._dismiss_cookie_notice()

    def _dismiss_cookie_notice(self) -> None:
        from playwright.sync_api import Error

        if self._cookie_choice:
            return
        for frame in self._page.frames[:12]:
            framed = frame != self._page.main_frame
            if frame in self._awaiting or not frame.url:
                continue
            with suppress(Error):
                button = frame.evaluate_handle(_COOKIE_JS, [_COOKIE_REJECT, _COOKIE_ACCEPT, framed]).as_element()
                if button is None:
                    continue
                label = button.inner_text() or button.get_attribute("value") or button.get_attribute("aria-label") or ""
                label = " ".join(label.split()).lower()
                button.click(timeout=1500)
                self._cookie_choice = "accepted" if label in _COOKIE_ACCEPT else "rejected"
                self._page.wait_for_timeout(200)
                return

    def _raise_refused(self, *urls: str) -> None:
        latest = [url for page, url in self._nav if page == self._page][-1:]
        # 502 is the guard's own answer; any other status means the page itself did arrive.
        arrived = self._status not in {None, 502}
        for url in (*latest, *urls):
            reason = self.guard.failure_for(url)
            if reason is None or (arrived and reason != "private"):
                continue
            self._leave_page()
            if reason == "private":
                raise SSRFError("Страницата се опита да отвори вътрешен адрес и беше спряна.")
            message = UNKNOWN_SITE if reason == "dns" else block_info("http_error", reason="Сайтът не отговаря.")["message"]
            raise ComputerError(message, kind="http_error")

    def _check_landing(self) -> None:
        """The address in the bar after redirects and scripts has to pass the same rule as the first one."""
        url = self._page.url
        self._raise_refused(url)
        if url == "about:blank":
            return
        if url.startswith("chrome-error:"):
            raise ComputerError(block_info("http_error", reason="Страницата не се отвори.")["message"], kind="http_error")
        try:
            self.guard.check(url)
        except SSRFError as exc:
            self._leave_page()
            raise SSRFError("Страницата се опита да отвори вътрешен адрес и беше спряна.") from exc

    def _close_other_pages(self) -> None:
        for page in self._context.pages:
            if page != self._page:
                with suppress(Exception):
                    page.close()

    def _leave_page(self) -> None:
        with suppress(Exception):
            self._page.goto("about:blank", timeout=3000)
        self._visited = False

    def _page_info(self, limit: int = 6000) -> dict[str, Any]:
        found = self._evaluate(_PAGE_JS, limit)
        return {
            "url": self._page.url,
            "title": found["title"],
            "status": self._status,
            "probe": {"text": found["text"], "html_len": found["html_len"]},
        }

    def _evaluate(self, script: str, arg: Any = None) -> Any:
        """Evaluate, once more if the page moved on in the meantime."""
        from playwright.sync_api import Error

        for attempt in range(3):
            self._await_answer(5)
            try:
                return self._page.evaluate(script, arg)
            except Error as exc:
                if attempt == 2 or not re.search(r"context was destroyed|navigat|Cannot find context", str(exc)):
                    raise
                self._page.wait_for_load_state("domcontentloaded", timeout=3000)
        return None

    def _after_input(self, pages: list[Any]) -> dict[str, Any]:
        """Wait for what a click or key started and report where the browser is now."""
        from playwright.sync_api import Error

        self._page.wait_for_timeout(300)
        opened = [page for page in self._context.pages if page not in pages]
        if opened:
            # Listings often open in a new tab; follow it, the way a person would.
            self._page, self._status = opened[-1], None
            self._close_other_pages()
        if not self._await_answer(8):
            raise ComputerError(block_info("timeout")["message"], kind="timeout")
        moved = bool(opened) or any(page == self._page for page, _ in self._nav)
        if moved:
            self._cookie_choice = None
            with suppress(Error):
                self._page.wait_for_load_state("domcontentloaded", timeout=5000)
            self._settle(time.monotonic() + 3)
        self._check_landing()
        return {**self._page_info(), "navigated": moved}

    def _do_click(self, budget: float, selector: str) -> dict[str, Any]:
        self._need_page()
        page = self._page
        target = self._find(
            f"„{selector}“",
            budget,
            lambda: page.locator(selector),
            *(
                lambda role=role, exact=exact: page.get_by_role(role, name=selector, exact=exact)
                for exact in (True, False)
                for role in ("button", "link", "tab", "menuitem", "option", "checkbox", "radio")
            ),
            lambda: page.get_by_label(selector),
            lambda: page.get_by_placeholder(selector),
            lambda: page.get_by_text(selector, exact=True),
            lambda: page.get_by_text(selector),
        )
        return self._press_on(target, selector)

    def _press_on(self, target: Any, name: str) -> dict[str, Any]:
        from playwright.sync_api import Error

        self._begin()
        pages = list(self._context.pages)
        try:
            # Otherwise a slow next page is reported as a button that cannot be pressed.
            target.click(timeout=4000, no_wait_after=True)
        except Error as exc:
            self._raise_if_gone(exc)
            raise ComputerError(
                f"Намерих „{name}“, но не може да се натисне. Вероятно друг прозорец на страницата го закрива."
            ) from exc
        return {"clicked": name, **self._after_input(pages)}

    def _do_click_at(self, budget: float, x: int, y: int) -> dict[str, Any]:
        """A click on a point of the picture, the way a person points at it."""
        self._need_page()
        if not (0 <= x < VIEWPORT["width"] and 0 <= y < VIEWPORT["height"]):
            raise ComputerError("Мястото е извън екрана на страницата.")
        self._begin()
        pages = list(self._context.pages)
        element = self._page.evaluate_handle("([x, y]) => document.elementFromPoint(x, y)", [x, y]).as_element()
        name = element.evaluate(POINTED_JS) if element else ""
        self._page.mouse.click(x, y)
        return {"clicked": name or f"{x}, {y}", "clicked_at": [x, y], **self._after_input(pages)}

    def _do_controls(self, budget: float) -> dict[str, Any]:
        self._need_page()
        self._await_answer(5)
        self._dismiss_cookie_notice()
        found = self._evaluate(_CONTROLS_JS, MAX_CONTROLS)
        return {"url": self._page.url, "title": self._page.title(), **found}

    def _do_back(self, budget: float) -> dict[str, Any]:
        from playwright.sync_api import Error

        self._need_page()
        self._begin()
        before = self._page.url
        with suppress(Error):
            self._page.go_back(wait_until="commit", timeout=8000)
        if self._page.url in {"about:blank", before}:
            if self._page.url != before:
                self._page.go_forward(wait_until="commit", timeout=8000)
            raise ComputerError("Няма предишна страница.")
        self._settle(time.monotonic() + 4)
        self._check_landing()
        return {**self._page_info(), "navigated": True}

    def _do_look(self, budget: float, whole: bool) -> dict[str, Any]:
        self._need_page()
        self._await_answer(5)
        self._check_landing()
        self._evaluate("() => document.readyState")
        found = self._page.evaluate_handle(LOOK_JS, [MAX_CONTROLS, PAGE_TEXT if whole else SCREEN_TEXT, whole])
        page = found.get_property("page").json_value()
        elements = found.get_property("els")
        self._seen = [elements.get_property(str(place)).as_element() for place in range(len(page["controls"]))]
        return {"url": self._page.url, "title": self._page.title(), **page}

    def _do_operate(self, budget: float, step: str, target: str, text: str, allow: Allow) -> dict[str, Any]:
        from playwright.sync_api import Error

        self._need_page()
        element = self._target(target, budget) if target or step != "key" else self._focused()
        facts = None
        if element:
            with suppress(Error):
                facts = element.evaluate(CONTROL_JS)
            if facts is None:
                raise ComputerError(CHANGED)
        try:
            allow(step, facts, self._page.url)
        except ComputerError as exc:
            if element and getattr(exc, "token", None):
                self._held = dict([*self._held.items(), (exc.token, element)][-5:])
            raise
        name = (facts or {}).get("name") or target
        if step == "click":
            return self._press_on(element, name)
        if step == "type":
            return self._fill(element, name, text)
        if element:
            element.focus()
        return self._do_press(budget, text)

    def _target(self, wanted: str, budget: float) -> Any:
        """A number from the last look, something a person was asked about, or visible words."""
        if wanted in self._held:
            return self._held[wanted]
        if wanted.isdigit():
            place = int(wanted) - 1
            if 0 <= place < len(self._seen):
                return self._seen[place]
            raise ComputerError(f"На страницата няма номер {wanted}. Погледни я пак.")
        page = self._page
        found = self._find(
            f"„{wanted}“",
            budget,
            lambda: page.get_by_label(wanted),
            lambda: page.get_by_placeholder(wanted),
            *(
                lambda role=role: page.get_by_role(role, name=wanted)
                for role in ("button", "link", "searchbox", "textbox", "combobox", "tab", "menuitem", "checkbox", "radio")
            ),
            lambda: page.get_by_text(wanted, exact=True),
        )
        return found.element_handle(timeout=2000)

    def _focused(self) -> Any:
        return self._page.evaluate_handle(FOCUSED_JS).as_element()

    def _do_type(self, budget: float, selector: str, text: str) -> dict[str, Any]:
        self._need_page()
        page = self._page
        wanted = selector.strip()
        if wanted == ":focus":
            element = self._focused()
            if element is None or not element.evaluate("(el, fields) => el.matches(fields)", _EDITABLE):
                raise ComputerError("Няма избрано поле. Първо натисни полето, в което да пиша.")
            return self._fill(element, element.evaluate(POINTED_JS) or "избраното поле", text)
        quoted = wanted.replace("\\", "\\\\").replace('"', '\\"')
        if wanted in {"", "body"}:
            # След натискане върху снимката се пише в полето, което е избрано.
            ways = [lambda: page.locator(":focus").and_(page.locator(_EDITABLE)), lambda: page.locator(_EDITABLE)]
        else:
            ways = [
                lambda: page.locator(wanted).and_(page.locator(_EDITABLE)),
                lambda: page.locator(wanted).locator(_EDITABLE),
                lambda: page.get_by_label(wanted).and_(page.locator(_EDITABLE)),
                lambda: page.get_by_placeholder(wanted),
                lambda: page.get_by_role("textbox", name=wanted),
                lambda: page.get_by_role("searchbox", name=wanted),
                lambda: page.get_by_role("combobox", name=wanted),
                lambda: page.locator(f'[name="{quoted}"]').and_(page.locator(_EDITABLE)),
            ]
        return self._fill(self._find(f"поле „{wanted}“" if wanted else "поле за писане", budget, *ways), selector, text)

    def _fill(self, target: Any, name: str, text: str) -> dict[str, Any]:
        from playwright.sync_api import Error

        try:
            kind = target.evaluate("el => el.tagName === 'SELECT' ? 'select' : (el.type || '')")
            if kind == "select":
                target.select_option(label=text, timeout=3000)
            else:
                target.fill(text, timeout=4000)
        except Error as exc:
            self._raise_if_gone(exc)
            raise ComputerError("В това поле не може да се въведе този текст.") from exc
        return {"typed": "••••" if kind == "password" else text, "selector": name}

    def _find(self, wanted: str, budget: float, *ways: Callable[[], Any]) -> Any:
        from playwright.sync_api import Error

        end = time.monotonic() + min(FIND_TIMEOUT_S, budget / 2)
        while True:
            for way in ways:
                try:
                    found = way()
                    for index in range(min(found.count(), 15)):
                        if found.nth(index).is_visible():
                            return found.nth(index)
                except Error as exc:
                    # Visible text is rarely a valid CSS selector; the other ways handle it.
                    self._raise_if_gone(exc)
            if time.monotonic() > end:
                raise ComputerError(f"Не намирам {wanted} на страницата.")
            self._page.wait_for_timeout(250)

    def _raise_if_gone(self, exc: Exception) -> None:
        explained = str(exc)
        if self._closed or "has been closed" in explained or "Target crashed" in explained:
            raise exc

    def _do_press(self, budget: float, key: str) -> dict[str, Any]:
        from playwright.sync_api import Error

        self._need_page()
        self._begin()
        pages = list(self._context.pages)
        try:
            self._page.keyboard.press(key)
        except Error as exc:
            self._raise_if_gone(exc)
            raise ComputerError(f"Непознат клавиш: „{key}“.") from exc
        return {"key": key, **self._after_input(pages)}

    def _do_scroll(self, budget: float, dy: int) -> dict[str, Any]:
        self._need_page()
        before = self._evaluate("() => window.scrollY")
        self._page.mouse.move(VIEWPORT["width"] / 2, VIEWPORT["height"] / 2)
        self._page.mouse.wheel(0, dy)
        self._page.wait_for_timeout(300)
        if self._evaluate("() => window.scrollY") == before:
            # The wheel can land on an inner box, for example a map.
            self._evaluate("(dy) => window.scrollBy(0, dy)", dy)
            self._page.wait_for_timeout(100)
        spot = self._evaluate(
            "() => ({y: Math.round(window.scrollY),"
            " end: window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2})"
        )
        return {"scrolled": dy, "position": spot["y"], "at_end": spot["end"]}

    def _do_screenshot(self, budget: float, path: Path) -> Path:
        if not self._visited:
            raise ComputerError(NO_PAGE)
        self._page.screenshot(path=str(path), full_page=False, timeout=budget * 1000)
        return path

    def _do_extract(self, budget: float) -> dict[str, Any]:
        self._need_page()
        self._await_answer(5)
        self._dismiss_cookie_notice()
        self._check_landing()
        info = self._page_info(MAX_TEXT)
        return {
            "title": info["title"],
            "text": info["probe"]["text"],
            "links": self._page.eval_on_selector_all("a[href]", _LINKS_JS),
            "url": info["url"],
            "status": self._status,
            "html_len": info["probe"]["html_len"],
            "html": self._page.content()[:MAX_HTML],
        }


def _navigating_frame(request: Any) -> Any:
    """The frame whose own address this request loads, or None for everything else."""
    try:
        return request.frame if request.is_navigation_request() else None
    except Exception:
        # Playwright has no frame yet for the first request of a new tab.
        return None


def _alive(process: psutil.Process) -> bool:
    try:
        return process.is_running() and process.status() != psutil.STATUS_ZOMBIE
    except psutil.Error:
        return False


def _driver_process(manager: Any) -> psutil.Process | None:
    """The node process Playwright talks to. There is no public way to ask for it."""
    try:
        return psutil.Process(manager._connection._transport._proc.pid)
    except (AttributeError, psutil.Error):
        return None


def _wants_display(settings: Any) -> bool:
    wanted = str(getattr(settings, "onyx_computer_headed", "auto")).strip().lower()
    return wanted not in {"false", "0", "no", "off"} and shutil.which("Xvfb") is not None


def _listing_fields(url: str, html: str) -> dict[str, Any]:
    """Fields of a listing, or an empty dict when the page is not one."""
    from core.domain.auto_import import parse_listing_html

    try:
        parsed = parse_listing_html(url, html)
        fields = {key: value for key, value in parsed.items() if key != "ok" and value not in (None, "", [], {})}
    except Exception:
        log.exception("listing parser failed")
        return {}
    return fields if any(fields.get(name) for name in ("price", "make", "model", "mileage", "vin")) else {}


def _property_fields(url: str, html: str) -> dict[str, Any]:
    """A property advert or an auction notice, or an empty dict when the page is neither."""
    from core.domain.property_auctions import read_property_page

    try:
        return read_property_page(url, html)
    except Exception:
        log.exception("property parser failed")
        return {}


def _advert_links(url: str, html: str) -> list[str]:
    """Links to single adverts, when the page is a list of them."""
    from core.domain.listings import extract_listing_links, is_listing_url

    if is_listing_url(url):
        return []
    try:
        return extract_listing_links(url, html, limit=20)
    except Exception:
        log.exception("advert links failed")
        return []


_LIVE_DRIVERS: weakref.WeakSet[PlaywrightDriver] = weakref.WeakSet()


def _close_live_drivers() -> None:
    for driver in list(_LIVE_DRIVERS):
        with suppress(Exception):
            driver._dispose(graceful=False)


# A plain atexit hook runs only after Python has waited for the executor threads, so a hung page would block exit.
getattr(threading, "_register_atexit", atexit.register)(_close_live_drivers)


@dataclass(eq=False)
class _Session:
    id: str
    key: str
    driver: Any
    url: str | None = None
    title: str | None = None
    leases: int = 0
    last_used: float = field(default_factory=time.time)
    closed: bool = False
    stopped: bool = False
    # Сайтовете на отворения адрес: по тях агентът може да върви сам.
    sites: set[str] = field(default_factory=set)
    held_until: float = 0.0
    lock: threading.Lock = field(default_factory=threading.Lock)


@dataclass(eq=False)
class _AgentState:
    key: str
    session_id: str | None = None
    history: list[dict[str, Any]] = field(default_factory=list)
    latest_shot: str | None = None
    last_error: str | None = None
    blocked: dict[str, Any] | None = None
    updated_at: float | None = None
    busy: int = 0
    action_count: int = 0


@dataclass
class _Turn:
    state: _AgentState
    session: _Session
    deadline: float
    last_try: bool = False
    opened: bool = False

    def left(self) -> float:
        return self.deadline - time.monotonic()


SHARED = ""
_AGENT_SHOT = re.compile(r"^(ag[0-9a-f]{20})-")
_SHOT_NAME = re.compile(r"^[\w-]+\.png$", re.ASCII)


class ComputerRuntime:
    """Browser sessions keyed by agent; agent_id=None is a neutral session of its own."""

    def __init__(self, settings: Settings, driver_factory: Any | None = None, url_check: Any | None = None) -> None:
        self.settings = settings
        self.driver_factory = driver_factory or (lambda: PlaywrightDriver(settings))
        self.sessions: dict[str, _Session] = {}
        self._url_check = url_check
        self._agents: dict[str, _AgentState] = {}
        # Guards the fields only and is never held during browser work, so status() cannot wait for a page.
        self._lock = threading.RLock()
        self._last_stamp = 0

    @property
    def active_id(self) -> str | None:
        return self._state(SHARED).session_id

    @active_id.setter
    def active_id(self, value: str | None) -> None:
        self._state(SHARED).session_id = value

    @property
    def history(self) -> list[dict[str, Any]]:
        return self.history_for(None)

    def history_for(self, agent_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            return list(self._state(_key(agent_id)).history)

    @property
    def shots_dir(self) -> Path:
        path = Path(getattr(self.settings, "onyx_computer_shots_dir", self.settings.onyx_workspace_dir / "computer-shots"))
        path.mkdir(mode=0o700, parents=True, exist_ok=True)
        return path

    def status(self, *, agent_id: str | None = None) -> dict[str, Any]:
        with self._lock:
            state = self._state(_key(agent_id))
            session = self.sessions.get(state.session_id or "")
            return {
                "ok": True,
                "active": bool(session),
                "busy": state.busy > 0,
                "session_id": state.session_id,
                "url": session.url if session else None,
                "title": session.title if session else None,
                "sessions": len(self.sessions),
                "max_sessions": MAX_SESSIONS,
                "latest_screenshot": state.latest_shot,
                "action_count": state.action_count,
                "updated_at": state.updated_at,
                "last_error": state.last_error,
                "blocked": dict(state.blocked) if state.blocked else None,
                "xvfb": bool(shutil.which("Xvfb")),
            }

    def navigate(self, url: str, *, agent_id: str | None = None) -> dict[str, Any]:
        try:
            safe = self._check_url(url, agent_id)
        except _UnknownSite as exc:
            return self._no_such_site(url, agent_id, exc)
        return self._work(agent_id, NAVIGATE_TIMEOUT_S, lambda turn: self._open(turn, safe))

    def action(self, name: str, payload: dict[str, Any] | None = None, *, agent_id: str | None = None) -> dict[str, Any]:
        args = payload or {}
        if name == "open_url":
            return self.navigate(str(args.get("url") or ""), agent_id=agent_id)
        if name not in ACTIONS:
            raise ComputerError(f"непознато действие: {name}")
        return self._work(agent_id, ACTION_TIMEOUT_S, lambda turn: self._act(turn, name, args), retry=False)

    def fill_secret(self, selector: str, text: str, *, agent_id: str | None = None) -> dict[str, Any]:
        """Type a password or code. History and the answer keep only a mask, never the secret."""
        result = self._work(
            agent_id,
            ACTION_TIMEOUT_S,
            lambda turn: self._act(turn, "type_text", {"selector": selector, "text": text, "_secret": True}),
            retry=False,
        )
        result["typed"] = "••••"
        return result

    def step(self, name: str, args: dict[str, Any], allow: Allow, *, agent_id: str | None = None) -> dict[str, Any]:
        """One step the agent takes by itself, followed by a look at the page. ``allow`` decides just before it."""
        if name == "open":
            allow("open", None, str(args["target"]))
            safe = self._check_url(str(args["target"]), agent_id)
            return self._work(agent_id, NAVIGATE_TIMEOUT_S, lambda turn: self._step(turn, name, {**args, "target": safe}, allow))
        return self._work(agent_id, NAVIGATE_TIMEOUT_S, lambda turn: self._step(turn, name, args, allow), retry=False)

    def open_sites(self, agent_id: str | None = None) -> set[str]:
        """The sites of the page now open for this agent."""
        with self._lock:
            return next((set(row.sites) for row in self.sessions.values() if row.key == _key(agent_id) and not row.closed), set())

    def browse_platform(self, url: str, steps: int = 3, *, agent_id: str | None = None) -> dict[str, Any]:
        """Open a page and read it while scrolling. A page that refuses is a result, not an error."""
        try:
            safe = self._check_url(url, agent_id)
        except _UnknownSite as exc:
            opened = self._no_such_site(url, agent_id, exc)
            return _summary(url, opened, [], {"kind": opened["block_kind"], "message": opened["message"]})
        limit = max(1, min(int(steps), BROWSE_STEP_CAP))
        return self._work(agent_id, BROWSE_TIMEOUT_S, lambda turn: self._browse(turn, safe, limit))

    def stop(self, *, agent_id: str | None = None) -> dict[str, Any]:
        key = _key(agent_id)
        with self._lock:
            state = self._state(key)
            stopped = [session for session in self.sessions.values() if session.key == key]
            for session in stopped:
                session.stopped = True
                self._detach(session)
            state.blocked = state.last_error = None
        for session in stopped:
            _close_driver(session)
        self._record(state, "stop", {})
        return {"ok": True, "stopped": True}

    def forget_agent(self, agent_id: str | None) -> dict[str, Any]:
        """Remove every trace of an agent: session, screenshots and history."""
        key = _key(agent_id)
        if key == SHARED:
            raise ComputerError("Липсва агент за изчистване.")
        self.stop(agent_id=agent_id)
        deleted = 0
        for path in self.shots_dir.glob(f"{_tag(key)}-*.png"):
            path.unlink(missing_ok=True)
            deleted += 1
        with self._lock:
            self._agents.pop(key, None)
        return {"ok": True, "deleted_screenshots": deleted}

    def close_idle(self, now: float | None = None) -> int:
        """Close browsers nobody has used lately. Meant to be called about once a minute."""
        limit = float(getattr(self.settings, "onyx_computer_idle_seconds", 600))
        moment = time.time() if now is None else now
        with self._lock:
            idle = [s for s in self.sessions.values() if not s.leases and moment - s.last_used >= limit and moment >= s.held_until]
            for session in idle:
                self._detach(session)
        for session in idle:
            _close_driver(session)
        return len(idle)

    def shutdown(self) -> None:
        with self._lock:
            rows = list(self.sessions.values())
            for session in rows:
                session.stopped = True
                self._detach(session)
        for session in rows:
            _close_driver(session)

    def screenshot_path(self, name: str | None = None, *, agent_id: str | None = None) -> Path:
        key = _key(agent_id)
        if name:
            base = Path(name).name
            folder = self.shots_dir.resolve()
            target = (folder / base).resolve()
            if not _SHOT_NAME.match(base) or target.parent != folder:
                raise ComputerError("невалидна снимка")
            if not _owns_shot(key, base) or not target.is_file():
                raise ComputerError("снимката липсва")
            return target
        latest = self._latest_shot(key)
        if latest is None:
            raise ComputerError("няма снимка")
        return latest

    async def anavigate(self, url: str, *, agent_id: str | None = None) -> dict[str, Any]:
        return await asyncio.to_thread(self.navigate, url, agent_id=agent_id)

    async def aaction(self, name: str, payload: dict[str, Any] | None = None, *, agent_id: str | None = None) -> dict[str, Any]:
        return await asyncio.to_thread(self.action, name, payload, agent_id=agent_id)

    async def abrowse_platform(self, url: str, steps: int = 3, *, agent_id: str | None = None) -> dict[str, Any]:
        return await asyncio.to_thread(self.browse_platform, url, steps, agent_id=agent_id)

    async def astop(self, *, agent_id: str | None = None) -> dict[str, Any]:
        return await asyncio.to_thread(self.stop, agent_id=agent_id)

    async def aforget_agent(self, agent_id: str) -> dict[str, Any]:
        return await asyncio.to_thread(self.forget_agent, agent_id)

    async def aclose_idle(self, now: float | None = None) -> int:
        return await asyncio.to_thread(self.close_idle, now)

    async def ashutdown(self) -> None:
        await asyncio.to_thread(self.shutdown)

    # Sessions and turns.

    def _state(self, key: str) -> _AgentState:
        with self._lock:
            state = self._agents.get(key)
            if state is None:
                state = self._agents[key] = _AgentState(key)
                latest = self._latest_shot(key)
                state.latest_shot = latest.name if latest else None
            return state

    def _session(self, agent_id: str | None = None) -> _Session:
        return self._reserve(_key(agent_id), lease=False)

    def _reserve(self, key: str, lease: bool = True) -> _Session:
        """The agent's session, a new one if needed. Another agent's idle session gives way, a busy one never."""
        leaving: list[_Session] = []
        with self._lock:
            state = self._state(key)
            session = self.sessions.get(state.session_id or "")
            if session is not None and getattr(session.driver, "dead", False) and not session.leases:
                self._detach(session)
                leaving.append(session)
                session = None
            if session is None:
                if len(self.sessions) >= MAX_SESSIONS:
                    idle = [row for row in self.sessions.values() if row.key != key and not row.leases]
                    if not idle:
                        raise ComputerError(
                            f"Достигнат е лимитът от {MAX_SESSIONS} едновременни сесии и всички са заети. "
                            "Изчакай малко или спри някоя от тях."
                        )
                    oldest = min(idle, key=lambda row: row.last_used)
                    self._detach(oldest)
                    leaving.append(oldest)
                session = _Session(id=uuid4().hex, key=key, driver=self.driver_factory())
                self.sessions[session.id] = session
                state.session_id = session.id
            if lease:
                session.leases += 1
                state.busy += 1
                state.updated_at = time.time()
        for row in leaving:
            _close_driver(row)
        return session

    def _detach(self, session: _Session) -> None:
        with self._lock:
            session.closed = True
            self.sessions.pop(session.id, None)
            state = self._agents.get(session.key)
            if state is not None:
                state.updated_at = time.time()
                if state.session_id == session.id:
                    state.session_id = None

    def _work(
        self, agent_id: str | None, limit: float, job: Callable[[_Turn], dict[str, Any]], retry: bool = True
    ) -> dict[str, Any]:
        deadline = time.monotonic() + limit
        if retry:
            try:
                with self._turn(agent_id, deadline) as turn:
                    return job(turn)
            except ComputerError as exc:
                if exc.kind != "dead":
                    raise
            # The browser died while opening the address, and opening it again is safe.
        with self._turn(agent_id, deadline) as turn:
            turn.last_try = True
            return job(turn)

    @contextmanager
    def _turn(self, agent_id: str | None, deadline: float) -> Iterator[_Turn]:
        """Exclusive use of the agent's browser until the deadline."""
        key = _key(agent_id)
        while True:
            session = self._reserve(key)
            state = self._state(key)
            entered = session.lock.acquire(timeout=max(0.0, deadline - time.monotonic() - 5))
            try:
                if not entered:
                    raise ComputerError(
                        "Виртуалният компютър още изпълнява предишната задача. Изчакай да приключи или я спри."
                    )
                if session.stopped:
                    raise ComputerError(STOPPED, kind="stopped")
                if not session.closed:
                    yield _Turn(state, session, deadline)
                    return
            finally:
                if entered:
                    session.lock.release()
                with self._lock:
                    session.leases -= 1
                    session.last_used = time.time()
                    state.busy -= 1
                    state.updated_at = time.time()

    def _drive(self, turn: _Turn, fn: Callable[[Any], Any], reserve: float = 0.0) -> Any:
        """One driver call. Leaves no broken browser behind and raises only errors people can read."""
        session = turn.session
        if session.closed:
            raise ComputerError(STOPPED if session.stopped else OUT_OF_TIME, kind="stopped" if session.stopped else "timeout")
        if hasattr(session.driver, "deadline"):
            session.driver.deadline = turn.deadline - reserve
        try:
            return fn(session.driver)
        except (ComputerError, SSRFError):
            if session.stopped:
                raise ComputerError(STOPPED, kind="stopped") from None
            raise
        except Exception as exc:
            log.exception("browser driver failed")
            raise ComputerError("Виртуалният компютър срещна неочаквана грешка. Опитай пак.") from exc
        finally:
            if getattr(session.driver, "dead", False) and not session.closed:
                self._detach(session)
                _close_driver(session)

    # One step of work inside a turn.

    def _open(self, turn: _Turn, url: str) -> dict[str, Any]:
        state, session = turn.state, turn.session
        block = None
        with self._lock:
            session.url, session.title, state.blocked = url, None, None
        try:
            result = self._drive(turn, lambda driver: driver.open_url(url), reserve=5)
        except SSRFError as exc:
            self._fail(turn, "navigate", exc, {"url": url})
            raise
        except ComputerError as exc:
            crashed = exc.kind == "dead"
            if crashed and not turn.last_try:
                raise
            if not crashed and exc.kind not in BLOCK_KINDS:
                self._fail(turn, "navigate", exc, {"url": url})
                raise
            block = {"kind": "http_error" if crashed else exc.kind, "message": str(exc)}
            result = {"url": url, "title": ""}
        else:
            turn.opened = True
        probe = result.pop("probe", None)
        if probe is not None:
            block = detect_block(result.get("status"), result.get("title"), probe.get("text"), probe.get("html_len"))
        with self._lock:
            session.url = result.get("url") or url
            session.title = result.get("title") or None
            session.sites = {site_of(url), site_of(session.url)}
            state.blocked = block
            state.last_error = None
            state.updated_at = time.time()
        shot = self._shot(turn)
        fields = _block_fields(block)
        self._record(state, "navigate", {**result, "url": url, "screenshot": shot, **fields})
        return {"ok": True, "session_id": session.id, **result, "screenshot": shot, **fields}

    def _act(self, turn: _Turn, name: str, args: dict[str, Any]) -> dict[str, Any]:
        state, session = turn.state, turn.session
        try:
            if name == "screenshot":
                shot = self._shot(turn)
                if shot is None:
                    raise ComputerError("Снимката на екрана не стана. Отвори страница и опитай пак.")
                result: dict[str, Any] = {"screenshot": shot}
            else:
                drive_args = {key: value for key, value in args.items() if key != "_secret"}
                result = self._drive(turn, lambda driver: _dispatch(driver, name, drive_args), reserve=3)
                if args.get("_secret") and "typed" in result:
                    result["typed"] = "••••"
        except (ComputerError, SSRFError) as exc:
            if args.get("label") and isinstance(exc, ComputerError):
                exc = ComputerError(str(exc).replace(str(args.get("selector")), str(args["label"])), kind=exc.kind)
            self._fail(turn, name, exc, {})
            raise exc
        if name == "read_controls":
            # Само поглед върху страницата: човекът не вижда това като стъпка.
            return {"ok": True, "session_id": session.id, **result}
        if args.get("label"):
            # Агентът сочи елемент по номер; в историята стои надписът му.
            result |= {key: args["label"] for key in ("clicked", "selector") if key in result}
        probe = result.pop("probe", None)
        moved = result.pop("navigated", False)
        fields: dict[str, Any] = {}
        with self._lock:
            if moved and probe is not None:
                state.blocked = detect_block(
                    result.get("status"), result.get("title"), probe.get("text"), probe.get("html_len")
                )
                fields = _block_fields(state.blocked)
            session.url = result.get("url") or session.url
            session.title = result.get("title") or session.title
            if moved:
                # Тук натиска човекът: където отиде, там може да го последва и агентът.
                session.sites.add(site_of(session.url or ""))
            state.last_error = None
        shot = result.get("screenshot") or self._shot(turn)
        self._record(state, name, {**result, "screenshot": shot, **fields})
        return {"ok": True, "session_id": session.id, **result, "screenshot": shot, **fields}

    def _step(self, turn: _Turn, name: str, args: dict[str, Any], allow: Allow) -> dict[str, Any]:
        session, target, text = turn.session, str(args.get("target") or ""), str(args.get("text") or "")
        done: dict[str, Any] = {}
        if name == "open":
            done = self._open(turn, target)
        elif name == "scroll":
            done = self._act(turn, "scroll", {"dy": -700 if target == "up" else 700})
        elif name in STEPS:
            try:
                done = self._drive(turn, lambda driver: driver.operate(name, target, text, allow), reserve=8)
            except (ComputerError, SSRFError) as exc:
                if getattr(exc, "token", None):
                    session.held_until = time.time() + HOLD_SECONDS
                else:
                    self._fail(turn, STEPS[name], exc, {})
                raise
            done |= self._after_step(turn, STEPS[name], done)
        if done.get("blocked"):
            raise ComputerError(str(done["message"]), kind=str(done["block_kind"]))
        self._stay(turn)
        page = self._drive(turn, lambda driver: driver.look(whole=name == "read"), reserve=2)
        return {**page, **{key: done[key] for key in ("clicked", "typed", "selector", "key", "screenshot") if key in done}}

    def _after_step(self, turn: _Turn, name: str, result: dict[str, Any]) -> dict[str, Any]:
        """Remember where the step has led, with a picture, as for every other action."""
        state, session = turn.state, turn.session
        probe, moved = result.pop("probe", None), result.pop("navigated", False)
        with self._lock:
            if moved and probe is not None:
                state.blocked = detect_block(result.get("status"), result.get("title"), probe.get("text"), probe.get("html_len"))
            session.url = result.get("url") or session.url
            session.title = result.get("title") or session.title
            state.last_error = None
        rest = {"screenshot": self._shot(turn), **(_block_fields(state.blocked) if moved else {})}
        self._record(state, name, {**result, **rest})
        return rest

    def _stay(self, turn: _Turn) -> None:
        """The agent works only in the site it was sent to. Sent elsewhere by the page, it leaves and says so."""
        session = turn.session
        landed = site_of(session.url or "")
        if not session.sites or landed in session.sites:
            return
        with self._lock:
            session.url = session.title = None
            session.sites = set()
        with suppress(ComputerError, SSRFError):
            self._drive(turn, lambda driver: driver.leave() if hasattr(driver, "leave") else None)
        raise ComputerError(f"Страницата препрати към друг сайт ({landed}), затова спрях. За да продължа там, човекът трябва сам да даде адреса.")

    def _browse(self, turn: _Turn, safe: str, limit: int) -> dict[str, Any]:
        extracted: list[dict[str, Any]] = []
        try:
            opened = self._open(turn, safe)
        except SSRFError as exc:
            # The address itself passed, so this is a redirect into the private network.
            block = {"kind": "http_error", "message": f"{exc} Дай ми друг линк."}
            opened = {"ok": True, "session_id": turn.session.id, "url": safe, "title": "", "screenshot": None}
            opened |= _block_fields(block)
        else:
            block = turn.state.blocked
            failure = None
            if turn.opened:
                failure = self._read_steps(turn, limit if block is None else 1, extracted)
            if turn.session.stopped:
                raise ComputerError(STOPPED, kind="stopped")
            if block is None and failure is not None and not extracted:
                kind = getattr(failure, "kind", None)
                block = {"kind": kind if kind in BLOCK_KINDS else "http_error", "message": str(failure)}
        last = extracted[-1] if extracted else {}
        if block is None and "html_len" in last:
            block = detect_block(last.get("status"), last.get("title"), _join_texts(extracted), last["html_len"])
        with self._lock:
            turn.state.blocked = block
        return _summary(safe, opened, extracted, block)

    def _read_steps(self, turn: _Turn, limit: int, extracted: list[dict[str, Any]]) -> Exception | None:
        """Read and scroll in turns. What was read before a failure is kept; the failure is returned."""
        try:
            extracted.append(self._act(turn, "extract_page", {}))
            while len(extracted) < limit and turn.left() > 8:
                moved = self._act(turn, "scroll", {"dy": 700})
                extracted.append(self._act(turn, "extract_page", {}))
                if moved.get("at_end") and extracted[-1].get("text") == extracted[-2].get("text"):
                    break
        except (ComputerError, SSRFError) as exc:
            return exc
        return None

    def _shot(self, turn: _Turn) -> str | None:
        """Take a screenshot; a page that cannot be photographed does not fail the action."""
        state, session = turn.state, turn.session
        with self._lock:
            self._last_stamp = max(self._last_stamp + 1, int(time.time() * 1000))
            stamp = self._last_stamp
        prefix = session.id if state.key == SHARED else f"{_tag(state.key)}-{session.id[:12]}"
        path = self.shots_dir / f"{prefix}-{stamp}.png"
        try:
            self._drive(turn, lambda driver: driver.screenshot(path))
        except (ComputerError, SSRFError):
            path.unlink(missing_ok=True)
            return None
        if session.stopped:
            # The agent may have been deleted while the picture was being taken.
            path.unlink(missing_ok=True)
            return None
        with self._lock:
            state.latest_shot = path.name
            state.updated_at = time.time()
        for old in self._shots()[MAX_SHOTS:]:
            old.unlink(missing_ok=True)
        return path.name

    def _shots(self) -> list[Path]:
        """All screenshots, newest first."""
        dated = []
        for path in self.shots_dir.glob("*.png"):
            with suppress(OSError):
                dated.append((path.stat().st_mtime_ns, path.name, path))
        return [path for _, _, path in sorted(dated, reverse=True)]

    def _latest_shot(self, key: str) -> Path | None:
        return next((path for path in self._shots() if _owns_shot(key, path.name)), None)

    def _check_url(self, url: str, agent_id: str | None) -> str:
        try:
            return (self._url_check or assert_computer_url)(url)
        except SSRFError as exc:
            with self._lock:
                state = self._state(_key(agent_id))
                state.last_error = str(exc)
                state.updated_at = time.time()
            if isinstance(exc.__cause__, OSError):
                raise _UnknownSite(UNKNOWN_SITE) from exc
            raise

    def _no_such_site(self, url: str, agent_id: str | None, exc: Exception) -> dict[str, Any]:
        """A mistyped or expired domain is a result to show, no browser needed."""
        block = {"kind": "http_error", "message": str(exc)}
        fields = _block_fields(block)
        with self._lock:
            state = self._state(_key(agent_id))
            state.blocked = block
            self._record(state, "navigate", {"url": url, **fields})
            return {"ok": True, "session_id": state.session_id, "url": url, "title": "", "screenshot": None, **fields}

    def _fail(self, turn: _Turn, name: str, exc: Exception, payload: dict[str, Any]) -> None:
        if turn.session.stopped:
            return
        with self._lock:
            turn.state.last_error = str(exc)
        self._record(turn.state, name, {**payload, "error": str(exc)})

    def _record(self, state: _AgentState, action: str, payload: dict[str, Any]) -> None:
        with self._lock:
            now = time.time()
            state.history.append({"action": action, "payload": _light(payload), "ts": now})
            del state.history[:-MAX_HISTORY]
            state.action_count += 1
            state.updated_at = now


def _key(agent_id: Any) -> str:
    return str(agent_id).strip().lower() if agent_id else SHARED


def _tag(key: str) -> str:
    """Prefix of an agent's screenshots. Derived from the id, so ownership survives a restart."""
    return "ag" + hashlib.sha256(f"onyx-computer:{key}".encode()).hexdigest()[:20]


def _owns_shot(key: str, name: str) -> bool:
    match = _AGENT_SHOT.match(name)
    return match is None if key == SHARED else bool(match and match.group(1) == _tag(key))


def _close_driver(session: _Session) -> None:
    try:
        session.driver.close()
    except Exception:
        log.exception("closing the browser failed")


def _dispatch(driver: Any, name: str, args: dict[str, Any]) -> dict[str, Any]:
    if name == "back":
        return driver.back()
    if name == "click" and args.get("x") is not None and args.get("y") is not None:
        try:
            place = int(args["x"]), int(args["y"])
        except (TypeError, ValueError) as exc:
            raise ComputerError("Мястото на екрана се дава с две цели числа.") from exc
        return driver.click_at(*place)
    if name == "click":
        return driver.click(str(args.get("selector") or "body"))
    if name == "click_at":
        try:
            return driver.click_at(int(args.get("x")), int(args.get("y")))
        except (TypeError, ValueError) as exc:
            raise ComputerError("Натискането върху снимката иска точка от нея.") from exc
    if name == "read_controls":
        return driver.read_controls()
    if name == "type_text":
        return driver.type_text(str(args.get("selector") or "body"), str(args.get("text") or ""))
    if name == "press_key":
        return driver.press_key(str(args.get("key") or "Enter"))
    if name == "scroll":
        try:
            return driver.scroll(int(args.get("dy") or 600))
        except (TypeError, ValueError) as exc:
            raise ComputerError("Превъртането иска цяло число пиксели.") from exc
    return driver.extract_page()


def _block_fields(block: dict[str, Any] | None) -> dict[str, Any]:
    if not block:
        return {"blocked": False}
    return {"blocked": True, "block_kind": block["kind"], "message": block["message"]}


def _summary(
    url: str, opened: dict[str, Any], extracted: list[dict[str, Any]], block: dict[str, Any] | None
) -> dict[str, Any]:
    last = extracted[-1] if extracted else {}
    return {
        "ok": True,
        "opened": opened,
        "steps": extracted,
        "screenshot": next((row["screenshot"] for row in (*reversed(extracted), opened) if row["screenshot"]), None),
        "url": last.get("url") or opened.get("url") or url,
        "title": last.get("title") or opened.get("title") or "",
        "text": _join_texts(extracted),
        "listing": _merge_listing(extracted),
        "property": max(
            (step.get("property") or {} for step in extracted), key=lambda row: len(row.get("fields_found") or []), default={}
        ),
        "listings": list(dict.fromkeys(link for step in extracted for link in step.get("listings") or []))[:20],
        "published": last.get("published") or "",
        **_block_fields(block),
    }


def _join_texts(steps: list[dict[str, Any]]) -> str:
    """First reading in full, then only the lines later readings add."""
    seen: set[str] = set()
    kept: list[str] = []
    for index, step in enumerate(steps):
        lines = [line.strip() for line in str(step.get("text") or "").splitlines()]
        kept.extend(line for line in lines if line and (index == 0 or line not in seen))
        seen.update(lines)
    return "\n".join(kept)[:MAX_TEXT]


def _merge_listing(steps: list[dict[str, Any]]) -> dict[str, Any]:
    """The surest reading as a whole, with the gaps filled from the others."""
    rows = [step["listing"] if "listing" in step else {name: step.get(name) for name in FLAT_FIELDS} for step in steps]
    rows = [{name: value for name, value in row.items() if value not in (None, "", [], {})} for row in rows]
    rows = sorted(filter(None, rows), key=lambda row: float(row.get("confidence") or 0), reverse=True)
    merged = dict(rows[0]) if rows else {}
    for row in rows[1:]:
        # An amount without its own currency and kind would be a different price.
        skip = {name for name in row if name == "currency" or name.startswith("price")} if merged.get("price") else set()
        for name in row.keys() - skip:
            merged.setdefault(name, row[name])
    if merged.get("missing"):
        merged["missing"] = [name for name in merged["missing"] if name not in merged]
    return merged


def _light(payload: dict[str, Any]) -> dict[str, Any]:
    """History row without page text: short scalars, and sizes for the rest."""
    row: dict[str, Any] = {}
    secret_field = str(payload.get("selector") or "").casefold()
    hide_typed = any(token in secret_field for token in ("password", "парола", "otp", "code", "token"))
    for name, value in payload.items():
        if name == "text":
            row["text_chars"] = len(str(value))
        elif name in {"password", "token", "secret", "code", "otp"}:
            row[name] = "••••"
        elif name == "typed" and hide_typed:
            row[name] = "••••"
        elif name == "links":
            row["links_count"] = len(value)
        elif isinstance(value, str):
            row[name] = value if len(value) <= 300 else value[:300] + "…"
        elif value is None or isinstance(value, (bool, int, float)):
            row[name] = value
    return row
