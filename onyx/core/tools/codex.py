"""#27 Codex: a project of the agent's own: files, search, edits, git and tests.

Everything stays in ``codex/<name>`` of the agent's folder. Paths into .git, links, and files with passwords are refused;
git runs without anything the repository could configure (codex_git), tests run only in the container (codex_checks).
"""

from __future__ import annotations

import fnmatch
import json
import logging
import os
import re
import shutil
import subprocess
import threading
import time
from collections.abc import Iterator
from contextlib import suppress
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from core.config import Settings
from core.effort import current as effort_now
from core.textmatch import without_orders
from core.tools.code_text import unified
from core.tools.codex_checks import DEFAULT_SECONDS, run_in_container
from core.tools.codex_git import CodexError, clone, exists, git, in_bulgarian
from core.tools.documents import DocumentError, resolve_inside
from core.tools.inputs import is_secret

__all__ = ["CodexError", "dispatch", "refused_path", "resolve_coder_model"]

log = logging.getLogger("onyx.codex")

MAX_FILE_BYTES = 1_000_000
MAX_COPY_BYTES = 200_000_000
INSTRUCTION_FILES = ("AGENTS.md", "CLAUDE.md", "README.md")
MAX_TREE = 400
MAX_SEARCH = 80
MAX_CHANGED = 300
MAX_DIFF = 80_000
MODELS_SECONDS = 60
CODER_MODELS = ("onyx:coder", "qwen2.5-coder:7b")
SAFE_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._-]{0,63}")
BRANCH_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._/-]{0,79}")
SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", ".next"}
README = "# Проект\n"
# Какво прави всяко действие и как още го пише моделът.
ACTIONS: dict[str, tuple[str, ...]] = {
    "status": ("git_status",),
    "tree": ("file_tree", "list", "files"),
    "search": ("grep", "find"),
    "read": ("read_file", "show"),
    "diff": ("git_diff",),
    "preview": ("preview_edit",),
    "open": ("init",),
    "clone": (),
    "create": ("write", "new", "create_file"),
    "edit": ("apply", "patch", "apply_edit"),
    "delete": ("remove", "rm"),
    "rename": ("move", "mv"),
    "branch": ("checkout", "switch"),
    "commit": ("git_commit",),
    "tests": ("test", "check", "build", "run_checks", "typecheck"),
    "reset": ("reset_hard", "discard"),
}
READ_ACTIONS = {"status", "tree", "search", "read", "diff", "preview"}
_NAMES = {alias: name for name, aliases in ACTIONS.items() for alias in (name, *aliases)}
_models: dict[str, tuple[float, list[str]]] = {}


def _careful() -> bool:
    """UltraCode: търсенето показва и редовете около намереното."""
    return bool(effort_now().code_check)


# --------------------------------------------------------------------------- the model that writes code


def resolve_coder_model(settings: Settings, available: list[str] | None = None) -> dict[str, Any]:
    """The code model when it is installed, otherwise the main one."""
    names = {item.strip() for item in available or [] if item and item.strip()}
    for candidate in (settings.onyx_coder_model.strip(), *CODER_MODELS):
        if candidate and any(item == candidate or item.startswith(f"{candidate}:") for item in names):
            return {"model": candidate, "fallback": False, "available": sorted(names)}
    return {
        "model": settings.onyx_core_model,
        "fallback": True,
        "available": sorted(names),
        "reason": "Помощникът за код още не е качен на сървъра. Кодът се пише с общата сила на Onyx 7.3.",
    }


def installed_models(settings: Settings) -> list[str]:
    """Names from the local Ollama, asked at most once a minute."""
    import httpx

    url = settings.ollama_url.rstrip("/")
    seen = _models.get(url)
    if seen and time.monotonic() - seen[0] < MODELS_SECONDS:
        return seen[1]
    try:
        response = httpx.get(f"{url}/api/tags", timeout=1.5)
        response.raise_for_status()
        names = [str(item.get("name") or "") for item in response.json().get("models") or [] if isinstance(item, dict)]
    except (httpx.HTTPError, ValueError, AttributeError):
        return []
    _models[url] = time.monotonic(), names
    return names


