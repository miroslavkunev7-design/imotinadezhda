"""Module 7: the rows of long jobs and of the agent's terms, in memory and, when a test database is given, in Postgres.

ONYX_TEST_DATABASE=postgresql://user@host:port/name runs the same assertions over the real SQL and the real migrations.
Give it an empty database that nobody uses: the rows of the test stay in it.
"""

from __future__ import annotations

import asyncio
import os
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import UUID, uuid4

import pytest

from core.glossary import GlossaryError, TermStore
from core.jobs import JobRunner, JobStore

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(params=["memory", "postgres"])
def place(request: pytest.FixtureRequest) -> Any:
    """(db, two agents, a conversation of the first one)"""
    if request.param == "memory":
        yield None, [str(uuid4()), str(uuid4())], str(uuid4())
        return
    address = os.environ.get("ONYX_TEST_DATABASE")
    if not address:
        pytest.skip("няма тестова база: ONYX_TEST_DATABASE")
    from core.db import Database

    db = Database(SimpleNamespace(database_url=address, migrations_dir=ROOT / "core" / "migrations"))  # type: ignore[arg-type]
    db.open()
    try:
        # Два пъти: всяко пускане на сървъра минава през всички миграции.
        assert "019_language_jobs.sql" in db.apply_migrations()
        db.apply_migrations()
        with db.pool.connection() as conn:
            agents = [
                str(conn.execute("INSERT INTO agents (name, slug, system_prompt) VALUES (%s, %s, %s) RETURNING id", (name, f"t-{uuid4()}", "Агент")).fetchone()["id"])
                for name in ("Първи", "Втори")
            ]
        yield db, agents, str(db.create_session("Превод", agent_id=agents[0])["id"])
    finally:
        db.close()


def test_jobs_of_one_agent_are_not_seen_by_another(place: Any) -> None:
    db, (first, second), session = place
    store = JobStore(db)
    job = store.create("translate", "Превод на „договор.pdf“", {"path": "uploads/договор.pdf", "target": "bg"}, first, session)
    assert store.get(job["id"], first)["arguments"]["path"] == "uploads/договор.pdf"  # type: ignore[index]
    assert store.get(job["id"], first)["session_id"] == session  # type: ignore[index]
    assert store.get(job["id"], second) is None and store.get(job["id"], None) is None
    assert store.list(second) == [] and [row["id"] for row in store.list(first)] == [job["id"]]
    assert store.count_waiting(first) == 1
    # Непознат или развален номер е „няма такава задача“, а не грешка на сървъра.
    assert store.get(str(uuid4()), first) is None and store.get("не-е-номер", first) is None
    store.update(job["id"], status="cancelled")


def test_a_job_goes_through_its_life_and_a_restart_puts_it_back(place: Any) -> None:
    db, (first, _second), session = place
    store = JobStore(db)
    job = store.create("transcribe", "Препис", {"path": "a.m4a"}, first, session)
    store.update(job["id"], status="running", started_at=datetime.now(timezone.utc), progress="Преписвам, минута 2 от 9")
    assert store.next() is None and store.requeue() == 1
    assert store.next()["id"] == job["id"]  # type: ignore[index]
    result = {"file": "outputs/a-препис.docx", "segments": [{"start": 0.5, "text": "Здравей"}]}
    store.update(job["id"], status="done", result=result, progress="", finished_at=datetime.now(timezone.utc))
    done = store.get(job["id"], first)
    assert done["status"] == "done" and done["result"] == result and store.next() is None  # type: ignore[index]


@pytest.mark.asyncio
async def test_the_queue_runs_over_the_store_and_says_when_it_is_done(place: Any) -> None:
    db, (first, _second), session = place
    told: list[dict[str, Any]] = []
    runner = JobRunner(JobStore(db), finished=told.append)

    async def work(job: dict[str, Any], _stop: Any) -> dict[str, Any]:
        if job["arguments"].get("bad"):
            raise RuntimeError("документът е празен")
        return {"file": "outputs/x.pdf"}

    runner.handlers["translate"] = work
    good = runner.submit("translate", "Превод", {}, first, session)
    bad = runner.submit("translate", "Превод", {"bad": True}, first, None)
    for _ in range(300):
        if len(told) == 2:
            break
        await asyncio.sleep(0.01)
    await runner.close()
    assert [(row["id"], row["status"], row["error"]) for row in told] == [(good["id"], "done", None), (bad["id"], "failed", "документът е празен")]


@pytest.mark.asyncio
async def test_the_queue_goes_on_after_the_database_was_away(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("core.jobs.RETRY_SECONDS", 0.01)
    store, failures = JobStore(), [OSError("няма връзка"), OSError("няма връзка")]
    ask = store.next
    monkeypatch.setattr(store, "next", lambda: (_ for _ in ()).throw(failures.pop()) if failures else ask())
    told: list[dict[str, Any]] = []
    runner = JobRunner(store, finished=told.append)

    async def work(_job: dict[str, Any], _stop: Any) -> dict[str, Any]:
        return {"file": "outputs/x.pdf"}

    runner.handlers["translate"] = work
    runner.submit("translate", "Превод", {}, None, None)
    for _ in range(300):
        if told:
            break
        await asyncio.sleep(0.01)
    await runner.close()
    assert told and told[0]["status"] == "done"


def test_terms_belong_to_one_agent_and_are_kept_once(place: Any) -> None:
    db, (first, second), _session = place
    store = TermStore(db)
    row = store.save(first, "немски", "bg", "Kaltmiete", "наем без разходи")
    assert UUID(row["id"]) and store.list(second) == []
    again = store.save(first, "de", "български", "kaltmiete", "чист наем")
    assert again["id"] == row["id"] and [term["target_term"] for term in store.list(first)] == ["чист наем"]
    assert any(term.source == "kaltmiete" and term.target == "чист наем" for term in store.for_pair(first, "de", "bg"))
    assert any(term.source == "чист наем" and term.target == "kaltmiete" for term in store.for_pair(first, "bg", "de"))
    assert not any(term.own for term in store.for_pair(second, "de", "bg"))
    with pytest.raises(GlossaryError):
        store.save(first, "de", "de", "а", "б")
    assert store.delete(second, row["id"]) is False and store.delete(first, "не-е-номер") is False
    assert store.delete(first, row["id"]) is True and store.list(first) == []


def test_a_deleted_conversation_or_agent_leaves_nothing_hanging(place: Any) -> None:
    db, (first, _second), session = place
    if db is None:
        pytest.skip("връзките между таблиците са само в базата")
    store = JobStore(db)
    job = store.create("translate", "Превод", {}, first, session)
    TermStore(db).save(first, "de", "bg", "Garage", "гараж")
    db.delete_session(UUID(session))
    assert store.get(job["id"], first)["session_id"] is None  # type: ignore[index]
    with db.pool.connection() as conn:
        conn.execute("DELETE FROM agents WHERE id = %s", (first,))
    assert store.get(job["id"], first) is None and TermStore(db).list(first) == []
