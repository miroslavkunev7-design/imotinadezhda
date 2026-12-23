"""The SQL of Module 5 on a real Postgres, step by step beside its in-memory twin: both have to answer the same.

The server is a small one of our own, started from the binaries of the machine for these tests and stopped after them.
Where Postgres or pgvector is not installed the real half is skipped and only the twin is checked.
"""

from __future__ import annotations

import os
import shutil
import socket
import subprocess
import tempfile
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from conftest import FakeDatabase

from core.canvas import CanvasConflict, CanvasStore
from core.config import Settings
from core.db import Database
from core.forms import FormStore
from core.web_apps import WebAppStore

BINARIES = sorted(Path("/usr/lib/postgresql").glob("*/bin"))[-1:] if Path("/usr/lib/postgresql").is_dir() else []
OTHER = "00000000-0000-0000-0000-0000000000ff"


def _missing() -> str:
    if not BINARIES or not list(Path("/usr/share/postgresql").glob("*/extension/vector.control")):
        return "няма Postgres с pgvector на тази машина"
    if os.geteuid() == 0 and not shutil.which("runuser"):
        return "Postgres не тръгва от root"
    return ""


@pytest.fixture(scope="module")
def server() -> Iterator[Settings]:
    if why := _missing():
        pytest.skip(why)
    folder = Path(tempfile.mkdtemp(prefix="onyx-pg-"))
    lead = ["runuser", "-u", "postgres", "--"] if os.geteuid() == 0 else []
    if lead:
        shutil.chown(folder, "postgres")
    with socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        port = free.getsockname()[1]

    def run(program: str, *arguments: str) -> None:
        subprocess.run([*lead, str(BINARIES[0] / program), *arguments], check=True, cwd="/", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=90)

    try:
        run("initdb", "-D", str(folder / "data"), "-U", "onyx", "--auth=trust", "--no-sync", "-E", "UTF8", "--locale=C")
        run("pg_ctl", "-D", str(folder / "data"), "-w", "-l", str(folder / "log"), "-o", f"-p {port} -k {folder} -c listen_addresses=127.0.0.1 -c fsync=off -c shared_buffers=16MB", "start")
        try:
            yield Settings(postgres_db="postgres", postgres_user="onyx", postgres_password="x", postgres_host="127.0.0.1", postgres_port=port)
        finally:
            run("pg_ctl", "-D", str(folder / "data"), "-w", "-m", "immediate", "stop")
    finally:
        shutil.rmtree(folder, ignore_errors=True)


@pytest.fixture(scope="module")
def real(server: Settings) -> Iterator[Database]:
    db = Database(server)
    db.open()
    try:
        first = db.apply_migrations()
        assert "017_ui_surfaces.sql" in first and db.apply_migrations() == first  # пуснати пак, не пречат
        yield db
    finally:
        db.close()


@pytest.fixture(params=["memory", "postgres"])
def db(request) -> Any:
    return FakeDatabase() if request.param == "memory" else request.getfixturevalue("real")


def _agent_and_talk(db: Any) -> tuple[str, str]:
    agent = str(uuid4())
    if isinstance(db, Database):
        with db.pool.connection() as conn:
            conn.execute("INSERT INTO agents (id, name, slug, system_prompt) VALUES (%s, %s, %s, 'x')", (agent, f"Анна {agent}", agent))
    session = db.create_session(title="x", agent_id=agent)
    return agent, str(session["id"] if isinstance(session, dict) else session)


def test_drafts(db: Any) -> None:
    agent, talk = _agent_and_talk(db)
    store = CanvasStore(db)
    text = "Цена < 200 000 € & „торг“\n'; DROP TABLE canvas_docs; --"
    first = store.create(title="Имейл", content=text, agent_id=agent, conversation_id=talk)
    second = store.create(title="Обява", content="б", agent_id=agent, conversation_id=talk)
    assert first["version"] == 1 and store.get(first["id"], agent)["content"] == text
    assert store.current(agent, talk)["id"] == second["id"]

    assert store.update(first["id"], content="нов", agent_id=agent, expected=1)["version"] == 2
    with pytest.raises(CanvasConflict):
        store.update(first["id"], content="закъснял", agent_id=agent, expected=1)
    assert store.get(first["id"])["content"] == "нов"
    assert [row["id"] for row in store.list(agent)] == [first["id"], second["id"]]  # последно промененото е първо

    assert store.restore(first["id"], 1, agent)["content"] == text
    assert [(row["version"], row["content"]) for row in store.versions(first["id"], agent)] == [(3, text), (2, "нов"), (1, text)]
    assert store.list(OTHER) == [] and store.get(first["id"], OTHER) is None and not store.delete(first["id"], OTHER)
    assert store.delete(first["id"], agent) and store.versions(first["id"]) == [] and not store.delete(first["id"], agent)


