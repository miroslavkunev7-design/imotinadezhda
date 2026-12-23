"""The folder for new files: notices a file, waits until it is whole and reads what a routine needs from it."""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from core.config import Settings

log = logging.getLogger("onyx.automation")

QUIET_SECONDS = 1.0
WAIT_SECONDS = 600.0
TEXT_CHARS = 6000
_TEMPORARY = (".part", ".partial", ".tmp", ".crdownload", ".download", ".swp", ".filepart")
_TEXT_TYPES = {".txt", ".md", ".json", ".xml", ".html", ".htm", ".log", ".yaml", ".yml", ".eml", ".ics", ".srt"}


def is_ready_name(path: Path) -> bool:
    """Programs first write under a temporary name and rename the file when it is whole."""
    return not path.name.startswith((".", "~")) and not path.name.lower().endswith(_TEMPORARY)


def wait_until_whole(path: Path, quiet: float = QUIET_SECONDS, limit: float = WAIT_SECONDS) -> bool:
    """True once nobody writes to the file any more. A large copy may take minutes, so this runs in a thread."""
    deadline, last, since = time.monotonic() + limit, None, time.monotonic()
    while time.monotonic() < deadline:
        try:
            stat = path.stat()
        except OSError:
            return False
        now = (stat.st_size, stat.st_mtime_ns)
        if now != last:
            last, since = now, time.monotonic()
        elif time.monotonic() - since >= quiet:
            return True
        time.sleep(min(0.25, quiet / 2))
    return False


def describe_file(settings: Settings, path: Path) -> dict[str, Any]:
    """What a routine gets about a new file. The path is the one the agent's own tools understand."""
    root = settings.onyx_workspace_dir.resolve()
    target = path.resolve()
    name = str(target.relative_to(root)) if target.is_relative_to(root) else target.name
    row: dict[str, Any] = {"file": name, "bytes": target.stat().st_size}
    try:
        text = _text_of(settings, target)
    except Exception:  # noqa: BLE001 - повреден или заключен файл: рутината пак трябва да научи за него
        log.exception("новият файл %s не може да се прочете", target)
        return {**row, "note": "файлът не може да се прочете: повреден е, заключен е или е в непознат формат"}
    if not text.strip():
        return {**row, "note": "във файла няма текст, който да се прочете направо"}
    if len(text) > TEXT_CHARS:
        row["note"] = f"показани са първите {TEXT_CHARS} от {len(text)} знака"
    return {**row, "text": text[:TEXT_CHARS]}


def _text_of(settings: Settings, path: Path) -> str:
    from core.tools.documents import read_document

    suffix = path.suffix.lower()
    if suffix in _TEXT_TYPES:
        raw = path.read_bytes()[: TEXT_CHARS * 8]
        try:
            return raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            return raw.decode("cp1251", errors="replace")
    if suffix not in {".csv", ".xlsx", ".pdf", ".docx"}:
        return ""
    # Папката може да е извън тази на агента, а четенето е само на този един файл.
    found = read_document(settings.model_copy(update={"onyx_workspace_dir": path.parent}), path.name)
    if "text" in found:
        return str(found["text"])
    tables = found["sheets"] if "sheets" in found else {"": found.get("rows") or []}
    lines = []
    for title, rows in tables.items():
        lines += [f"[{title}]"] if title and len(tables) > 1 else []
        lines += ["; ".join("" if cell is None else str(cell) for cell in row) for row in rows]
    return "\n".join(lines)


class InboxWatch:
    """Tells which file has arrived in which folder. One file gives one call, however many events the system sends."""

    def __init__(self, arrived: Callable[[Path, Path], None]) -> None:
        self.arrived = arrived
        self._observer: Any = None
        self._folders: set[Path] = set()
        self._lock = threading.Lock()

    @property
    def folders(self) -> set[Path]:
        return set(self._folders)

    def follow(self, folder: Path) -> None:
        from watchdog.events import FileSystemEventHandler
        from watchdog.observers import Observer

        folder = folder.resolve()
        with self._lock:
            if folder in self._folders:
                return
            folder.mkdir(parents=True, exist_ok=True)
            watch = self

            class Handler(FileSystemEventHandler):
                def on_created(self, event: Any) -> None:
                    watch._tell(folder, event.src_path, event.is_directory)

                def on_moved(self, event: Any) -> None:
                    watch._tell(folder, event.dest_path, event.is_directory)

            if self._observer is None:
                self._observer = Observer()
                self._observer.start()
            self._observer.schedule(Handler(), str(folder), recursive=False)
            self._folders.add(folder)

    def stop(self) -> None:
        with self._lock:
            observer, self._observer = self._observer, None
            self._folders.clear()
        if observer is not None:
            observer.stop()
            observer.join(timeout=2)

    def _tell(self, folder: Path, name: str, is_directory: bool) -> None:
        path = Path(name)
        if not is_directory and path.parent == folder and is_ready_name(path):
            self.arrived(folder, path)