def coder_model(settings: Settings, asked: Any = None) -> str:
    """The model for a coding call. A name from outside counts only when that model is installed."""
    names = installed_models(settings)
    wanted = str(asked or "").strip()
    if wanted and wanted in names:
        return wanted
    chosen = str(resolve_coder_model(settings, names)["model"])
    log.info("код с модел %s", chosen)
    return chosen


# --------------------------------------------------------------------------- projects


def workspace_root(settings: Settings) -> Path:
    root = settings.onyx_workspace_dir.resolve() / "codex"
    root.mkdir(parents=True, exist_ok=True)
    return root


def repo_dir(settings: Settings, name: str | None = None) -> Path:
    root = workspace_root(settings)
    target = root / (_safe_name(name) if name else _active_name(settings))
    if target.is_symlink():
        raise CodexError("това не е проект на този агент")
    return target


def list_repos(settings: Settings) -> list[str]:
    root = workspace_root(settings)
    return sorted(item.name for item in root.iterdir() if not item.is_symlink() and _is_repo(item))


def open_workspace(settings: Settings, name: str = "repo", source: str | None = None, branch: str | None = None) -> dict[str, Any]:
    """Opens a project, makes a new empty one, or brings one from ``source``."""
    target = repo_dir(settings, name)
    if source:
        _bring(settings, source.strip(), target, branch)
    elif not _is_repo(target):
        target.mkdir(parents=True, exist_ok=True)
        _start(target, "първи запис", README)
    (workspace_root(settings) / ".active").write_text(target.name, encoding="utf-8")
    state = status(settings, target.name)
    # Напред в отговора: моделът вижда само началото на дългите резултати.
    return {"ok": True, "repo": state["repo"], **_instructions(target, 4000), **state}


def clone_workspace(settings: Settings, source: str, name: str | None = None, branch: str | None = None) -> dict[str, Any]:
    raw = (source or "").strip()
    if not raw:
        raise CodexError("не е казано откъде да се изтегли проектът")
    chosen = name or re.sub(r"\.git$", "", Path(urlsplit(raw).path.rstrip("/")).name) or "repo"
    return open_workspace(settings, chosen, raw, branch)


def _bring(settings: Settings, source: str, target: Path, branch: str | None) -> None:
    if target.exists() and any(target.iterdir()):
        raise CodexError(f"вече има проект с име „{target.name}“. Избери друго име")
    if branch:
        _check_branch(branch)
    if "://" in source or re.match(r"[\w.-]+@[\w.-]+:", source):
        clone(source, target, branch)
        return
    origin = _own_folder(settings, source)
    if origin == target or target.is_relative_to(origin):
        raise CodexError("проектът не може да се копира сам в себе си")
    if _is_repo(origin):
        clone(str(origin), target, branch)
        return
    _copy_folder(origin, target)
    _start(target, "внесена папка", "")


def _own_folder(settings: Settings, raw: str) -> Path:
    root = settings.onyx_workspace_dir.resolve()
    try:
        origin = resolve_inside(root, raw)
    except DocumentError as exc:
        raise CodexError("проект се взима от адрес с https:// или от папка на този агент") from exc
    if ".git" in origin.relative_to(root).parts or not origin.is_dir():
        raise CodexError("няма такава папка при този агент")
    return origin


def _copy_folder(origin: Path, target: Path) -> None:
    """A plain folder. Links are left out: they could show files of the server or of another agent."""
    size = 0
    for source in _files(origin):
        size += source.stat().st_size
        if size > MAX_COPY_BYTES:
            shutil.rmtree(target, ignore_errors=True)
            raise CodexError("папката е твърде голяма")
        copy = target / source.relative_to(origin)
        copy.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, copy)
    if not target.is_dir():
        raise CodexError("в тази папка няма файлове")


