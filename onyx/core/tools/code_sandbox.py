"""Locked-down Docker containers for code nobody has checked: scripts of the model and the tests of a repository.

A container has no network, no secrets of the server, no rights and one writable folder: a copy made for this run.
It is stopped when its time, its output or its disk space runs out, and also when the person presses Stop.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import shutil
import stat
import subprocess
import threading
import time
import uuid
from collections import deque
from collections.abc import Callable, Iterable
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path
from typing import IO, Any

from core.config import Settings
from core.tools.documents import DocumentError
from core.tools.inputs import workspace_file

log = logging.getLogger("onyx.sandbox")

# Програмата спира сама след толкова секунди вътре; клиентът чака малко повече, за да получи написаното до момента.
RUN_SECONDS = 25
CLIENT_EXTRA_SECONDS = 5
KEEP_OUT = 20_000
KEEP_ERR = 8_000
MAX_STREAM = 5_000_000
MAX_WORK_BYTES = 200_000_000
MAX_WORK_FILES = 5_000
MAX_FILE_BYTES = 64_000_000
MAX_INPUT_BYTES = 100_000_000
MAX_INPUT_FILES = 10
MAX_FILES = 20
RUNS_DAYS = 2
UNPRIVILEGED = 10001
# Езиковият модел работи на същите процесори, затова едновременно вървят най-много две програми.
_SLOTS = threading.BoundedSemaphore(2)
_SLOT_SECONDS = 10
_NAMING = threading.Lock()
_CLIENT_ENV = ("PATH", "HOME", "DOCKER_HOST", "DOCKER_CONFIG", "DOCKER_CONTEXT", "XDG_RUNTIME_DIR")

NOT_RUN = "Изолираната среда за код не работи на сървъра, затова кодът не е пуснат."
NO_IMAGE = "Изолираната среда за код още не е подготвена на сървъра, затова кодът не е пуснат."


class SandboxError(RuntimeError):
    pass


class SandboxUnavailable(SandboxError):
    """The code did not run at all: no Docker here or no image. Never a reason to run it on the host."""


@dataclass(frozen=True)
class Outcome:
    returncode: int
    stdout: str
    stderr: str
    timed_out: bool = False
    note: str = ""


def build_sandbox_command(
    settings: Settings,
    language: str,
    run_dir: Path,
    name: str = "",
) -> list[str]:
    lang = (language or "python").strip().lower()
    if lang not in {"python", "bash"}:
        raise SandboxError("поддържат се само Python и Bash")
    program = ["python", "/work/main.py"] if lang == "python" else ["bash", "/work/main.sh"]
    return container_command(settings, run_dir, program, name=name or f"onyx-run-{run_dir.name}")


def container_command(
    settings: Settings,
    work: Path,
    program: list[str],
    *,
    name: str,
    seconds: int = RUN_SECONDS,
    memory: str = "1g",
    pids: int = 64,
) -> list[str]:
    """The whole `docker run` line. Nothing of the server gets in except the folder of this run."""
    # Файловете после се местят и трият от ядрото: когато то не е root, програмата върви със същия потребител.
    user = os.getuid() or UNPRIVILEGED
    return [
        "docker",
        "run",
        "--rm",
        "--name",
        name,
        # Без това липсващ образ се тегли от публичния регистър, където името може да е на всеки.
        "--pull",
        "never",
        "--init",
        "--network",
        "none",
        "--user",
        f"{user}:{user}",
        "--read-only",
        "--tmpfs",
        "/tmp:rw,nosuid,nodev,size=256m,mode=1777",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--memory",
        memory,
        "--memory-swap",
        memory,
        "--cpus",
        "2",
        "--pids-limit",
        str(pids),
        "--ulimit",
        f"fsize={MAX_FILE_BYTES}",
        "--ulimit",
        "core=0",
        # Изходът стига до ядрото по тръба; без това Docker пази и второ копие на диска без ограничение.
        "--log-driver",
        "none",
        "--env",
        "HOME=/tmp",
        "--env",
        "MPLCONFIGDIR=/tmp",
        "--env",
        "PYTHONDONTWRITEBYTECODE=1",
        "--env",
        "LANG=C.UTF-8",
        "-v",
        f"{work}:/work",
        "-w",
        "/work",
        settings.onyx_sandbox_image,
        "timeout",
        "-k",
        "2",
        str(seconds),
        *program,
    ]


def run_container(
    settings: Settings,
    work: Path,
    program: list[str],
    *,
    seconds: int = RUN_SECONDS,
    memory: str = "1g",
    pids: int = 64,
    runner: Any | None = None,
    stop: threading.Event | None = None,
) -> Outcome:
    """Runs one program over one folder. ``runner(command, timeout=…)`` replaces Docker in the tests."""
    name = f"onyx-run-{uuid.uuid4().hex}"
    command = container_command(settings, work, program, name=name, seconds=seconds, memory=memory, pids=pids)
    timeout = seconds + CLIENT_EXTRA_SECONDS
    if not _SLOTS.acquire(timeout=_SLOT_SECONDS):
        raise SandboxError("Вече вървят две програми. Изчакай ги и опитай пак.")
    try:
        if runner is not None:
            done = runner(command, timeout=timeout)
        else:
            done = _run_docker(command, timeout, name, work, stop or threading.Event())
    except subprocess.TimeoutExpired as exc:
        remove_container(name)
        return Outcome(124, _text(exc.stdout), _text(exc.stderr), True, _late(seconds))
    except FileNotFoundError as exc:
        raise SandboxUnavailable(NOT_RUN) from exc
    finally:
        _SLOTS.release()
    stdout, stderr = _text(done.stdout), _text(done.stderr)
    if done.returncode == 125:
        _raise_unavailable(stderr)
    if done.returncode == 124:
        return Outcome(124, stdout, stderr, True, _late(seconds))
    note = "Паметта не стигна и програмата беше спряна." if done.returncode == 137 else ""
    return Outcome(int(done.returncode), stdout, stderr, False, note)


def run_code_sandbox(
    settings: Settings,
    code: str,
    language: str = "python",
    timeout: int = RUN_SECONDS,
    runner: Any | None = None,
    files: Iterable[str] | None = None,
    stop: threading.Event | None = None,
) -> dict[str, Any]:
    """Runs a script. ``files`` are copied next to it; what it creates goes to the agent's outputs folder."""
    source = code or ""
    if not source.strip():
        raise SandboxError("няма код за пускане")
    lang = (language or "python").strip().lower()
    if lang not in {"python", "bash"}:
        raise SandboxError("поддържат се само Python и Bash")
    run_id = uuid.uuid4().hex
    runs = settings.onyx_workspace_dir / "runs"
    run_dir = runs / run_id
    run_dir.mkdir(parents=True, exist_ok=True)
    clean_runs(runs)
    try:
        # Потребителят в контейнера е друг и трябва да може да пише до скрипта.
        run_dir.chmod(0o777)
        script = "main.py" if lang == "python" else "main.sh"
        (run_dir / script).write_text(source, encoding="utf-8")
        brought = _bring(settings, files or [], run_dir)
        # Моделите пишат ту тук, ту до скрипта; и двете места стигат до човека.
        _folder(run_dir / "output")
        before = _snapshot(run_dir)
        program = ["python" if lang == "python" else "bash", f"/work/{script}"]
        seconds = max(1, min(int(timeout or RUN_SECONDS), RUN_SECONDS))
        outcome = run_container(settings, run_dir, program, seconds=seconds, runner=runner, stop=stop)
        created, left = _collect(settings, run_dir, before)
        notes = [note for note in (outcome.note, left) if note]
        return {
            "run_id": run_id,
            "language": lang,
            "returncode": outcome.returncode,
            "stdout": outcome.stdout[-KEEP_OUT:],
            "stderr": outcome.stderr[-KEEP_ERR:],
            "timed_out": outcome.timed_out,
            "input": brought,
            "files": created,
            "note": " ".join(notes),
        }
    finally:
        shutil.rmtree(run_dir, ignore_errors=True)


