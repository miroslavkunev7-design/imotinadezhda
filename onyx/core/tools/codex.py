"""#27 Codex: local per-agent repo workspace, git, search, patch, and test runner."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from core.config import Settings
from core.textmatch import without_orders
from core.tools.documents import DocumentError, resolve_inside
from core.tools.ssrf import SSRFError, assert_safe_url

MAX_FILE_BYTES = 1_000_000
INSTRUCTION_FILES = ("AGENTS.md", "CLAUDE.md", "README.md")
MAX_TREE = 400
MAX_SEARCH = 80
MAX_DIFF = 80_000
MAX_OUTPUT = 20_000
DEFAULT_TIMEOUT = 60
CODER_MODELS = ("onyx:coder", "qwen2.5-coder:7b")
SAFE_NAME = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
BRANCH_NAME = re.compile(r"^[A-Za-z0-9._/-]{1,80}$")
SECRET_NAMES = {
    ".env",
    ".env.local",
    ".env.production",
    "id_rsa",
    "id_ed25519",
    "id_ecdsa",
    "credentials.json",
    "secrets.json",
    "service-account.json",
}
SECRET_SUFFIXES = {".pem", ".key", ".p12", ".pfx", ".kdbx"}
SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", ".next"}
BLOCKED_GIT = (
    "--force",
    "-f",
    "--force-with-lease",
    "--no-verify",
    "--hard",
    "push",
    "filter-branch",
    "rebase",
)


class CodexError(RuntimeError):
    pass


def workspace_root(settings: Settings) -> Path:
    root = settings.onyx_workspace_dir.resolve() / "codex"
    root.mkdir(parents=True, exist_ok=True)
    return root


def repo_dir(settings: Settings, name: str | None = None) -> Path:
    root = workspace_root(settings)
    chosen = _safe_repo_name(name) if name else _active_name(settings)
    target = (root / chosen).resolve()
    try:
        target.relative_to(root)
    except ValueError as exc:
        raise CodexError("името на хранилището излиза извън пясъчника") from exc
    return target


def resolve_coder_model(settings: Settings, available: list[str] | None = None) -> dict[str, Any]:
    names = {_normalize_model(item) for item in (available or []) if item}
    preferred = [
        _normalize_model(settings.onyx_coder_model),
        *(_normalize_model(item) for item in CODER_MODELS),
    ]
    for candidate in preferred:
        if candidate and any(item == candidate or item.startswith(f"{candidate}:") for item in names):
            return {
                "model": candidate,
                "fallback": False,
                "available": sorted(names),
                "setup": setup_snippet(),
            }
    fallback = settings.onyx_core_model
    return {
        "model": fallback,
        "fallback": True,
        "available": sorted(names),
        "setup": setup_snippet(),
        "reason": "Помощникът за код още не е качен на сървъра. Кодът се пише с общата сила на Onyx 7.3.",
    }


def setup_snippet() -> str:
    return (
        "ollama pull qwen2.5-coder:7b\n"
        "ollama create onyx:coder -f onyx/modelfiles/onyx-coder.Modelfile"
    )


def open_workspace(
    settings: Settings,
    name: str = "repo",
    source: str | None = None,
) -> dict[str, Any]:
    """Create or open a local repo inside the agent sandbox. Optional local clone/copy."""
    target = repo_dir(settings, name)
    if source:
        _clone_or_copy(settings, source, target)
    else:
        target.mkdir(parents=True, exist_ok=True)
        if not (target / ".git").exists():
            _git(target, ["init", "-b", "main"])
            readme = target / "README.md"
            if not readme.exists():
                readme.write_text("# Codex workspace\n", encoding="utf-8")
            _ensure_identity(target)
            _git(target, ["add", "README.md"])
            _git(target, ["commit", "-m", "chore: open codex workspace"])
    _set_active(settings, target.name)
    state = status(settings, target.name)
    # Напред в отговора: моделът вижда само началото на дългите резултати.
    return {"ok": True, "repo": state["repo"], **_instructions(target, 4000), **state}


def clone_workspace(settings: Settings, source: str, name: str | None = None) -> dict[str, Any]:
    raw = (source or "").strip()
    if not raw:
        raise CodexError("липсва източник за clone")
    chosen = name or Path(urlparse(raw).path).stem or "repo"
    return open_workspace(settings, chosen, source=raw)


def status(settings: Settings, name: str | None = None) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    branch = _git(repo, ["rev-parse", "--abbrev-ref", "HEAD"], check=False).strip() or "HEAD"
    porcelain = _git(repo, ["status", "--porcelain=v1", "-b"], check=False)
    files = _changed_files(porcelain)
    diff = _git(repo, ["diff", "--no-color"], check=False)
    staged = _git(repo, ["diff", "--cached", "--no-color"], check=False)
    profile = resolve_coder_model(settings, _local_models(settings))
    last = _read_last_tests(repo)
    return {
        "ok": True,
        "capability": 27,
        "repo": repo.name,
        "path": f"codex/{repo.name}",
        "branch": branch,
        "clean": not files,
        "changed_files": files,
        "status": porcelain[-MAX_OUTPUT:],
        "diff": (staged + ("\n" if staged and diff else "") + diff)[:MAX_DIFF],
        "model": profile,
        "tests": last,
        "repos": _list_repos(settings),
    }


def file_tree(settings: Settings, name: str | None = None, path: str = "") -> dict[str, Any]:
    repo = _need_repo(settings, name)
    start = _inside_repo(repo, path or ".")
    if not start.exists():
        raise CodexError("пътят липсва")
    entries: list[dict[str, Any]] = []
    if start.is_file():
        entries.append(_entry(repo, start))
    else:
        for item in sorted(start.rglob("*")):
            if any(part in SKIP_DIRS for part in item.relative_to(repo).parts):
                continue
            if _is_secret(item):
                continue
            entries.append(_entry(repo, item))
            if len(entries) >= MAX_TREE:
                break
    return {"repo": repo.name, "path": path or ".", "entries": entries, "truncated": len(entries) >= MAX_TREE}


def search_repo(settings: Settings, query: str, name: str | None = None, glob: str | None = None) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    needle = (query or "").strip()
    if not needle:
        raise CodexError("липсва заявка за търсене")
    matches = _ripgrep(repo, needle, glob) if shutil.which("rg") else _python_search(repo, needle, glob)
    return {"repo": repo.name, "query": needle, "matches": matches[:MAX_SEARCH], "count": len(matches[:MAX_SEARCH])}


def read_file(
    settings: Settings,
    path: str,
    name: str | None = None,
    start: int = 1,
    end: int | None = None,
) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    target = _inside_repo(repo, path)
    _assert_readable(target)
    text = target.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    first = max(1, int(start or 1))
    last = min(len(lines), int(end) if end else len(lines))
    numbered = [f"{index:>4}|{lines[index - 1]}" for index in range(first, last + 1)]
    own = target.name in INSTRUCTION_FILES and target.parent == repo
    return {
        "repo": repo.name,
        **({} if own else _instructions(repo, 1500)),
        "path": str(target.relative_to(repo)),
        "start": first,
        "end": last,
        "total_lines": len(lines),
        "content": "\n".join(numbered),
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


def preview_edit(
    settings: Settings,
    path: str,
    old: str,
    new: str,
    name: str | None = None,
) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    target = _inside_repo(repo, path)
    _assert_readable(target)
    original = target.read_text(encoding="utf-8")
    if old not in original:
        raise CodexError("старият текст не е намерен във файла")
    if original.count(old) != 1:
        raise CodexError("старият текст се среща повече от веднъж; уточни откъса")
    updated = original.replace(old, new, 1)
    diff = _unified(str(target.relative_to(repo)), original, updated)
    return {"repo": repo.name, "path": str(target.relative_to(repo)), "diff": diff, "preview": True}


def apply_edit(
    settings: Settings,
    path: str,
    old: str,
    new: str,
    name: str | None = None,
) -> dict[str, Any]:
    preview = preview_edit(settings, path, old, new, name)
    repo = _need_repo(settings, name)
    target = _inside_repo(repo, path)
    original = target.read_text(encoding="utf-8")
    target.write_text(original.replace(old, new, 1), encoding="utf-8")
    preview["preview"] = False
    preview["applied"] = True
    return preview


def git_status(settings: Settings, name: str | None = None) -> dict[str, Any]:
    return status(settings, name)


def git_diff(settings: Settings, name: str | None = None, path: str | None = None) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    args = ["diff", "--no-color"]
    if path:
        rel = str(_inside_repo(repo, path).relative_to(repo))
        args.extend(["--", rel])
    diff = _git(repo, args, check=False)
    staged = _git(repo, ["diff", "--cached", "--no-color"], check=False)
    return {"repo": repo.name, "diff": (staged + diff)[:MAX_DIFF], "changed_files": status(settings, repo.name)["changed_files"]}


def git_branch(
    settings: Settings,
    branch: str,
    name: str | None = None,
    create: bool = False,
) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    cleaned = (branch or "").strip()
    if not BRANCH_NAME.match(cleaned) or ".." in cleaned or cleaned.startswith("-"):
        raise CodexError("невалидно име на клон")
    if create:
        _git(repo, ["checkout", "-b", cleaned])
    else:
        _git(repo, ["checkout", cleaned])
    return status(settings, repo.name)


def git_commit(
    settings: Settings,
    message: str,
    name: str | None = None,
    paths: list[str] | None = None,
) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    text = (message or "").strip()
    if not text:
        raise CodexError("липсва съобщение за commit")
    if any(flag in text for flag in ("--no-verify", "--force")):
        raise CodexError("съобщението съдържа забранен флаг")
    _ensure_identity(repo)
    if paths:
        for item in paths:
            rel = str(_inside_repo(repo, item).relative_to(repo))
            if _is_secret(repo / rel):
                raise CodexError("тайни файлове не се записват в git")
            _git(repo, ["add", "--", rel])
    else:
        _git(repo, ["add", "-A"])
        _unstage_secrets(repo)
    staged = _git(repo, ["diff", "--cached", "--name-only"], check=False).strip()
    if not staged:
        raise CodexError("няма промени за commit")
    _git(repo, ["commit", "-m", text])
    head = _git(repo, ["rev-parse", "--short", "HEAD"]).strip()
    payload = status(settings, repo.name)
    payload["commit"] = head
    payload["message"] = text
    return payload


def git_reset_hard(settings: Settings, name: str | None = None, approve: bool = False) -> dict[str, Any]:
    if not approve:
        raise CodexError("reset --hard изисква изрично одобрение")
    repo = _need_repo(settings, name)
    _git(repo, ["reset", "--hard", "HEAD"], allow_hard=True)
    return status(settings, repo.name)


def run_checks(
    settings: Settings,
    name: str | None = None,
    suite: str = "auto",
    timeout: int = DEFAULT_TIMEOUT,
) -> dict[str, Any]:
    repo = _need_repo(settings, name)
    jobs = _detect_jobs(repo, suite)
    if not jobs:
        raise CodexError("няма открити тестове или build команди")
    results = []
    logs: list[str] = []
    passed = True
    for label, command in jobs:
        outcome = _run(command, repo, timeout)
        ok = outcome["returncode"] == 0 and not outcome["timed_out"]
        passed = passed and ok
        extracted = _extract_errors(outcome["stdout"] + "\n" + outcome["stderr"])
        results.append(
            {
                "name": label,
                "command": command,
                "passed": ok,
                "returncode": outcome["returncode"],
                "timed_out": outcome["timed_out"],
                "summary": _summarize(label, outcome),
                "errors": extracted,
            }
        )
        logs.append(f"## {label}\n{outcome['stdout']}\n{outcome['stderr']}")
    report = {
        "repo": repo.name,
        "passed": passed,
        "results": results,
        "log": "\n".join(logs)[-MAX_OUTPUT:],
        "errors": [item for row in results for item in row["errors"]][:40],
    }
    _write_last_tests(repo, report)
    return report


def dispatch(settings: Settings, action: str, args: dict[str, Any] | None = None) -> dict[str, Any]:
    payload = args or {}
    name = payload.get("repo") or payload.get("name")
    act = (action or payload.get("action") or "status").strip().lower()
    if act in {"open", "init"}:
        return open_workspace(settings, str(name or "repo"), payload.get("source"))
    if act == "clone":
        return clone_workspace(settings, str(payload.get("source") or ""), str(name) if name else None)
    if act in {"status", "git_status"}:
        return status(settings, name)
    if act in {"tree", "file_tree"}:
        return file_tree(settings, name, str(payload.get("path") or ""))
    if act == "search":
        return search_repo(settings, str(payload.get("query") or ""), name, payload.get("glob"))
    if act in {"read", "read_file"}:
        return read_file(
            settings,
            str(payload.get("path") or ""),
            name,
            int(payload.get("start") or 1),
            int(payload["end"]) if payload.get("end") not in (None, "") else None,
        )
    if act in {"preview", "preview_edit"}:
        return preview_edit(settings, str(payload.get("path") or ""), str(payload.get("old") or ""), str(payload.get("new") or ""), name)
    if act in {"edit", "apply", "patch"}:
        return apply_edit(settings, str(payload.get("path") or ""), str(payload.get("old") or ""), str(payload.get("new") or ""), name)
    if act in {"diff", "git_diff"}:
        return git_diff(settings, name, payload.get("path"))
    if act in {"branch", "checkout"}:
        return git_branch(settings, str(payload.get("branch") or ""), name, bool(payload.get("create")))
    if act == "commit":
        paths = payload.get("paths")
        return git_commit(settings, str(payload.get("message") or ""), name, paths if isinstance(paths, list) else None)
    if act in {"reset", "reset_hard"}:
        return git_reset_hard(settings, name, bool(payload.get("approve")))
    if act in {"test", "tests", "check", "build"}:
        return run_checks(settings, name, str(payload.get("suite") or "auto"), int(payload.get("timeout") or DEFAULT_TIMEOUT))
    raise CodexError(f"непознато действие: {act}")


def _clone_or_copy(settings: Settings, source: str, target: Path) -> None:
    raw = source.strip()
    if target.exists() and any(target.iterdir()):
        raise CodexError("хранилището вече съществува")
    target.parent.mkdir(parents=True, exist_ok=True)
    if raw.startswith(("http://", "https://")):
        try:
            assert_safe_url(raw)
        except SSRFError as exc:
            raise CodexError(str(exc)) from exc
        _run_git_clone(raw, target)
        return
    origin = _local_source(settings, raw)
    if origin == target or _is_relative_to(target, origin):
        raise CodexError("източникът и целта не могат да съвпадат")
    if (origin / ".git").exists():
        _run_git_clone(str(origin), target)
    elif origin.is_dir():
        shutil.copytree(origin, target, ignore=shutil.ignore_patterns(*SKIP_DIRS, ".env", ".env.*"))
        if not (target / ".git").exists():
            _git(target, ["init", "-b", "main"])
            _ensure_identity(target)
            _git(target, ["add", "-A"])
            _unstage_secrets(target)
            _git(target, ["commit", "-m", "chore: import local folder"])
    else:
        raise CodexError("източникът трябва да е локална папка или git хранилище")
    _scrub_secrets(target)


def _local_source(settings: Settings, raw: str) -> Path:
    workspace = settings.onyx_workspace_dir.resolve()
    candidate = Path(raw)
    resolved = candidate.resolve() if candidate.is_absolute() else (workspace / raw).resolve()
    if not _is_relative_to(resolved, workspace):
        raise CodexError("clone е позволен само от локалната папка на агента")
    if not resolved.exists():
        raise CodexError("локалният източник липсва")
    _assert_not_system(resolved)
    return resolved


def _need_repo(settings: Settings, name: str | None) -> Path:
    repo = repo_dir(settings, name)
    if not repo.is_dir() or not (repo / ".git").exists():
        raise CodexError("няма отворено Codex хранилище; първо open или clone")
    return repo


def _inside_repo(repo: Path, candidate: str) -> Path:
    raw = (candidate or "").strip() or "."
    if raw.startswith("/") or raw.startswith("~"):
        raise CodexError("абсолютни пътища не се приемат")
    try:
        target = resolve_inside(repo, raw)
    except DocumentError as exc:
        raise CodexError(str(exc)) from exc
    _assert_not_system(target)
    return target


def _assert_readable(path: Path) -> None:
    if not path.is_file():
        raise CodexError(f"файлът липсва: {path.name}")
    if _is_secret(path):
        raise CodexError("този файл е тайна и не се чете")
    if path.stat().st_size > MAX_FILE_BYTES:
        raise CodexError("файлът е твърде голям")


def _assert_not_system(path: Path) -> None:
    resolved = path.resolve()
    blocked = [Path("/etc"), Path("/root"), Path("/proc"), Path("/sys"), Path("/dev"), Path("/boot"), Path.home() / ".ssh"]
    for item in blocked:
        try:
            resolved.relative_to(item)
            raise CodexError("системни файлове не се пипат")
        except ValueError:
            continue
        except CodexError:
            raise


def _is_secret(path: Path) -> bool:
    name = path.name.lower()
    if name in SECRET_NAMES or name.startswith(".env"):
        return True
    return path.suffix.lower() in SECRET_SUFFIXES


def _safe_repo_name(name: str | None) -> str:
    cleaned = (name or "repo").strip()
    if not SAFE_NAME.match(cleaned) or cleaned in {".", ".."}:
        raise CodexError("невалидно име на хранилище")
    return cleaned


def _active_name(settings: Settings) -> str:
    marker = workspace_root(settings) / ".active"
    if marker.is_file():
        value = marker.read_text(encoding="utf-8").strip()
        if SAFE_NAME.match(value):
            return value
    repos = _list_repos(settings)
    return repos[0] if repos else "repo"


def _set_active(settings: Settings, name: str) -> None:
    (workspace_root(settings) / ".active").write_text(name, encoding="utf-8")


def _list_repos(settings: Settings) -> list[str]:
    root = workspace_root(settings)
    return sorted(item.name for item in root.iterdir() if item.is_dir() and (item / ".git").exists())


def _changed_files(porcelain: str) -> list[dict[str, str]]:
    rows = []
    for line in porcelain.splitlines():
        if not line or line.startswith("##"):
            continue
        code, path = line[:2], line[3:] if len(line) > 3 else line
        rows.append({"code": code.strip() or code, "path": path.strip()})
    return rows


def _entry(repo: Path, item: Path) -> dict[str, Any]:
    rel = str(item.relative_to(repo))
    return {"path": rel, "kind": "dir" if item.is_dir() else "file", "bytes": item.stat().st_size if item.is_file() else 0}


def _ripgrep(repo: Path, query: str, glob: str | None) -> list[dict[str, Any]]:
    command = ["rg", "--line-number", "--no-heading", "--color", "never", "--max-count", "20", "-e", query]
    if glob:
        command.extend(["--glob", glob])
    command.append(".")
    completed = subprocess.run(command, cwd=repo, capture_output=True, text=True, timeout=15, check=False)
    matches = []
    for line in completed.stdout.splitlines():
        path, _, rest = line.partition(":")
        number, _, text = rest.partition(":")
        if path and number.isdigit() and not _is_secret(repo / path):
            matches.append({"path": path, "line": int(number), "text": text[:400]})
    return matches


def _python_search(repo: Path, query: str, glob: str | None) -> list[dict[str, Any]]:
    matches = []
    pattern = glob or "*"
    for path in repo.rglob(pattern):
        if not path.is_file() or any(part in SKIP_DIRS for part in path.relative_to(repo).parts) or _is_secret(path):
            continue
        try:
            lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        for index, text in enumerate(lines, start=1):
            if query in text:
                matches.append({"path": str(path.relative_to(repo)), "line": index, "text": text[:400]})
                if len(matches) >= MAX_SEARCH:
                    return matches
    return matches


def _symbols(text: str, suffix: str) -> list[dict[str, Any]]:
    symbols = []
    if suffix == ".py":
        for index, line in enumerate(text.splitlines(), start=1):
            match = re.match(r"\s*(def|class)\s+([A-Za-z_][A-Za-z0-9_]*)", line)
            if match:
                symbols.append({"kind": match.group(1), "name": match.group(2), "line": index})
    else:
        for index, line in enumerate(text.splitlines(), start=1):
            match = re.match(r"\s*(export\s+)?(async\s+)?(function|class|const|let)\s+([A-Za-z_][A-Za-z0-9_]*)", line)
            if match:
                symbols.append({"kind": match.group(3), "name": match.group(4), "line": index})
    return symbols[:80]


def _unified(path: str, before: str, after: str) -> str:
    import difflib

    return "".join(
        difflib.unified_diff(
            before.splitlines(keepends=True),
            after.splitlines(keepends=True),
            fromfile=f"a/{path}",
            tofile=f"b/{path}",
        )
    )[:MAX_DIFF]


def _detect_jobs(repo: Path, suite: str) -> list[tuple[str, list[str]]]:
    wanted = (suite or "auto").strip().lower()
    jobs: list[tuple[str, list[str]]] = []
    python = sys.executable
    if wanted in {"auto", "pytest", "test"} and (
        (repo / "pytest.ini").exists()
        or (repo / "pyproject.toml").exists()
        or any(repo.glob("test_*.py"))
        or (repo / "tests").is_dir()
    ):
        jobs.append(("pytest", [python, "-m", "pytest", "-q"]))
    package = repo / "package.json"
    scripts = {}
    if package.is_file():
        try:
            scripts = json.loads(package.read_text(encoding="utf-8")).get("scripts") or {}
        except json.JSONDecodeError:
            scripts = {}
    if wanted in {"auto", "npm", "test"} and "test" in scripts:
        jobs.append(("npm test", ["npm", "test", "--silent"]))
    if wanted in {"auto", "tsc", "typecheck"} and ((repo / "tsconfig.json").exists() or "typecheck" in scripts):
        jobs.append(("tsc", ["npx", "tsc", "--noEmit"]))
    if wanted in {"auto", "build"} and "build" in scripts:
        jobs.append(("npm run build", ["npm", "run", "build"]))
    if wanted == "pytest":
        return [job for job in jobs if job[0] == "pytest"] or [("pytest", [python, "-m", "pytest", "-q"])]
    if wanted in {"npm", "test"} and wanted != "auto":
        return [job for job in jobs if job[0] in {"pytest", "npm test"}]
    if wanted in {"tsc", "typecheck"}:
        return [job for job in jobs if job[0] == "tsc"] or [("tsc", ["npx", "tsc", "--noEmit"])]
    if wanted == "build":
        return [job for job in jobs if job[0] == "npm run build"] or [("npm run build", ["npm", "run", "build"])]
    return jobs


def _run(command: list[str], cwd: Path, timeout: int) -> dict[str, Any]:
    try:
        completed = subprocess.run(
            command,
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=max(5, min(int(timeout or DEFAULT_TIMEOUT), 180)),
            check=False,
            env={**os.environ, "CI": "1", "PYTHONUNBUFFERED": "1"},
        )
        return {
            "returncode": completed.returncode,
            "stdout": (completed.stdout or "")[-MAX_OUTPUT:],
            "stderr": (completed.stderr or "")[-MAX_OUTPUT:],
            "timed_out": False,
        }
    except subprocess.TimeoutExpired as exc:
        return {
            "returncode": 124,
            "stdout": ((exc.stdout or b"") if isinstance(exc.stdout, bytes) else (exc.stdout or ""))[-MAX_OUTPUT:]
            if not isinstance(exc.stdout, bytes)
            else (exc.stdout or b"").decode("utf-8", "replace")[-MAX_OUTPUT:],
            "stderr": "времето за проверката изтече",
            "timed_out": True,
        }


def _summarize(label: str, outcome: dict[str, Any]) -> str:
    blob = f"{outcome['stdout']}\n{outcome['stderr']}"
    match = re.search(r"(\d+)\s+passed", blob)
    failed = re.search(r"(\d+)\s+failed", blob)
    if outcome["timed_out"]:
        return f"{label}: timeout"
    if outcome["returncode"] == 0:
        return f"{label}: pass" + (f" ({match.group(1)} passed)" if match else "")
    extra = []
    if match:
        extra.append(f"{match.group(1)} passed")
    if failed:
        extra.append(f"{failed.group(1)} failed")
    return f"{label}: fail" + (f" ({', '.join(extra)})" if extra else "")


def _extract_errors(log: str) -> list[str]:
    rows = []
    for line in log.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if re.search(r"(FAILED|ERROR|Error:|AssertionError|E\s+|npm ERR|error TS)", stripped):
            rows.append(stripped[:400])
        if len(rows) >= 30:
            break
    return rows


def _git(repo: Path, args: list[str], check: bool = True, allow_hard: bool = False) -> str:
    if not args or args[0].startswith("-"):
        raise CodexError("невалидна git команда")
    blocked = [flag for flag in BLOCKED_GIT if flag not in {"push", "--hard"} or (flag == "--hard" and not allow_hard)]
    if any(flag in args for flag in blocked):
        raise CodexError("тази git команда е забранена")
    if args[0] in {"push", "filter-branch", "rebase"}:
        raise CodexError("force-push и пренаписване на историята са забранени")
    completed = subprocess.run(
        ["git", "-c", "safe.directory=*", *args],
        cwd=repo,
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
        env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
    )
    if check and completed.returncode != 0:
        raise CodexError((completed.stderr or completed.stdout or "git грешка").strip()[:500])
    return completed.stdout or ""


def _run_git_clone(source: str, target: Path) -> None:
    completed = subprocess.run(
        ["git", "clone", "--", source, str(target)],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
        env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
    )
    if completed.returncode != 0:
        raise CodexError((completed.stderr or "clone не успя").strip()[:500])
    _ensure_identity(target)


def _ensure_identity(repo: Path) -> None:
    name = subprocess.run(["git", "config", "user.name"], cwd=repo, capture_output=True, text=True, check=False)
    email = subprocess.run(["git", "config", "user.email"], cwd=repo, capture_output=True, text=True, check=False)
    if not (name.stdout or "").strip():
        subprocess.run(["git", "config", "user.name", "Onyx Codex"], cwd=repo, check=False)
    if not (email.stdout or "").strip():
        subprocess.run(["git", "config", "user.email", "onyx-codex@localhost"], cwd=repo, check=False)


def _unstage_secrets(repo: Path) -> None:
    names = _git(repo, ["diff", "--cached", "--name-only"], check=False).splitlines()
    for item in names:
        if _is_secret(repo / item):
            _git(repo, ["reset", "HEAD", "--", item], check=False)


def _scrub_secrets(repo: Path) -> None:
    for path in repo.rglob("*"):
        if path.is_file() and _is_secret(path):
            path.unlink()


def _read_last_tests(repo: Path) -> dict[str, Any] | None:
    path = repo / ".git" / "onyx-codex-tests.json"
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) else None


def _write_last_tests(repo: Path, report: dict[str, Any]) -> None:
    path = repo / ".git" / "onyx-codex-tests.json"
    path.write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")


def _local_models(settings: Settings) -> list[str]:
    try:
        import httpx

        response = httpx.get(f"{settings.ollama_url.rstrip('/')}/api/tags", timeout=1.5)
        response.raise_for_status()
        models = response.json().get("models") or []
        return [str(item.get("name") or "") for item in models if isinstance(item, dict)]
    except Exception:
        return []


def _normalize_model(name: str) -> str:
    return (name or "").strip()


def _is_relative_to(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False