def _start(target: Path, message: str, readme: str) -> None:
    git(target, ["init", "--quiet", "--template=", "-b", "main"])
    if readme and not (target / "README.md").exists():
        (target / "README.md").write_text(readme, encoding="utf-8")
    git(target, ["add", "-A"])
    _unstage_secrets(target)
    git(target, ["commit", "--quiet", "--allow-empty", "-m", message])


def _is_repo(folder: Path) -> bool:
    inside = folder / ".git"
    return inside.is_dir() and not inside.is_symlink()


def _need_repo(settings: Settings, name: str | None) -> Path:
    repo = repo_dir(settings, name)
    if not _is_repo(repo):
        raise CodexError("няма отворен проект. Първо отвори или изтегли проект")
    return repo


def _safe_name(name: str) -> str:
    cleaned = str(name).strip()
    if not SAFE_NAME.fullmatch(cleaned):
        raise CodexError("името на проекта може да е само от латински букви, цифри, точка, тире и долна черта")
    return cleaned


def _active_name(settings: Settings) -> str:
    marker = workspace_root(settings) / ".active"
    if marker.is_file():
        value = marker.read_text(encoding="utf-8").strip()
        if SAFE_NAME.fullmatch(value) and _is_repo(workspace_root(settings) / value):
            return value
    repos = list_repos(settings)
    return repos[0] if repos else "repo"


# --------------------------------------------------------------------------- reading


def status(settings: Settings, name: str | None = None) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    changed = _changed(repo)
    profile = resolve_coder_model(settings, installed_models(settings))
    return {
        "ok": True,
        "capability": 27,
        "repo": repo.name,
        "path": f"codex/{repo.name}",
        "branch": _branch(repo),
        "branches": git(repo, ["for-each-ref", "--format=%(refname:short)", "refs/heads"], check=False).split(),
        "clean": not changed,
        "changed_files": changed[:MAX_CHANGED],
        "diff": _diff(repo, changed),
        "log": _log(repo),
        "model": {"fallback": profile["fallback"], "reason": profile.get("reason", "")},
        "tests": _last_tests(repo),
        "repos": list_repos(settings),
    }


def file_tree(settings: Settings, name: str | None = None, path: str = "") -> dict[str, Any]:
    repo = _need_repo(settings, name)
    start = _inside(repo, path or ".")
    if not start.exists():
        raise CodexError("няма такава папка в проекта")
    entries: list[dict[str, Any]] = []
    if start.is_file():
        entries.append(_entry(repo, start))
    else:
        folders: set[Path] = set()
        for item in _files(start):
            for folder in reversed(item.relative_to(repo).parents[:-1]):
                if folder not in folders and (repo / folder).is_relative_to(start) and repo / folder != start:
                    folders.add(folder)
                    entries.append({"path": str(folder), "kind": "dir", "bytes": 0})
            entries.append(_entry(repo, item))
            if len(entries) > MAX_TREE:
                break
    return {"repo": repo.name, "path": path or ".", "entries": entries[:MAX_TREE], "truncated": len(entries) > MAX_TREE}


def search_repo(settings: Settings, query: str, name: str | None = None, glob: str | None = None) -> dict[str, Any]:
    """Finds the text as it is written, not as a pattern. Small letters find capital ones too."""
    repo = _need_repo(settings, name)
    needle = (query or "").strip()
    if not needle:
        raise CodexError("не е казано какво да се търси")
    pattern = (glob or "").strip()
    if pattern.lstrip("!").startswith(("/", "~")) or ".." in pattern:
        raise CodexError("търси се само в този проект")
    matches = _ripgrep(repo, needle, pattern) if shutil.which("rg") else _python_search(repo, needle, pattern)
    shown = matches[:MAX_SEARCH]
    if _careful():
        shown = [_with_around(repo, item) for item in shown]
    return {"repo": repo.name, "query": needle, "matches": shown, "count": len(shown)}


