"""A small internet on 127.0.0.1 for the research tests: search engine, sites with public-looking names, forms and a PDF.

The browser, the network guard, the search client and the PDF reader are the real ones. Only the model is played.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import threading
from collections.abc import Callable
from contextlib import suppress
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit


def find_chromium() -> str | None:
    default = Path(os.environ.get("PLAYWRIGHT_BROWSERS_PATH") or Path.home() / ".cache" / "ms-playwright")
    places = [
        Path(os.environ.get("ONYX_CHROMIUM_PATH") or "/nonexistent"),
        Path("/opt/pw-browsers/chromium"),
        *sorted(default.glob("chromium-*/chrome-linux*/chrome"), reverse=True),
    ]
    return next((str(path) for path in places if path.is_file()), None)


class Internet:
    """``pages`` maps „host/path“ to a body; a function gets the query and the form and returns the body."""

    def __init__(self) -> None:
        self.pages: dict[str, Any] = {}
        self.queries: list[str] = []
        self.hits: list[str] = []
        self.posts: list[tuple[str, dict[str, str]]] = []
        # Какво връща търсачката: списък редове, цял отговор или функция от заявката.
        self.search: Any = []
        self.search_status = 200
        self.silent: list[list[str]] = []
        lab = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args: Any) -> None:
                pass

            def handle(self) -> None:
                with suppress(OSError):
                    super().handle()

            def do_GET(self) -> None:
                self._answer({})

            def do_POST(self) -> None:
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
                form = {key: values[0] for key, values in parse_qs(body, keep_blank_values=True).items()}
                lab.posts.append((self._place(), form))
                self._answer(form)

            def _place(self) -> str:
                return f"{self.headers.get('Host', '').split(':')[0]}{urlsplit(self.path).path}"

            def _answer(self, form: dict[str, str]) -> None:
                query = {key: values[0] for key, values in parse_qs(urlsplit(self.path).query).items()}
                if self.headers.get("Host", "").startswith("127.0.0.1") and self.path.startswith("/search"):
                    lab.queries.append(query["q"])
                    self._send(lab.search_status, *lab.found(query["q"]))
                    return
                place = self._place()
                lab.hits.append(place)
                page = lab.pages.get(place)
                page = page(query or form) if callable(page) else page
                if page is None:
                    self._send(404, b"<title>404</title><h1>404</h1>", "text/html; charset=utf-8")
                elif isinstance(page, bytes):
                    self._send(200, page, "application/pdf")
                else:
                    self._send(200, f"<!doctype html><meta charset=utf-8>{page}".encode(), "text/html; charset=utf-8")

            def _send(self, status: int, data: bytes, kind: str) -> None:
                self.send_response(status)
                self.send_header("Content-Type", kind)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_port
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def found(self, query: str) -> tuple[bytes, str]:
        rows = self.search(query) if callable(self.search) else self.search
        if isinstance(rows, str):
            return rows.encode(), "text/html; charset=utf-8"
        return json.dumps({"query": query, "results": rows, "unresponsive_engines": self.silent}).encode(), "application/json"

    def url(self, place: str) -> str:
        host, _slash, path = place.partition("/")
        return f"http://{host}:{self.port}/{path}"

    def row(self, place: str, title: str, snippet: str = "", **more: Any) -> dict[str, Any]:
        return {"title": title, "url": self.url(place), "content": snippet, **more}

    def resolve(self, host: str) -> list[str]:
        if host.endswith(".test"):
            return ["127.0.0.1"]
        if host[:1].isdigit():
            return [host]
        raise OSError(f"no such host: {host}")

    @property
    def allow(self) -> list[str]:
        """Only these names count as public. „intranet.test“ leads into the private network."""
        return [f"{name}:{self.port}" for name in {place.partition("/")[0] for place in self.pages} - {"intranet.test"}]

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


class Brain:
    """Plays the model. Every kind of question to it has its own answers, so the order of the calls does not matter."""

    def __init__(self, *answers: str) -> None:
        self.answers = list(answers)
        self.prompts: list[str] = []
        self.plan: list[str] | None = None
        self.gaps: list[list[str]] = []
        self.moves: list[dict[str, Any] | Callable[[str], dict[str, Any]]] = []
        self.looks: list[str] = []
        self.gap_prompts: list[str] = []
        self.facts: list[tuple[str, str]] = []

    async def ping(self) -> bool:
        return True

    async def chat(self, messages: list[dict[str, str]], model: str | None = None, stream: bool = False) -> str:
        return self._say(messages)

    async def chat_stream(self, messages: list[dict[str, str]], model: str | None = None):
        for word in self._say(messages).split(" "):
            await asyncio.sleep(0)
            yield f"{word} "

    def _say(self, messages: list[dict[str, str]]) -> str:
        rules, blob = messages[0]["content"], "\n".join(item["content"] for item in messages)
        if rules.startswith("Подготвяш проучване"):
            return json.dumps({"queries": self.plan}) if self.plan is not None else "не знам"
        if rules.startswith("Проверяваш дали прочетеното"):
            self.gap_prompts.append(blob)
            return json.dumps({"missing": self.gaps.pop(0) if self.gaps else []})
        if rules.startswith("Управляваш браузър"):
            self.looks.append(blob)
            move = self.moves.pop(0) if self.moves else {"action": "done", "target": 0, "text": ""}
            return json.dumps(move(blob) if callable(move) else move, ensure_ascii=False)
        if rules.startswith("Ти извличаш факти"):
            facts = [{"text": text, "quote": quote, "page": 1} for text, quote in self.facts if quote in blob]
            return json.dumps({"topic": " ".join(facts[0]["text"].split()[:4]) if facts else "Проучено", "summary": "", "facts": facts}, ensure_ascii=False)
        if "Ти четеш параметри" in blob:
            return '{"about":"other","changed":{},"not_a_parameter":[]}'
        if "Извлечи само устойчиви факти" in blob:
            return '{"memories":[]}'
        if "PLAN:" in messages[-1]["content"] or "ACT:" in messages[-1]["content"]:
            self.prompts.append(blob)
            return "Чернова."
        if not messages[-1]["content"] or rules.startswith(("Ти разделяш", "Ти проверяваш", "Ти си строг")):
            return "{}"
        self.prompts.append(blob)
        return self.answers.pop(0) if self.answers else "Добре."


def pick(kind: str, label: str, action: str = "click", text: str = "") -> Callable[[str], dict[str, Any]]:
    """The model points at the element with this label in the numbered list it was shown."""

    def choose(prompt: str) -> dict[str, Any]:
        found = re.search(rf"\[(\d+)\] {kind} „{re.escape(label)}", prompt)
        assert found, f"няма {kind} „{label}“ в:\n{prompt[-2500:]}"
        return {"action": action, "target": int(found[1]), "text": text}

    return choose


def small_pdf(*lines: str) -> bytes:
    """A real one-page PDF with text in Bulgarian."""
    from io import BytesIO

    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen import canvas

    fonts = [Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"), *Path("/usr/share/fonts").rglob("DejaVuSans.ttf")]
    pdfmetrics.registerFont(TTFont("Lab", str(next(path for path in fonts if path.is_file()))))
    out = BytesIO()
    sheet = canvas.Canvas(out)
    sheet.setFont("Lab", 12)
    for index, line in enumerate(lines):
        sheet.drawString(60, 780 - index * 20, line)
    sheet.save()
    return out.getvalue()
