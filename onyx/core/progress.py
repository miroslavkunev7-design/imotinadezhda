"""A long local job: what it says while it works, how much time it has, and whether the person stopped it.

The chat, a slash command and the API start the same tools. Who listens and for how long travels in context variables,
which asyncio copies into tasks and threads, so no tool needs an extra argument for it.
"""

from __future__ import annotations

import asyncio
import threading
import time
from collections.abc import Callable
from contextvars import ContextVar
from typing import Any


class JobStopped(RuntimeError):
    """The person pressed stop or closed the request. Nobody is waiting for the result."""


class Job:
    """The time budget of one job and its stop sign. Without seconds it has no limit."""

    def __init__(self, seconds: float | None = None) -> None:
        self.deadline = None if seconds is None else time.monotonic() + seconds
        self.stopped = threading.Event()

    def left(self, most: float = 3600.0) -> float:
        """Seconds until the deadline, never more than ``most`` and never below zero."""
        return most if self.deadline is None else max(0.0, min(most, self.deadline - time.monotonic()))

    def check(self) -> None:
        if self.stopped.is_set():
            raise JobStopped("спряно")


class _Listener:
    def __init__(self, emit: Callable[[dict[str, Any]], None]) -> None:
        self._emit = emit
        self._loop = asyncio.get_running_loop()
        self.text = ""

    def say(self, text: str) -> None:
        self.text = text
        # Инструментите работят в нишка, а опашката на чата е на цикъла.
        self._loop.call_soon_threadsafe(self._emit, {"status": text})


_JOB: ContextVar[Job | None] = ContextVar("onyx_job", default=None)
_LISTENER: ContextVar[_Listener | None] = ContextVar("onyx_listener", default=None)
# Колко труд е избрал човекът за разговора: 1 бързо, 2 обичайно, 3 внимателно.
_EFFORT: ContextVar[int] = ContextVar("onyx_effort", default=2)
_EFFORTS = {"fast": 1, "basic": 1, "deep": 3, "ultra": 3, "ultracode": 3}


def listen(emit: Callable[[dict[str, Any]], None], depth: str | None = None) -> None:
    """From here on the jobs started by this task tell the chat how far they are and know the chosen effort."""
    _LISTENER.set(_Listener(emit))
    _EFFORT.set(_EFFORTS.get(str(depth or "").strip().lower(), 2))


def effort() -> int:
    return _EFFORT.get()


def say(text: str) -> None:
    listener = _LISTENER.get()
    if listener is not None and not current_job().stopped.is_set():
        listener.say(text)


def spoken(otherwise: str) -> str:
    """The last words of the job that is running, for the regular sign of life of the chat."""
    listener = _LISTENER.get()
    return (listener.text if listener else "") or otherwise


def current_job() -> Job:
    return _JOB.get() or Job()


async def in_thread(seconds: float | None, work: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
    """Run blocking work in a thread with a budget. When the waiting ends early, the work is told to stop too."""
    job = Job(seconds)
    token = _JOB.set(job)
    try:
        return await asyncio.to_thread(work, *args, **kwargs)
    except asyncio.CancelledError:
        job.stopped.set()
        raise
    finally:
        _JOB.reset(token)
        listener = _LISTENER.get()
        if listener is not None:
            listener.text = ""