def read_file(settings: Settings, path: str, name: str | None = None, start: int = 1, end: int | None = None) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    target = _file(repo, path)
    text = _text(target)
    lines = text.splitlines()
    first = max(1, int(start or 1))
    last = min(len(lines), int(end) if end else len(lines))
    own = target.name in INSTRUCTION_FILES and target.parent == repo
    return {
        "repo": repo.name,
        **({} if own else _instructions(repo, 1500)),
        "path": str(target.relative_to(repo)),
        "start": first,
        "end": last,
        "total_lines": len(lines),
        "content": "\n".join(f"{index:>4}|{lines[index - 1]}" for index in range(first, last + 1)),
        "symbols": _symbols(text, target.suffix),
    }


def _instructions(repo: Path, limit: int) -> dict[str, Any]:
    """What the repository says about working in it: the first of AGENTS.md, CLAUDE.md and README.md, as data."""
    for name in INSTRUCTION_FILES:
        path = repo / name
        # Връзка към файл извън хранилището не се чете.
        if path.is_symlink() or not path.is_file() or path.stat().st_size > MAX_FILE_BYTES:
            continue
        text = without_orders(path.read_text(encoding="utf-8", errors="replace")).strip()
        if text:
            return {"instructions_file": name, "instructions": text if len(text) <= limit else f"{text[:limit]} …"}
    return {}


def git_diff(settings: Settings, name: str | None = None, path: str | None = None) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    changed = _changed(repo)
    if path:
        wanted = str(_inside(repo, path).relative_to(repo))
        changed = [item for item in changed if item["path"] == wanted or item["path"].startswith(f"{wanted}/")]
    return {"repo": repo.name, "diff": _diff(repo, changed), "changed_files": changed[:MAX_CHANGED]}


# --------------------------------------------------------------------------- changing


def preview_edit(settings: Settings, path: str, old: str, new: str, name: str | None = None) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    target = _file(repo, path)
    return _edited(repo, target, _text(target), old, new)[0]


def apply_edit(settings: Settings, path: str, old: str, new: str, name: str | None = None) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    target = _file(repo, path)
    shown, text = _edited(repo, target, _text(target), old, new)
    _write(target, text)
    return {**shown, "preview": False, "applied": True}


def create_file(settings: Settings, path: str, content: str, name: str | None = None) -> dict[str, Any]:
    """A new file. One that exists is changed with edit, which needs the old text, so nothing is lost by mistake."""
    repo = _need_repo(settings, name)
    target = _new(repo, path)
    text = content if not content or content.endswith("\n") else f"{content}\n"
    if len(text.encode()) > MAX_FILE_BYTES:
        raise CodexError("файлът е твърде голям")
    _write(target, text)
    shown = str(target.relative_to(repo))
    return {"repo": repo.name, "path": shown, "created": True, "diff": unified("", text, shown)}


def delete_file(settings: Settings, path: str, name: str | None = None) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    target = _file(repo, path)
    shown = str(target.relative_to(repo))
    target.unlink()
    _drop_empty(target.parent, repo)
    return {"repo": repo.name, "path": shown, "deleted": True}


def rename_file(settings: Settings, path: str, to: str, name: str | None = None) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    source, target = _file(repo, path), _new(repo, to)
    target.parent.mkdir(parents=True, exist_ok=True)
    source.rename(target)
    _drop_empty(source.parent, repo)
    return {"repo": repo.name, "path": str(source.relative_to(repo)), "to": str(target.relative_to(repo)), "renamed": True}