def test_old_draft_is_imported_once(db: Any) -> None:
    doc = {
        "id": str(uuid4()), "agent_id": None, "conversation_id": OTHER, "title": "Стара", "kind": "markdown", "content": "б", "version": 2,
        "created_at": "2026-07-01T10:00:00+00:00", "updated_at": "2026-07-02T10:00:00+00:00",
    }
    versions = [{"version": number, "content": content, "created_at": doc["created_at"]} for number, content in ((1, "а"), (2, "б"))]
    assert db.import_canvas(doc, versions) is True and db.import_canvas(doc, versions) is False
    store = CanvasStore(db)
    kept = store.get(doc["id"])
    assert kept["conversation_id"] is None and kept["updated_at"].startswith("2026-07-02")  # разговорът вече го няма
    assert [row["content"] for row in store.versions(doc["id"])] == ["б", "а"]


def test_web_apps(db: Any) -> None:
    agent, talk = _agent_and_talk(db)
    store = WebAppStore(db)
    spec = {"title": "Задачи", "html": "<p>едно</p>", "css": "p{}", "js": "let a='б'"}
    first = store.save(spec, "направи", agent, talk)
    second = store.save({**spec, "html": "<p>две</p>"}, "промени", agent, talk, app_id=first["app_id"])
    assert (first["version"], second["version"], second["app_id"]) == (1, 2, first["app_id"])
    app = store.current(agent, talk)
    assert store.spec(app)["html"] == "<p>две</p>" and store.spec(app, 1)["html"] == "<p>едно</p>" and store.spec(app, 7) is None
    assert store.restore(app, 1)["version"] == 3
    assert [row["request"] for row in store.versions(app)] == ["Върната версия 1", "промени", "направи"]
    assert store.find(first["app_id"], OTHER) is None and store.list(OTHER) == [] and not store.delete(first["app_id"], OTHER)
    assert store.delete(first["app_id"], agent) and store.versions(app) == [] and store.find(first["app_id"]) is None


def test_filled_forms(db: Any) -> None:
    agent, talk = _agent_and_talk(db)
    store = FormStore(db)
    form = {"title": "Запитване", "fields": [{"label": "Име", "required": True}, {"label": "Бюджет", "kind": "number"}]}
    first = store.save(form, {"f1": "Иван", "f2": "210 000"}, agent, talk)
    second = store.save(form, {"f1": "Мария"}, agent, talk)
    assert first["answers"] == [{"label": "Име", "value": "Иван"}, {"label": "Бюджет", "value": "210 000"}]
    assert [row["id"] for row in store.list(agent, first["form_key"])] == [second["id"], first["id"]]
    assert store.list(agent, "друга") == [] and store.list(OTHER) == []
    assert store.delete(first["id"]) and store.find(first["id"]) is None and not store.delete(first["id"])


def test_what_belongs_to_a_deleted_agent_goes_with_it(real: Database) -> None:
    agent, talk = _agent_and_talk(real)
    draft = CanvasStore(real).create(title="x", agent_id=agent, conversation_id=talk)
    app = WebAppStore(real).save({"title": "x", "html": "<p>x</p>", "css": "", "js": ""}, "", agent, talk)
    entry = FormStore(real).save({"title": "x", "fields": ["Име"]}, {"f1": "а"}, agent, talk)
    with real.pool.connection() as conn:
        conn.execute("DELETE FROM agents WHERE id = %s", (agent,))
        left = conn.execute("SELECT (SELECT count(*) FROM canvas_versions WHERE document_id = %s) + (SELECT count(*) FROM web_app_versions WHERE app_id = %s) AS n", (draft["id"], app["app_id"])).fetchone()
    assert left["n"] == 0 and CanvasStore(real).get(draft["id"]) is None and FormStore(real).find(entry["id"]) is None
