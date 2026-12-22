"""Playwright computer sessions with screenshot history and SSRF checks."""

from __future__ import annotations

import shutil
import time
from pathlib import Path
from typing import Any
from uuid import uuid4

from core.computer.ssrf import assert_computer_url
from core.config import Settings
from core.tools.ssrf import SSRFError

MAX_SESSIONS = 2
BROWSE_STEP_CAP = 6
BROWSE_TIMEOUT_S = 45


class ComputerError(RuntimeError):
    pass


class FakeDriver:
    """In-memory browser used by tests."""

    def __init__(self) -> None:
        self.url = ""
        self.title = "Fake page"
        self.text = "Demo listing 18500 EUR"
        self.typed = ""

    def open_url(self, url: str) -> dict[str, Any]:
        self.url = url
        return {"url": url, "title": self.title}

    def click(self, selector: str) -> dict[str, Any]:
        return {"clicked": selector}

    def type_text(self, selector: str, text: str) -> dict[str, Any]:
        self.typed = text
        return {"typed": text, "selector": selector}

    def press_key(self, key: str) -> dict[str, Any]:
        return {"key": key}

    def scroll(self, dy: int) -> dict[str, Any]:
        return {"scrolled": dy}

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
        return None


class PlaywrightDriver:
    def __init__(self) -> None:
        self._pw = None
        self._browser = None
        self._page = None
        self._xvfb = None

    def _ensure(self) -> None:
        if self._page is not None:
            return
        from playwright.sync_api import sync_playwright

        headed = bool(shutil.which("Xvfb") and shutil.which("xvfb-run") is None and False)
        if shutil.which("Xvfb"):
            import subprocess

            self._xvfb = subprocess.Popen(
                ["Xvfb", ":99", "-screen", "0", "1280x720x24"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            headed = True
        self._pw = sync_playwright().start()
        self._browser = self._pw.chromium.launch(headless=not headed)
        self._page = self._browser.new_page()

    def open_url(self, url: str) -> dict[str, Any]:
        self._ensure()
        self._page.goto(url, wait_until="domcontentloaded", timeout=20000)
        return {"url": self._page.url, "title": self._page.title()}

    def click(self, selector: str) -> dict[str, Any]:
        self._ensure()
        self._page.click(selector, timeout=8000)
        return {"clicked": selector}

    def type_text(self, selector: str, text: str) -> dict[str, Any]:
        self._ensure()
        self._page.fill(selector, text, timeout=8000)
        return {"typed": text, "selector": selector}

    def press_key(self, key: str) -> dict[str, Any]:
        self._ensure()
        self._page.keyboard.press(key)
        return {"key": key}

    def scroll(self, dy: int) -> dict[str, Any]:
        self._ensure()
        self._page.mouse.wheel(0, dy)
        return {"scrolled": dy}

    def screenshot(self, path: Path) -> Path:
        self._ensure()
        self._page.screenshot(path=str(path), full_page=False)
        return path

    def extract_page(self) -> dict[str, Any]:
        self._ensure()
        html = self._page.content()
        from core.domain.auto_import import parse_listing_html

        parsed = parse_listing_html(self._page.url, html)
        links = self._page.eval_on_selector_all("a[href]", "els => els.slice(0, 30).map(a => a.href)")
        text = self._page.inner_text("body")[:8000]
        return {
            "title": self._page.title(),
            "text": text,
            "links": links,
            "price": parsed.get("price"),
            "currency": parsed.get("currency"),
            "make": parsed.get("make"),
            "model": parsed.get("model"),
            "year": parsed.get("year"),
            "mileage": parsed.get("mileage"),
        }

    def close(self) -> None:
        if self._browser is not None:
            self._browser.close()
        if self._pw is not None:
            self._pw.stop()
        if self._xvfb is not None:
            self._xvfb.terminate()
        self._page = None
        self._browser = None
        self._pw = None


class ComputerRuntime:
    def __init__(self, settings: Settings, driver_factory: Any | None = None) -> None:
        self.settings = settings
        self.driver_factory = driver_factory or PlaywrightDriver
        self.sessions: dict[str, dict[str, Any]] = {}
        self.history: list[dict[str, Any]] = []
        self.active_id: str | None = None

    @property
    def shots_dir(self) -> Path:
        path = Path(getattr(self.settings, "onyx_computer_shots_dir", self.settings.onyx_workspace_dir / "computer-shots"))
        path.mkdir(parents=True, exist_ok=True)
        return path

    def status(self) -> dict[str, Any]:
        session = self.sessions.get(self.active_id or "")
        latest = None
        shots = sorted(self.shots_dir.glob("*.png"), key=lambda item: item.stat().st_mtime, reverse=True)
        if shots:
            latest = shots[0].name
        return {
            "ok": True,
            "active": bool(session),
            "session_id": self.active_id,
            "url": (session or {}).get("url"),
            "sessions": len(self.sessions),
            "max_sessions": MAX_SESSIONS,
            "latest_screenshot": latest,
            "xvfb": bool(shutil.which("Xvfb")),
        }

    def navigate(self, url: str) -> dict[str, Any]:
        safe = assert_computer_url(url)
        session = self._session()
        result = session["driver"].open_url(safe)
        session["url"] = result.get("url") or safe
        shot = self._shot(session)
        self._record("navigate", {"url": safe, "screenshot": shot})
        return {"ok": True, "session_id": session["id"], **result, "screenshot": shot}

    def action(self, name: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        args = payload or {}
        session = self._session()
        driver = session["driver"]
        if name == "open_url":
            return self.navigate(str(args.get("url") or ""))
        if name == "click":
            result = driver.click(str(args.get("selector") or "body"))
        elif name == "type_text":
            result = driver.type_text(str(args.get("selector") or "body"), str(args.get("text") or ""))
        elif name == "press_key":
            result = driver.press_key(str(args.get("key") or "Enter"))
        elif name == "scroll":
            result = driver.scroll(int(args.get("dy") or 600))
        elif name == "screenshot":
            result = {"screenshot": self._shot(session)}
        elif name == "extract_page":
            result = driver.extract_page()
        else:
            raise ComputerError(f"непознато действие: {name}")
        shot = result.get("screenshot") or self._shot(session)
        self._record(name, {**result, "screenshot": shot})
        return {"ok": True, "session_id": session["id"], **result, "screenshot": shot}

    def browse_platform(self, url: str, steps: int = 3) -> dict[str, Any]:
        started = time.time()
        opened = self.navigate(url)
        extracted = [self.action("extract_page")]
        limit = max(1, min(int(steps), BROWSE_STEP_CAP))
        for _ in range(limit - 1):
            if time.time() - started > BROWSE_TIMEOUT_S:
                break
            self.action("scroll", {"dy": 700})
            extracted.append(self.action("extract_page"))
        return {"ok": True, "opened": opened, "steps": extracted, "screenshot": self.status().get("latest_screenshot")}

    def stop(self) -> dict[str, Any]:
        session = self.sessions.pop(self.active_id or "", None)
        if session:
            session["driver"].close()
        self.active_id = next(iter(self.sessions), None)
        self._record("stop", {})
        return {"ok": True, "stopped": True}

    def screenshot_path(self, name: str | None = None) -> Path:
        if name:
            target = (self.shots_dir / Path(name).name).resolve()
            if self.shots_dir.resolve() not in target.parents and target != self.shots_dir.resolve():
                raise ComputerError("невалидна снимка")
            if not target.is_file():
                raise ComputerError("снимката липсва")
            return target
        shots = sorted(self.shots_dir.glob("*.png"), key=lambda item: item.stat().st_mtime, reverse=True)
        if not shots:
            raise ComputerError("няма снимка")
        return shots[0]

    def _session(self) -> dict[str, Any]:
        if self.active_id and self.active_id in self.sessions:
            return self.sessions[self.active_id]
        if len(self.sessions) >= MAX_SESSIONS:
            raise ComputerError("достигнат е лимитът на едновременни сесии")
        session_id = uuid4().hex
        driver = self.driver_factory()
        row = {"id": session_id, "driver": driver, "url": None}
        self.sessions[session_id] = row
        self.active_id = session_id
        return row

    def _shot(self, session: dict[str, Any]) -> str:
        name = f"{session['id']}-{int(time.time() * 1000)}.png"
        path = self.shots_dir / name
        session["driver"].screenshot(path)
        return name

    def _record(self, action: str, payload: dict[str, Any]) -> None:
        self.history.append({"action": action, "payload": payload, "ts": time.time()})
        self.history = self.history[-50:]