def git_branch(settings: Settings, branch: str, name: str | None = None, create: bool = False) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    wanted = _check_branch(branch)
    if create:
        if exists(repo, f"refs/heads/{wanted}"):
            raise CodexError(f"вече има клон „{wanted}“")
        git(repo, ["switch", "--quiet", "-c", wanted])
    elif exists(repo, f"refs/heads/{wanted}"):
        git(repo, ["switch", "--quiet", "--no-guess", wanted])
    elif exists(repo, f"refs/remotes/origin/{wanted}"):
        git(repo, ["switch", "--quiet", "-c", wanted, "--track", f"origin/{wanted}"])
    else:
        raise CodexError(f"няма клон „{wanted}“ в този проект")
    return status(settings, repo.name)


def git_commit(settings: Settings, message: str, name: str | None = None, paths: list[str] | None = None) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    text = (message or "").strip()
    if not text:
        raise CodexError("липсва описание на промяната")
    if paths:
        chosen = [_inside(repo, str(item)) for item in paths]
        if any(is_secret(item) for item in chosen):
            raise CodexError("файлове с пароли не се записват в историята")
        git(repo, ["add", "-A", "--", *(str(item.relative_to(repo)) for item in chosen)])
    else:
        git(repo, ["add", "-A"])
    _unstage_secrets(repo)
    if not git(repo, ["diff", "--cached", "--name-only", "--no-ext-diff"], check=False).strip():
        raise CodexError("няма промени за записване")
    git(repo, ["commit", "--quiet", "-m", text])
    return {**status(settings, repo.name), "commit": git(repo, ["rev-parse", "--short", "HEAD"]).strip(), "message": text}


def git_reset_hard(settings: Settings, name: str | None = None, approve: bool = False) -> dict[str, Any]:
    """Throws away every change that is not committed. ``approve`` comes only from a person, never from the model."""
    if not approve:
        raise CodexError("отхвърлянето на промените иска одобрение от човек")
    repo = _need_repo(settings, name)
    git(repo, ["reset", "--quiet", "--hard", "HEAD"])
    new = [item["path"] for item in _changed(repo) if item["code"] == "??" and not is_secret(repo / item["path"])]
    if new:
        git(repo, ["clean", "--quiet", "-f", "--", *new])
    return status(settings, repo.name)


def run_checks(
    settings: Settings,
    name: str | None = None,
    suite: str = "auto",
    timeout: int = DEFAULT_SECONDS,
    runner: Any | None = None,
    stop: threading.Event | None = None,
) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    report = run_in_container(settings, repo, suite, timeout, runner, stop)
    (repo / ".git" / "onyx-codex-tests.json").write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
    return report


# --------------------------------------------------------------------------- one door for chat and API


def refused_path(raw: str) -> str:
    """Why this path can never be opened. Empty when the project itself still has to look."""
    text = (raw or "").strip()
    if not text or text == ".":
        return ""
    if text.startswith(("/", "~")) or "\x00" in text:
        return "пътят трябва да е вътре в проекта"
    parts = Path(text.replace("\\", "/")).parts
    if ".." in parts:
        return "пътят трябва да е вътре в проекта"
    if any(part.lower().rstrip(" .") == ".git" for part in parts):
        return "служебните файлове на git не се отварят и не се променят"
    return ""


def refused_glob(raw: str) -> str:
    pattern = (raw or "").strip()
    if pattern.lstrip("!").startswith(("/", "~")) or ".." in pattern:
        return "търси се само в този проект"
    return ""


def action_name(value: Any) -> str:
    """The one name of an action, so the permission is asked for what really runs."""
    asked = str(value or "status").strip().lower()
    name = _NAMES.get(asked)
    if not name:
        raise CodexError(f"непознато действие с проект: {asked[:40]}")
    return name


