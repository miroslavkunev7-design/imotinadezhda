"""The tests of a repository, run only in the locked container over a copy without its history and secrets.

Nothing of a repository ever runs on the server itself: without the container the person hears that the tests did not run.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import threading
import time
import uuid
from contextlib import suppress
from pathlib import Path
from typing import Any

from core.config import Settings
from core.tools.code_sandbox import Outcome, SandboxError, SandboxUnavailable, clean_runs, run_container
from core.tools.code_text import missing_package
from core.tools.codex_git import CodexError
from core.tools.inputs import is_secret

MAX_COPY_BYTES = 200_000_000
MAX_COPY_FILES = 20_000
MAX_OUTPUT = 20_000
DEFAULT_SECONDS = 60
MAX_SECONDS = 180
ALL_SECONDS = 240
LABELS = {
    "pytest": "Тестове на Python",
    "npm test": "Тестове на JavaScript",
    "tsc": "Проверка на типовете",
    "npm run build": "Сглобяване",
}
SUITES = {
    "auto": set(LABELS),
    "test": {"pytest", "npm test"},
    "tests": {"pytest", "npm test"},
    "pytest": {"pytest"},
    "npm": {"npm test"},
    "tsc": {"tsc"},
    "typecheck": {"tsc"},
    "build": {"npm run build"},
}
NOT_RUN = "Изолираната среда за тестове не работи на сървъра, затова тестовете не са пуснати."
_NO_PROGRAM = re.compile(r"failed to run command|executable file not found|: not found$|command not found", re.IGNORECASE | re.MULTILINE)
_PROBLEM = re.compile(r"FAILED|ERROR|Error:|Error\b.*:|^E\s+|npm ERR|error TS|^not ok", re.MULTILINE)


def run_in_container(
    settings: Settings,
    repo: Path,
    suite: str = "auto",
    timeout: Any = DEFAULT_SECONDS,
    runner: Any | None = None,
    stop: threading.Event | None = None,
) -> dict[str, Any]:
    jobs = find_jobs(repo, suite)
    seconds = max(5, min(int(timeout or DEFAULT_SECONDS), MAX_SECONDS))
    deadline = time.monotonic() + ALL_SECONDS
    runs = settings.onyx_workspace_dir / "runs"
    copy = runs / uuid.uuid4().hex
    copy.mkdir(parents=True, exist_ok=True)
    clean_runs(runs)
    results, logs = [], []
    try:
        _copy(repo, copy)
        for name, program in jobs:
            left = int(deadline - time.monotonic())
            if left < 5:
                results.append({"name": LABELS[name], "passed": False, "timed_out": True, "summary": f"{LABELS[name]}: не остана време", "errors": []})
                continue
            outcome = run_container(settings, copy, program, seconds=min(seconds, left), memory="2g", pids=256, runner=runner, stop=stop)
            results.append(_report(name, outcome))
            logs.append(f"## {LABELS[name]}\n{outcome.stdout}\n{outcome.stderr}".strip())
    except SandboxUnavailable as exc:
        raise CodexError(NOT_RUN) from exc
    except SandboxError as exc:
        raise CodexError(str(exc)) from exc
    finally:
        shutil.rmtree(copy, ignore_errors=True)
    return {
        "repo": repo.name,
        "passed": all(item["passed"] for item in results),
        "summary": "; ".join(item["summary"] for item in results),
        "results": results,
        "log": "\n\n".join(logs)[-MAX_OUTPUT:],
        "errors": [line for item in results for line in item["errors"]][:40],
    }


def find_jobs(repo: Path, suite: str) -> list[tuple[str, list[str]]]:
    wanted = SUITES.get((suite or "auto").strip().lower())
    if wanted is None:
        raise CodexError(f"непозната проверка „{suite}“. Има: тестове (test), типове (tsc) и сглобяване (build)")
    scripts = _scripts(repo)
    jobs: list[tuple[str, list[str]]] = []
    if "pytest" in wanted and (suite == "pytest" or _has_python_tests(repo)):
        jobs.append(("pytest", ["python", "-m", "pytest", "-q", "-p", "no:cacheprovider"]))
    if "npm test" in wanted and "test" in scripts:
        jobs.append(("npm test", ["npm", "test", "--silent"]))
    if "tsc" in wanted and (repo / "tsconfig.json").is_file():
        # Само вече инсталиран компилатор. npx би изтеглил и пуснал чужд пакет.
        local = os.path.lexists(repo / "node_modules" / ".bin" / "tsc")
        jobs.append(("tsc", ["node_modules/.bin/tsc" if local else "tsc", "--noEmit"]))
    if "npm run build" in wanted and "build" in scripts:
        jobs.append(("npm run build", ["npm", "run", "build", "--silent"]))
    if not jobs:
        raise CodexError("в този проект няма намерени тестове или проверки")
    return jobs


def _has_python_tests(repo: Path) -> bool:
    for base, folders, names in os.walk(repo):
        folders[:] = [name for name in folders if name not in {".git", "node_modules", ".venv", "venv", "__pycache__"}]
        if any(re.fullmatch(r"test_.*\.py|.*_test\.py", name) for name in names):
            return True
        if len(Path(base).relative_to(repo).parts) >= 4:
            folders.clear()
    return False


def _scripts(repo: Path) -> dict[str, Any]:
    package = repo / "package.json"
    if not package.is_file() or package.is_symlink():
        return {}
    with suppress(OSError, ValueError):
        data = json.loads(package.read_text(encoding="utf-8"))
        scripts = data.get("scripts") if isinstance(data, dict) else None
        return scripts if isinstance(scripts, dict) else {}
    return {}


def _copy(repo: Path, target: Path) -> None:
    """The working files alone. The container belongs to another user, so the copy is open for writing."""
    size = count = 0
    target.chmod(0o777)
    for base, folders, names in os.walk(repo, followlinks=False):
        here = Path(base)
        there = target / here.relative_to(repo)
        links = [name for name in folders if (here / name).is_symlink()]
        folders[:] = [name for name in folders if name.lower() != ".git" and name != "__pycache__" and name not in links]
        for name in folders:
            (there / name).mkdir()
            (there / name).chmod(0o777)
        for name in [*names, *links]:
            source = here / name
            if name.lower() == ".git" or is_secret(source):
                continue
            count += 1
            if source.is_symlink():
                _copy_link(repo, source, there / name)
                continue
            if not source.is_file():
                continue
            size += source.stat().st_size
            if size > MAX_COPY_BYTES or count > MAX_COPY_FILES:
                raise CodexError("проектът е твърде голям, за да се пуснат тестовете му тук")
            shutil.copyfile(source, there / name)
            (there / name).chmod(0o777 if source.stat().st_mode & 0o100 else 0o666)


def _copy_link(repo: Path, source: Path, target: Path) -> None:
    """Links inside the project stay links (npm keeps its programs so); the others would point at the server."""
    where = Path(os.readlink(source))
    end = Path(os.path.normpath(source.parent / where))
    if not where.is_absolute() and end.is_relative_to(repo) and not is_secret(end) and ".git" not in end.relative_to(repo).parts:
        target.symlink_to(where)


def _report(name: str, outcome: Outcome) -> dict[str, Any]:
    text = f"{outcome.stdout}\n{outcome.stderr}"
    passed = outcome.returncode == 0 and not outcome.timed_out
    return {
        "name": LABELS[name],
        "passed": passed,
        "timed_out": outcome.timed_out,
        "summary": f"{LABELS[name]}: {_verdict(name, outcome, text, passed)}",
        "errors": [] if passed else [line.strip()[:400] for line in text.splitlines() if _PROBLEM.search(line.strip())][:30],
    }


def _verdict(name: str, outcome: Outcome, text: str, passed: bool) -> str:
    good, bad = (re.findall(rf"(\d+) {word}\b", text) for word in ("passed", "failed"))
    if not good and not bad and name == "npm test":
        good, bad = (re.findall(rf"(?m)^\W*{word} (\d+)\s*$", text) for word in ("pass", "fail"))
        bad = [number for number in bad if number != "0"]
    if passed:
        return f"минаха ({good[-1]})" if good else "минаха" if "test" in name else "мина без грешки"
    if outcome.timed_out or outcome.note:
        return outcome.note[:1].lower() + outcome.note[1:]
    if outcome.returncode == 127 or _NO_PROGRAM.search(text):
        return "липсва нужна програма в изолираната среда, затова не са пуснати"
    package = missing_package(text)
    if package == "pytest":
        return "изолираната среда още няма програма за тестове, затова не са пуснати"
    if package:
        return f"липсва пакетът {package}, а средата е без интернет и не може да го инсталира"
    if "Cannot find module" in text and (found := re.search(r"Cannot find (?:module|package) '([^'./][^']*)'", text)):
        return f"липсва пакетът {found[1]}, а средата е без интернет и не може да го инсталира"
    if name == "pytest" and outcome.returncode == 5:
        return "няма намерени тестове"
    counts = [f"{bad[-1]} с грешка" if bad else "", f"{good[-1]} минаха" if good else ""]
    shown = ", ".join(item for item in counts if item)
    return f"не минаха ({shown})" if shown else "не минаха"