def check_in_container(
    settings: Settings,
    code: str,
    language: str,
    runner: Any | None = None,
    stop: threading.Event | None = None,
) -> str | None:
    """Reads Bash or JavaScript without running it: "" when the grammar is right, None for another language."""
    module = re.search(r"(?m)^\s*(?:import\s[\w*{\"']|export\s)", code)
    script, program = {
        "bash": ("main.sh", ["bash", "-n"]),
        "javascript": ("main.mjs" if module else "main.js", ["node", "--check"]),
    }.get(language, ("", []))
    if not script:
        return None
    work = settings.onyx_workspace_dir / "runs" / uuid.uuid4().hex
    work.mkdir(parents=True, exist_ok=True)
    try:
        work.chmod(0o755)
        (work / script).write_text(code, encoding="utf-8")
        outcome = run_container(settings, work, [*program, f"/work/{script}"], seconds=10, pids=128, runner=runner, stop=stop)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return "" if outcome.returncode == 0 else (outcome.stderr or outcome.stdout or outcome.note)[-600:].replace("/work/", "").strip()


async def stoppable(function: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
    """The work in a thread. When the person presses Stop or the time runs out, the container ends with it."""
    stop = threading.Event()
    try:
        return await asyncio.to_thread(function, *args, stop=stop, **kwargs)
    finally:
        stop.set()


def remove_container(name: str) -> None:
    """Ends the container itself. Killing only the client leaves the program running."""
    try:
        subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=10, check=False, env=_client_env())
    except (OSError, subprocess.SubprocessError):
        log.exception("контейнерът %s не можа да се спре", name)