def dispatch(
    settings: Settings,
    action: str,
    args: dict[str, Any] | None = None,
    *,
    approved: bool = False,
    runner: Any | None = None,
    stop: threading.Event | None = None,
) -> dict[str, Any]:
    """``approved`` is set by the code that ran an approved request. „approve“ among the arguments means nothing."""
    given = args or {}
    act = action_name(action or given.get("action"))
    name = given.get("repo") or given.get("name")
    name = str(name) if name else None

    def text(key: str) -> str:
        value = given.get(key)
        return value if isinstance(value, str) else "" if value is None else str(value)

    try:
        if act == "open":
            return open_workspace(settings, name or "repo", text("source") or None, text("branch") or None)
        if act == "clone":
            return clone_workspace(settings, text("source"), name, text("branch") or None)
        if act == "status":
            return status(settings, name)
        if act == "tree":
            return file_tree(settings, name, text("path"))
        if act == "search":
            return search_repo(settings, text("query"), name, text("glob"))
        if act == "read":
            return read_file(settings, text("path"), name, _whole(given.get("start")) or 1, _whole(given.get("end")))
        if act == "preview":
            return preview_edit(settings, text("path"), text("old"), text("new"), name)
        if act == "edit":
            return apply_edit(settings, text("path"), text("old"), text("new"), name)
        if act == "create":
            return create_file(settings, text("path"), text("content"), name)
        if act == "delete":
            return delete_file(settings, text("path"), name)
        if act == "rename":
            return rename_file(settings, text("path"), text("to"), name)
        if act == "diff":
            return git_diff(settings, name, text("path") or None)
        if act == "branch":
            return git_branch(settings, text("branch"), name, _true(given.get("create")))
        if act == "commit":
            paths = given.get("paths")
            return git_commit(settings, text("message"), name, paths if isinstance(paths, list) else None)
        if act == "reset":
            return git_reset_hard(settings, name, approved)
        asked = str(action or "").strip().lower()
        suite = text("suite") or (asked if asked in {"build", "typecheck"} else "auto")
        return run_checks(settings, name, suite, _whole(given.get("timeout")) or DEFAULT_SECONDS, runner, stop)
    except subprocess.TimeoutExpired as exc:
        raise CodexError("действието не свърши навреме и беше спряно") from exc
    except UnicodeError as exc:
        raise CodexError("файлът не е обикновен текст") from exc
    except OSError as exc:
        log.exception("codex %s", act)
        raise CodexError(in_bulgarian(str(exc)) if "space" in str(exc) else "файлът не може да се отвори или запише") from exc


def _whole(value: Any) -> int | None:
    if value in (None, ""):
        return None
    try:
        return int(value)
    except (TypeError, ValueError) as exc:
        raise CodexError("очаква се цяло число") from exc


def _true(value: Any) -> bool:
    return value.strip().lower() in {"true", "1", "да", "yes"} if isinstance(value, str) else bool(value)


# --------------------------------------------------------------------------- paths and files


def _inside(repo: Path, candidate: str) -> Path:
    """A path of the working files: not above the project, not through a link and never into .git."""
    raw = (candidate or "").strip() or "."
    if raw.startswith(("/", "~")) or "\x00" in raw:
        raise CodexError("пътят трябва да е вътре в проекта")
    try:
        target = resolve_inside(repo, raw)
    except DocumentError as exc:
        raise CodexError("пътят трябва да е вътре в проекта") from exc
    if any(part.lower().rstrip(" .") == ".git" for part in (*Path(raw).parts, *target.relative_to(repo.resolve()).parts)):
        raise CodexError("служебните файлове на git не се отварят и не се променят")
    if target != Path(os.path.normpath(repo.resolve() / raw)):
        raise CodexError("пътят минава през връзка към друго място")
    return target


def _file(repo: Path, path: str) -> Path:
    target = _inside(repo, path)
    if not target.is_file():
        raise CodexError(f"няма файл „{Path(path or '?').name}“ в проекта")
    if is_secret(target):
        raise CodexError("този файл може да съдържа пароли и не се отваря")
    if target.stat().st_size > MAX_FILE_BYTES:
        raise CodexError("файлът е твърде голям")
    return target


