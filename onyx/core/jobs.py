"""Long translations and transcriptions that go on after the answer: one at a time, saved, and they step aside for the chat.

A job is a row in Postgres. A restart of the server puts the started one back in the queue; a translation then takes
its finished pieces from the disk and goes on from there. At the end the agent's person gets a notification and a
message in the same conversation.
"""

from __future__ import annotations

import asyncio
import json
import logging
import threading
import time
from collections.abc import Awaitable, Callable
from contextlib import suppress
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from core import progress

log = logging.getLogger("onyx.jobs")

KINDS = ("transcribe", "translate")
WAITING = ("queued", "running")
MAX_WAITING = 10
# Дотук работата на заден план отстъпва на чата; иначе при непрекъснат разговор тя никога не би свършила.
MAX_STEP_ASIDE_SECONDS = 180
RETRY_SECONDS = 5
_COLUMNS = "id, agent_id, session_id, kind, status, title, arguments, progress, result, error, created_at, started_at, finished_at"


class JobError(RuntimeError):
    pass


def _now() -> datetime:
    return datetime.now(timezone.utc)


class JobStore:
    """Rows of language_jobs. Every read by a person is for one agent. Tests without Postgres keep them in memory."""

    def __init__(self, db: Any | None = None) -> None:
        self.db = db
        self._rows: dict[str, dict[str, Any]] = {}

    def _query(self, sql: str, values: tuple[Any, ...]) -> list[dict[str, Any]]:
        with self.db.pool.connection() as conn:
            cursor = conn.execute(sql, values)
            return [_row(dict(row)) for row in cursor.fetchall()] if cursor.description else []

    @property
    def _use_db(self) -> bool:
        return getattr(self.db, "pool", None) is not None

    def create(self, kind: str, title: str, arguments: dict[str, Any], agent_id: str | None, session_id: str | None) -> dict[str, Any]:
        if self._use_db:
            return self._query(
                f"INSERT INTO language_jobs (kind, title, arguments, agent_id, session_id) VALUES (%s, %s, %s::jsonb, %s, %s) RETURNING {_COLUMNS}",
                (kind, title, json.dumps(arguments, ensure_ascii=False), agent_id, session_id),
            )[0]
        row = {
            "id": str(uuid4()), "kind": kind, "status": "queued", "title": title, "arguments": dict(arguments), "agent_id": agent_id,
            "session_id": session_id, "progress": "", "result": None, "error": None, "created_at": _now(), "started_at": None, "finished_at": None,
        }  # fmt: skip
        self._rows[row["id"]] = row
        return dict(row)

    def get(self, job_id: str, agent_id: str | None) -> dict[str, Any] | None:
        if not is_id(job_id):
            return None
        if self._use_db:
            rows = self._query(
                f"SELECT {_COLUMNS} FROM language_jobs WHERE id = %s AND agent_id IS NOT DISTINCT FROM %s", (str(job_id), agent_id)
            )
            return rows[0] if rows else None
        row = self._rows.get(str(job_id))
        return dict(row) if row and row["agent_id"] == agent_id else None

    def list(self, agent_id: str | None, limit: int = 20) -> list[dict[str, Any]]:
        if self._use_db:
            return self._query(
                f"SELECT {_COLUMNS} FROM language_jobs WHERE agent_id IS NOT DISTINCT FROM %s ORDER BY created_at DESC LIMIT %s",
                (agent_id, limit),
            )
        rows = [dict(row) for row in self._rows.values() if row["agent_id"] == agent_id]
        return sorted(rows, key=lambda row: row["created_at"], reverse=True)[:limit]

    def next(self) -> dict[str, Any] | None:
        """The oldest waiting job of any agent, for the runner only."""
        if self._use_db:
            rows = self._query(f"SELECT {_COLUMNS} FROM language_jobs WHERE status = 'queued' ORDER BY created_at LIMIT 1", ())
            return rows[0] if rows else None
        waiting = [row for row in self._rows.values() if row["status"] == "queued"]
        return dict(min(waiting, key=lambda row: row["created_at"])) if waiting else None

    def count_waiting(self, agent_id: str | None) -> int:
        return sum(row["status"] in WAITING for row in self.list(agent_id, 50))

    def update(self, job_id: str, **values: Any) -> None:
        if self._use_db:
            names = ", ".join(f"{name} = %s{'::jsonb' if name == 'result' else ''}" for name in values)
            given = [json.dumps(value, ensure_ascii=False, default=str) if name == "result" else value for name, value in values.items()]
            self._query(f"UPDATE language_jobs SET {names} WHERE id = %s", (*given, str(job_id)))
        elif str(job_id) in self._rows:
            self._rows[str(job_id)].update(values)

    def requeue(self) -> int:
        """Jobs the last stop of the server cut in the middle."""
        if self._use_db:
            return len(self._query("UPDATE language_jobs SET status = 'queued' WHERE status = 'running' RETURNING id", ()))
        cut = [row for row in self._rows.values() if row["status"] == "running"]
        for row in cut:
            row["status"] = "queued"
        return len(cut)


def is_id(value: Any) -> bool:
    """An id from an address in the browser may be anything; Postgres answers a broken one with an error."""
    try:
        UUID(str(value))
    except ValueError:
        return False
    return True