def clean_runs(runs: Path, days: int = RUNS_DAYS) -> None:
    """What a crash left behind. A finished run removes its own folder."""
    limit = time.time() - days * 86400
    with suppress(OSError):
        for item in runs.iterdir():
            if item.is_dir() and not item.is_symlink() and item.stat().st_mtime < limit:
                shutil.rmtree(item, ignore_errors=True)


# --------------------------------------------------------------------------- the container


class _Stream(threading.Thread):
    """Reads one output to its end and keeps only the last part of it."""

    def __init__(self, pipe: IO[bytes], keep: int) -> None:
        super().__init__(daemon=True)
        self._pipe, self._room = pipe, keep
        self._parts: deque[bytes] = deque()
        self._held = 0
        self.total = 0
        self.start()

    def run(self) -> None:
        with suppress(OSError, ValueError):
            while chunk := self._pipe.read1(65536):  # type: ignore[attr-defined]
                self.total += len(chunk)
                self._parts.append(chunk)
                self._held += len(chunk)
                while self._held - len(self._parts[0]) >= self._room:
                    self._held -= len(self._parts.popleft())

    def text(self) -> str:
        self.join(timeout=2)
        return b"".join(self._parts).decode("utf-8", "replace")


def _run_docker(
    command: list[str], timeout: int, name: str, work: Path, stop: threading.Event
) -> subprocess.CompletedProcess[str]:
    # Преди пускането: бързата програма иначе вече е писала, когато се мери началото.
    size, count = _usage(work)
    limits = size + MAX_WORK_BYTES, count + MAX_WORK_FILES
    process = subprocess.Popen(
        command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=_client_env()
    )
    assert process.stdout and process.stderr
    out, err = _Stream(process.stdout, KEEP_OUT * 4), _Stream(process.stderr, KEEP_ERR * 4)
    deadline = time.monotonic() + timeout
    look_at = time.monotonic() + 0.5
    problem = ""
    try:
        while process.poll() is None:
            now = time.monotonic()
            if stop.is_set():
                problem = "Пускането беше спряно."
            elif out.total + err.total > MAX_STREAM:
                problem = "Програмата изписа твърде много текст и беше спряна."
            elif now > look_at:
                size, count = _usage(work)
                # Голям проект се обхожда по-рядко, за да не изяде самата проверка процесора.
                look_at = time.monotonic() + max(0.5, 10 * (time.monotonic() - now))
                if size > limits[0] or count > limits[1]:
                    problem = "Програмата записа твърде много данни и беше спряна."
            if problem:
                raise SandboxError(problem)
            if now > deadline:
                raise subprocess.TimeoutExpired(command, timeout, out.text().encode(), err.text().encode())
            time.sleep(0.05)
    except BaseException:
        remove_container(name)
        process.kill()
        process.wait()
        raise
    return subprocess.CompletedProcess(command, process.returncode, out.text(), err.text())


def _client_env() -> dict[str, str]:
    """Only what the Docker client itself needs, so no password of the server is even near the code."""
    return {key: os.environ[key] for key in _CLIENT_ENV if key in os.environ}