def _new(repo: Path, path: str) -> Path:
    if not (path or "").strip():
        raise CodexError("липсва име на файла")
    target = _inside(repo, path)
    if is_secret(target):
        raise CodexError("файлове с пароли не се създават тук")
    if target.exists():
        raise CodexError(f"„{target.name}“ вече съществува; промени го, вместо да го създаваш наново")
    return target


def _text(path: Path) -> str:
    """As it is on disk: a file with Windows line ends keeps them."""
    data = path.read_bytes()
    if b"\x00" in data[:8000]:
        raise CodexError("файлът не е обикновен текст")
    return data.decode("utf-8")


def _write(target: Path, text: str) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(text.encode())


def _edited(repo: Path, target: Path, original: str, old: str, new: str) -> tuple[dict[str, Any], str]:
    if not old and original:
        raise CodexError("липсва старият текст, който се сменя")
    if "\r\n" in original and "\r\n" not in old:
        old, new = old.replace("\n", "\r\n"), new.replace("\r\n", "\n").replace("\n", "\r\n")
    found = original.count(old)
    if found != 1:
        raise CodexError("старият текст не е намерен във файла" if not found else "старият текст се среща повече от веднъж; дай по-дълъг откъс")
    updated = original.replace(old, new, 1)
    path = str(target.relative_to(repo.resolve()))
    return {"repo": repo.name, "path": path, "diff": unified(original, updated, path), "preview": True}, updated


def _files(start: Path) -> Iterator[Path]:
    """Ordinary files in order, without links, secrets and the folders tools fill."""
    for base, folders, names in os.walk(start, followlinks=False):
        folders[:] = sorted(name for name in folders if name not in SKIP_DIRS and not (Path(base) / name).is_symlink())
        for name in sorted(names):
            path = Path(base) / name
            if name.lower() != ".git" and not path.is_symlink() and path.is_file() and not is_secret(path):
                yield path


def _entry(repo: Path, item: Path) -> dict[str, Any]:
    return {"path": str(item.relative_to(repo)), "kind": "file", "bytes": item.stat().st_size}


def _drop_empty(folder: Path, repo: Path) -> None:
    with suppress(OSError):
        while folder != repo and folder.is_relative_to(repo):
            folder.rmdir()
            folder = folder.parent


def _ripgrep(repo: Path, query: str, glob: str) -> list[dict[str, Any]]:
    command = ["rg", "--no-config", "--no-messages", "--fixed-strings", "--smart-case", "--line-number", "--no-heading", "--null"]
    command += ["--color", "never", "--max-count", "20", "--max-filesize", "1M"]
    if glob:
        command += ["--glob", glob]
    done = subprocess.run([*command, "-e", query, "."], cwd=repo, capture_output=True, timeout=15, check=False, env={"PATH": os.environ.get("PATH", "")})
    matches = []
    for line in done.stdout.decode("utf-8", "replace").splitlines():
        path, _, rest = line.partition("\0")
        number, _, text = rest.partition(":")
        shown = path.removeprefix("./")
        if number.isdigit() and not is_secret(repo / shown) and not SKIP_DIRS & set(Path(shown).parts):
            matches.append({"path": shown, "line": int(number), "text": text[:400]})
    return matches


def _with_around(repo: Path, match: dict[str, Any]) -> dict[str, Any]:
    path = repo / str(match.get("path") or "")
    line = int(match.get("line") or 0)
    if not path.is_file() or path.is_symlink() or line < 1:
        return match
    try:
        rows = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return match
    first, last = max(1, line - 2), min(len(rows), line + 2)
    around = "\n".join(f"{'>' if index == line else ' '} {index:>3}|{rows[index - 1]}" for index in range(first, last + 1))
    return {**match, "around": around}


