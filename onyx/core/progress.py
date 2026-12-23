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

from core import effort as levels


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


class Progress:
    """Who hears how far the work is. ``write``, when there is one, gets finished pieces of the answer itself."""

    def __init__(self, tell: Callable[[str], None], write: Callable[[str], None] | None = None) -> None:
        self._tell = tell
        self.write = write
        self._loop = asyncio.get_running_loop()
        self.latest = ""

    def say(self, text: str) -> None:
        self.latest = text
        if not text:
            return
        try:
            here = asyncio.get_running_loop() is self._loop
        except RuntimeError:
            here = False
        if here:
            self._tell(text)
        else:
            # Инструментите работят в нишка, а опашката на чата е на цикъла.
            self._loop.call_soon_threadsafe(self._tell, text)


_JOB: ContextVar[Job | None] = ContextVar("onyx_job", default=None)
_LISTENER: ContextVar[Progress | None] = ContextVar("onyx_listener", default=None)


def listen(tell: Callable[[str], None], write: Callable[[str], None] | None = None) -> Progress:
    """From here on the reports of this task, and of everything it starts, go to ``tell``."""
    progress = Progress(tell, write)
    _LISTENER.set(progress)
    return progress


def current() -> Progress | None:
    return _LISTENER.get()


def effort() -> int:
    """How much work the chosen level gives to a picture or a clip: 1 fast, 2 normal, 3 careful."""
    return levels.current().image


def say(text: str) -> None:
    listener = _LISTENER.get()
    if listener is not None and not current_job().stopped.is_set():
        listener.say(text)


# Празният текст значи, че работата е свършила и няма какво да се повтаря.
report = say


def write(text: str) -> None:
    """The next finished piece of a text that is itself the answer. From the loop of the listener only."""
    listener = _LISTENER.get()
    if listener is not None and listener.write is not None and text:
        listener.write(text)


def latest() -> str:
    """The last words of the job that is running."""
    listener = _LISTENER.get()
    return listener.latest if listener else ""


def spoken(otherwise: str) -> str:
    """The last words of the job that is running, for the regular sign of life of the chat."""
    return latest() or otherwise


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
            listener.latest = ""