def _raise_unavailable(stderr: str) -> None:
    """125 is Docker itself failing. The same code from the program comes without Docker's own line."""
    text = stderr.lower()
    if "unable to find image" in text or "no such image" in text:
        raise SandboxUnavailable(NO_IMAGE)
    if re.search(r"(?m)^docker: |docker daemon|docker api", text):
        log.error("docker: %s", stderr[-500:])
        raise SandboxUnavailable(NOT_RUN)


def _late(seconds: int) -> str:
    return f"Програмата не свърши за {seconds} секунди и беше спряна."


def _text(value: Any) -> str:
    return value.decode("utf-8", "replace") if isinstance(value, bytes) else str(value or "")


# --------------------------------------------------------------------------- files in and out


def _bring(settings: Settings, files: Iterable[str], run_dir: Path) -> list[str]:
    """Copies of the person's files: input/<name>, and also at the path the person and the model know them by."""
    root = settings.onyx_workspace_dir.resolve()
    names = list(dict.fromkeys(str(item) for item in files if str(item or "").strip()))
    if len(names) > MAX_INPUT_FILES:
        raise SandboxError(f"наведнъж се подават най-много {MAX_INPUT_FILES} файла")
    try:
        sources = [workspace_file(settings, name) for name in names]
    except DocumentError as exc:
        raise SandboxError(str(exc)) from exc
    if sum(source.stat().st_size for source in sources) > MAX_INPUT_BYTES:
        raise SandboxError("файловете са твърде големи за изолираната среда")
    brought: list[str] = []
    for source in sources:
        copy = _free_name(_folder(run_dir / "input"), source.name)
        shutil.copyfile(source, copy)
        copy.chmod(0o666)
        same = run_dir / source.relative_to(root)
        if not same.exists():
            _folder(same.parent, run_dir)
            shutil.copyfile(source, same)
            same.chmod(0o666)
        brought.append(f"input/{copy.name}")
    return brought


def _folder(path: Path, top: Path | None = None) -> Path:
    """The folder with write access for the other user in the container, together with the ones above it."""
    path.mkdir(parents=True, exist_ok=True)
    while top is not None and path != top and top in path.parents:
        path.chmod(0o777)
        path = path.parent
    if top is None:
        path.chmod(0o777)
    return path


def _files(folder: Path) -> Iterable[tuple[Path, os.stat_result]]:
    """Ordinary files only: a link made by the code could point at the files of the server."""
    for base, folders, names in os.walk(folder, followlinks=False):
        folders[:] = [name for name in folders if name != "__pycache__" and not name.startswith(".")]
        for name in names:
            path = Path(base) / name
            with suppress(OSError):
                info = path.lstat()
                if stat.S_ISREG(info.st_mode):
                    yield path, info


def _usage(folder: Path) -> tuple[int, int]:
    size = count = 0
    for base, _folders, names in os.walk(folder, followlinks=False):
        for name in names:
            with suppress(OSError):
                size += os.lstat(os.path.join(base, name)).st_blocks * 512
            count += 1
    return size, count


def _snapshot(folder: Path) -> dict[Path, tuple[int, int]]:
    return {path: (info.st_size, info.st_mtime_ns) for path, info in _files(folder)}


def _collect(settings: Settings, run_dir: Path, before: dict[Path, tuple[int, int]]) -> tuple[list[dict[str, Any]], str]:
    """The new files, moved to outputs/, where the person finds them later too."""
    root = settings.onyx_workspace_dir.resolve()
    fresh = sorted(
        path
        for path, info in _files(run_dir)
        if not path.name.startswith(".") and before.get(path) != (info.st_size, info.st_mtime_ns)
    )
    outputs = root / "outputs"
    outputs.mkdir(parents=True, exist_ok=True)
    created = []
    for path in fresh[:MAX_FILES]:
        with _NAMING:
            target = _free_name(outputs, re.sub(r"[\x00-\x1f\x7f]", "", path.name)[-120:] or "файл")
            shutil.move(path, target)
        target.chmod(0o644)
        created.append({"path": str(target.relative_to(root)), "name": target.name, "bytes": target.stat().st_size})
    left = f"Програмата създаде {len(fresh)} файла, запазени са първите {MAX_FILES}." if len(fresh) > MAX_FILES else ""
    return created, left


def _free_name(folder: Path, name: str) -> Path:
    target, number = folder / name, 2
    while target.exists() or target.is_symlink():
        target = folder / f"{Path(name).stem}-{number}{Path(name).suffix}"
        number += 1
    return target
