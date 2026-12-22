"""The whole application over ``web_lab``: real browser, real guard, real search client, played model."""

from __future__ import annotations

import functools
import json
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from conftest import FakeEmbeddings
from fastapi.testclient import TestClient
from web_lab import Brain, Internet, find_chromium

from core.app import create_app
from core.computer.guards import NetworkGuard
from core.computer.session import ComputerRuntime, PlaywrightDriver
from core.memory.manager import MemoryManager
from core.tools.web_browse import web_browse

HEADERS = {"Authorization": "Bearer test-token"}


@contextmanager
def open_app(settings: Any, fake_db: Any, net: Internet, brain: Brain, monkeypatch: Any) -> Iterator[TestClient]:
    changes = {
        "onyx_searxng_url": f"http://127.0.0.1:{net.port}", "onyx_chromium_path": find_chromium() or "", "onyx_computer_headed": "false",
    }
    settings = settings.model_copy(update=changes)
    allow = net.allow
    computer = ComputerRuntime(
        settings,
        driver_factory=lambda: PlaywrightDriver(settings, resolver=net.resolve, allow=allow),
        url_check=NetworkGuard(resolver=net.resolve, allow=allow).check,
    )
    monkeypatch.setattr("core.tools.registry.web_browse", functools.partial(web_browse, resolver=net.resolve, allow=allow))
    embeddings = FakeEmbeddings()
    app = create_app(
        settings=settings, db=fake_db, llm=brain, embeddings=embeddings, memory=MemoryManager(settings, fake_db, brain, embeddings),
        computer=computer, run_migrations=False, start_scheduler=False,
    )
    with TestClient(app) as client:
        yield client


def talk(client: TestClient, message: str, **extra: Any) -> tuple[str, list[dict[str, Any]]]:
    """The final text of the answer and every event of the stream."""
    with client.stream("POST", "/api/chat", headers=HEADERS, json={"message": message, "stream": True, **extra}) as response:
        assert response.status_code == 200
        rows = [json.loads(line[5:]) for line in response.iter_lines() if line.startswith("data:")]
    text = ""
    for row in rows:
        text = row["replace"] if "replace" in row else text + row.get("token", "")
    return text.strip(), rows


def value(rows: list[dict[str, Any]], key: str) -> Any:
    return next((row[key] for row in reversed(rows) if key in row), None)


def approvals(client: TestClient) -> list[dict[str, Any]]:
    return client.get("/api/approvals", headers=HEADERS).json()["approvals"]