def _python_search(repo: Path, query: str, glob: str) -> list[dict[str, Any]]:
    small = query == query.lower()
    matches: list[dict[str, Any]] = []
    for path in _files(repo):
        shown = str(path.relative_to(repo))
        wanted = glob.lstrip("!")
        if glob and (fnmatch.fnmatch(shown, wanted) or fnmatch.fnmatch(path.name, wanted)) == glob.startswith("!"):
            continue
        if path.stat().st_size > MAX_FILE_BYTES:
            continue
        for index, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), start=1):
            if query in (line.lower() if small else line):
                matches.append({"path": shown, "line": index, "text": line[:400]})
                if len(matches) >= MAX_SEARCH:
                    return matches
    return matches


def _symbols(text: str, suffix: str) -> list[dict[str, Any]]:
    pattern = r"\s*(?:async\s+)?(def|class)\s+(\w+)" if suffix == ".py" else r"\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(function|class|const|let)\s+(\w+)"
    found = ((index, re.match(pattern, line)) for index, line in enumerate(text.splitlines(), start=1))
    return [{"kind": match[1], "name": match[2], "line": index} for index, match in found if match][:80]


# --------------------------------------------------------------------------- git details


def _branch(repo: Path) -> str:
    return git(repo, ["rev-parse", "--abbrev-ref", "HEAD"], check=False).strip() or "main"


def _check_branch(branch: str) -> str:
    """„.“ and „README.md“ are paths for git checkout; only a real branch name goes on."""
    wanted = (branch or "").strip()
    bad = not BRANCH_NAME.fullmatch(wanted) or ".." in wanted or "//" in wanted or wanted.endswith(("/", ".", ".lock")) or "/." in wanted
    if bad or wanted in {"HEAD"}:
        raise CodexError("името на клона може да е само от латински букви, цифри, тире и наклонена черта")
    return wanted


def _changed(repo: Path) -> list[dict[str, str]]:
    raw = git(repo, ["status", "--porcelain=v1", "-z", "--untracked-files=all"], check=False).split("\0")
    rows, index = [], 0
    while index < len(raw):
        line = raw[index]
        index += 1
        if len(line) < 4:
            continue
        row = {"code": line[:2].strip(), "path": line[3:]}
        if line[0] in "RC":
            row["from"] = raw[index] if index < len(raw) else ""
            index += 1
        rows.append(row)
    return rows


def _diff(repo: Path, changed: list[dict[str, str]]) -> str:
    """Everything since the last commit, new files too. A changed file with passwords is only named in the list."""
    known = [item for item in changed[:MAX_CHANGED] if not is_secret(repo / item["path"])]
    tracked = [path for item in known if item["code"] != "??" for path in (item["path"], item.get("from", "")) if path]
    text = ""
    if tracked:
        text = git(repo, ["diff", "--no-color", "--no-ext-diff", "--no-textconv", "HEAD", "--", *dict.fromkeys(tracked)], check=False)
    for item in known:
        if item["code"] != "??" or len(text) > MAX_DIFF:
            continue
        with suppress(CodexError, UnicodeError, OSError):
            text += unified("", _text(_file(repo, item["path"])), item["path"])
    return text[:MAX_DIFF]


def _log(repo: Path) -> list[dict[str, str]]:
    raw = git(repo, ["log", "-n", "8", "--no-color", "--date=format:%d.%m.%Y %H:%M", "--format=%h%x1f%ad%x1f%s"], check=False)
    rows = [line.split("\x1f", 2) for line in raw.splitlines()]
    return [{"commit": row[0], "date": row[1], "message": row[2][:200]} for row in rows if len(row) == 3]


def _unstage_secrets(repo: Path) -> None:
    names = git(repo, ["diff", "--cached", "--name-only", "-z", "--no-ext-diff"], check=False).split("\0")
    secrets = [name for name in names if name and is_secret(repo / name)]
    if secrets:
        # Преди първия запис още няма HEAD, затова без него.
        git(repo, ["reset", "--quiet", "--", *secrets], check=False)


def _last_tests(repo: Path) -> dict[str, Any] | None:
    path = repo / ".git" / "onyx-codex-tests.json"
    if not path.is_file() or path.is_symlink():
        return None
    with suppress(OSError, ValueError):
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    return None
