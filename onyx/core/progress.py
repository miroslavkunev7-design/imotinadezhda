"""How far a long piece of work has come, told to whoever is waiting for it.

A tool says `report("Превеждам част 2 от 5")` and does not know who listens: the chat shows it as the status of the
turn, a background job writes it in its row, and without a listener nothing happens. The listener travels with the
context, so it also reaches code that runs in a thread or in a task started from here.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from contextvars import ContextVar


class Progress:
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
            # От нишка: опашката на разговора се пълни само от своя цикъл.
            self._loop.call_soon_threadsafe(self._tell, text)


_current: ContextVar[Progress | None] = ContextVar("onyx_progress", default=None)


def listen(tell: Callable[[str], None], write: Callable[[str], None] | None = None) -> Progress:
    """From here on the reports of this task, and of everything it starts, go to `tell`.

    `write` gets finished pieces of the answer itself, so that a long translation is read while the rest is made.
    """
    progress = Progress(tell, write)
    _current.set(progress)
    return progress


def report(text: str) -> None:
    """Say where the work is. An empty text means it is over and nothing is to be repeated."""
    progress = _current.get()
    if progress is not None:
        progress.say(text)


def write(text: str) -> None:
    """The next finished piece of a text that is itself the answer. From the loop of the listener only."""
    progress = _current.get()
    if progress is not None and progress.write is not None and text:
        progress.write(text)


def current() -> Progress | None:
    return _current.get()


def latest() -> str:
    progress = _current.get()
    return progress.latest if progress is not None else ""