def _row(row: dict[str, Any]) -> dict[str, Any]:
    return {key: str(value) if key in {"id", "agent_id", "session_id"} and value is not None else value for key, value in row.items()}


def public_job(row: dict[str, Any]) -> dict[str, Any]:
    """What the Studio shows: no arguments and no addresses on the server."""
    result = row.get("result") or {}
    return {
        "id": row["id"],
        "kind": row["kind"],
        "status": row["status"],
        "title": row["title"],
        "progress": row["progress"],
        "error": row["error"],
        "file": result.get("file"),
        "file_kind": result.get("kind"),
        "warning": result.get("warning") or "",
        "text": str(result.get("text") or "")[:4000],
        "duration": result.get("duration"),
        "created_at": row["created_at"],
        "finished_at": row["finished_at"],
    }


@dataclass
class Running:
    job: dict[str, Any]
    task: asyncio.Task[Any]
    stop: threading.Event


Handler = Callable[[dict[str, Any], threading.Event], Awaitable[dict[str, Any]]]


class JobRunner:
    def __init__(self, store: JobStore, busy: Callable[[], bool] = lambda: False, finished: Callable[[dict[str, Any]], None] | None = None) -> None:
        self.store = store
        self.busy = busy
        self.finished = finished or (lambda _job: None)
        self.handlers: dict[str, Handler] = {}
        self._running: Running | None = None
        self._loop: asyncio.Task[None] | None = None
        self._wake = asyncio.Event()

    def start(self) -> None:
        """At the start of the server: what was cut goes on."""
        with suppress(Exception):
            if self.store.requeue():
                log.info("прекъснатата работа на заден план продължава")
        self._go()

    def submit(self, kind: str, title: str, arguments: dict[str, Any], agent_id: str | None, session_id: str | None) -> dict[str, Any]:
        if self.store.count_waiting(agent_id) >= MAX_WAITING:
            raise JobError(f"вече чакат {MAX_WAITING} дълги задачи. Изчакай някоя да свърши или спри ненужните")
        job = self.store.create(kind, title, arguments, agent_id, session_id)
        self._go()
        return job

    def cancel(self, job_id: str, agent_id: str | None) -> dict[str, Any] | None:
        job = self.store.get(job_id, agent_id)
        if job is None or job["status"] not in WAITING:
            return job
        self.store.update(job["id"], status="cancelled", progress="", finished_at=_now())
        if self._running and self._running.job["id"] == job["id"]:
            self._running.stop.set()
            self._running.task.cancel()
        return self.store.get(job_id, agent_id)

    async def step_aside(self) -> None:
        """Between two pieces: while a person waits for an answer in the chat, the processor is his."""
        until = time.monotonic() + MAX_STEP_ASIDE_SECONDS
        while self.busy() and time.monotonic() < until:
            await asyncio.sleep(1)

    async def close(self) -> None:
        if self._running:
            self._running.stop.set()
        if self._loop:
            self._loop.cancel()
            with suppress(asyncio.CancelledError):
                await self._loop
            self._loop = None

    def _go(self) -> None:
        self._wake.set()
        if self._loop is None or self._loop.done():
            self._loop = asyncio.create_task(self._work())

    async def _work(self) -> None:
        while True:
            self._wake.clear()
            try:
                job = await asyncio.to_thread(self.store.next)
            except Exception:  # noqa: BLE001 - базата може да се рестартира, а опашката трябва да продължи след нея
                log.exception("опашката не се прочете")
                await asyncio.sleep(RETRY_SECONDS)
                continue
            if job is None:
                await self._wake.wait()
                continue
            await self._one(job)

    async def _one(self, job: dict[str, Any]) -> None:
        stop = threading.Event()
        self.store.update(job["id"], status="running", started_at=_now(), progress="Започвам", error=None)

        async def run() -> dict[str, Any]:
            progress.listen(lambda text: self.store.update(job["id"], progress=text))
            await self.step_aside()
            return await self.handlers[job["kind"]](job, stop)

        task = asyncio.create_task(run())
        self._running = Running(job, task, stop)
        try:
            await asyncio.wait({task})
        except asyncio.CancelledError:
            # Сървърът спира: редът остава „running“ и след пускането работата продължава.
            stop.set()
            task.cancel()
            raise
        finally:
            self._running = None
        if task.cancelled():
            return
        error = task.exception()
        current = self.store.get(job["id"], job["agent_id"])
        if current is None or current["status"] == "cancelled":
            return
        if error is None:
            self.store.update(job["id"], status="done", result=task.result(), progress="", finished_at=_now())
        else:
            log.warning("работата „%s“ не успя", job["title"], exc_info=error)
            self.store.update(job["id"], status="failed", error=plain_error(error), progress="", finished_at=_now())
        try:
            self.finished(self.store.get(job["id"], job["agent_id"]) or job)
        except Exception:  # noqa: BLE001 - готовият файл не бива да се губи заради известието
            log.exception("известието за готовата работа не се записа")


def plain_error(error: BaseException) -> str:
    """Errors of this product are written in Bulgarian for the person. Everything else is only for the log."""
    text = str(error).strip()
    return text if any("а" <= letter <= "я" for letter in text.lower()) else "нещо се обърка на сървъра. Опитай пак"
