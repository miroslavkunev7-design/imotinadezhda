"""What Ted cannot do from inside a page, done for real on this server: open a page of the web and run a command.

Ted keeps his cloud computer (its files, its rules, the question to the owner before every command) and hands over the
command together with the files of his home folder. It runs in the same locked container as every other code here:
no network, no secrets, one folder that is a copy. What changed goes back, and the copy is deleted.
Also here: the page of Ted itself at /ted/, from the same address, so no other site stands between him and the model.
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import logging
import re
import secrets
import shutil
import uuid
from collections.abc import Awaitable, Callable
from pathlib import Path, PurePosixPath
from typing import Any

from fastapi import APIRouter, FastAPI, Header, Request
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError

from core.tools.code_sandbox import SandboxError, SandboxUnavailable, run_container, stoppable
from core.tools.ssrf import SSRFError
from core.tools.web_browse import BrowseError, web_browse

log = logging.getLogger("onyx.dot")

HOME = "/home/kapka"
WORK = "/work"
MAX_BODY = 40_000_000
MAX_TREE = 20_000_000
MAX_TREE_FILES = 2_000
MAX_OUT = 200 * 1024
RUN_SECONDS = 60
PAGES_AT_ONCE = asyncio.Semaphore(3)
PAGE_POLICY = (
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
    "media-src 'self' blob:; font-src 'self'; connect-src 'self'; frame-src blob:; worker-src 'self' blob:; "
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
)
_HOME_IN_COMMAND = re.compile(re.escape(HOME) + r"(?=/|$|[\s\"';&|)<>])")


class PageRequest(BaseModel):
    url: str = Field(min_length=1, max_length=2048)
    max_chars: int = Field(default=40_000, ge=500, le=40_000)


class TreeFile(BaseModel):
    path: str = Field(min_length=1, max_length=1000)
    b64: str = ""
    dir: bool = False


class RunRequest(BaseModel):
    command: str = Field(min_length=1, max_length=4000)
    cwd: str = Field(default=HOME, max_length=1000)
    seconds: int = Field(default=RUN_SECONDS, ge=1, le=RUN_SECONDS)
    files: list[TreeFile] = Field(default_factory=list, max_length=MAX_TREE_FILES)


class HandsError(RuntimeError):
    def __init__(self, status: int, code: str, message: str, retryable: bool = False) -> None:
        super().__init__(message)
        self.status, self.code, self.retryable = status, code, retryable

    def answer(self) -> JSONResponse:
        error = {"code": self.code, "message": str(self), "retryable": self.retryable}
        return JSONResponse({"type": "error", "error": error}, status_code=self.status)


def dot_door(settings: Any, session_ok: Callable[[Request], bool]) -> Callable[[Request, str | None], bool]:
    """Who may use the Dot entries: a program with a key, or the owner signed in on a page of this same address."""

    def allowed(request: Request, authorization: str | None) -> bool:
        given = (authorization or "").removeprefix("Bearer ").strip()
        if given:
            keys = [settings.onyx_site_token, settings.onyx_api_token]
            return any(key and key != "CHANGE_ME" and secrets.compare_digest(given.encode(), key.encode()) for key in keys)
        # Влизането с парола важи само за страница от същия адрес: чужд сайт не може да сложи този ред в заявката.
        return request.headers.get("x-onyx-dot") == "1" and session_ok(request)

    return allowed


# --------------------------------------------------------------------------- a page


async def read_page(body: PageRequest, browse: Callable[[str], Awaitable[dict[str, Any]]]) -> dict[str, Any]:
    async with PAGES_AT_ONCE:
        try:
            got = await browse(body.url)
        except SSRFError as exc:
            raise HandsError(403, "forbidden", str(exc)) from exc
        except BrowseError as exc:
            raise HandsError(502, "upstream", str(exc), retryable=True) from exc
    status = int(got.get("status") or 200)
    if status >= 400:
        code = {401: "forbidden", 403: "forbidden", 404: "not_found", 410: "not_found", 429: "rate_limited"}.get(status, "upstream")
        raise HandsError(502, code, f"Сайтът отговори с грешка {status}.")
    text = str(got.get("text") or "")
    links = [
        {"text": str(link.get("text") or "")[:200], "href": str(link["href"])}
        for link in got.get("links") or []
        if str(link.get("href") or "").startswith(("http://", "https://"))
    ]
    return {
        "url": str(got.get("url") or body.url),
        "title": str(got.get("title") or "")[:300],
        "text": text[: body.max_chars],
        "truncated": len(text) > body.max_chars,
        "links": links,
    }


# --------------------------------------------------------------------------- a command


def _inside(path: str) -> PurePosixPath:
    """A path of Ted's home folder as a path in the copy. Everything else is refused, not guessed."""
    pure = PurePosixPath(path)
    try:
        inner = pure.relative_to(HOME)
    except ValueError as exc:
        raise HandsError(422, "bad_request", "Командите работят само в домашната папка на облачния компютър.") from exc
    if ".." in inner.parts or "\0" in path or "\\" in path:
        raise HandsError(422, "bad_request", "Пътят не е верен.")
    return inner


def _lay_out(files: list[TreeFile], work: Path) -> dict[str, bytes | None]:
    """Writes the copy. @return path inside it → bytes, or None for a folder."""
    before: dict[str, bytes | None] = {}
    size = 0
    for item in files:
        inner = _inside(item.path)
        if not inner.parts:
            continue
        target = work.joinpath(*inner.parts)
        if item.dir:
            target.mkdir(parents=True, exist_ok=True)
            before[inner.as_posix()] = None
            continue
        try:
            data = base64.b64decode(item.b64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise HandsError(422, "bad_request", "Файл от облачния компютър не се чете.") from exc
        size += len(data)
        if size > MAX_TREE:
            raise HandsError(413, "too_long", "Файловете на облачния компютър са твърде големи.")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        before[inner.as_posix()] = data
    # Програмата върви с друг потребител и трябва да може да пише навсякъде в копието.
    for path in [work, *work.rglob("*")]:
        path.chmod(0o777)
    return before


def _changes(before: dict[str, bytes | None], work: Path) -> tuple[list[dict[str, Any]], list[str], str]:
    """What the command left behind. A link could point at a file of the server, so links are never followed."""
    changed: list[dict[str, Any]] = []
    seen: set[str] = set()
    size, note, stack = 0, "", [work]
    while stack:
        for path in sorted(stack.pop().iterdir()):
            name = path.relative_to(work).as_posix()
            if path.is_symlink() or not (path.is_dir() or path.is_file()):
                continue
            seen.add(name)
            if path.is_dir():
                stack.append(path)
                if before.get(name, b"") is not None:
                    changed.append({"path": f"{HOME}/{name}", "dir": True})
                continue
            weight = path.stat().st_size
            if size + weight > MAX_TREE or len(changed) >= MAX_TREE_FILES:
                note = "Част от новите файлове са твърде големи и не са запазени."
                continue
            data = path.read_bytes()
            if name not in before or before[name] != data:
                size += weight
                changed.append({"path": f"{HOME}/{name}", "b64": base64.b64encode(data).decode("ascii")})
    return changed, [f"{HOME}/{name}" for name in before if name not in seen], note


def run_command(settings: Any, body: RunRequest, runner: Any | None = None, stop: Any | None = None) -> dict[str, Any]:
    cwd = _inside(body.cwd)
    runs = settings.onyx_workspace_dir / "runs"
    root = runs / uuid.uuid4().hex
    root.mkdir(parents=True, exist_ok=True)
    try:
        before = _lay_out(body.files, root)
        if cwd.parts and not root.joinpath(*cwd.parts).is_dir():
            raise HandsError(404, "not_found", f"Няма такава папка: {body.cwd}")
        command = _HOME_IN_COMMAND.sub(WORK, body.command)
        # Папката на работа и домашната папка идват като отделни думи: в самата команда нищо не се лепи.
        script = 'cd "$1" && export HOME=/work && eval "$2"'
        program = ["bash", "-c", script, "ted", f"{WORK}/{cwd.as_posix()}" if cwd.parts else WORK, command]
        try:
            done = run_container(settings, root, program, seconds=body.seconds, runner=runner, stop=stop)
        except SandboxUnavailable as exc:
            raise HandsError(503, "unavailable", str(exc)) from exc
        except SandboxError as exc:
            raise HandsError(429, "busy", str(exc), retryable=True) from exc
        files, removed, note = _changes(before, root)
    finally:
        shutil.rmtree(root, ignore_errors=True)
    out, err = (text.replace(f"{WORK}/", f"{HOME}/") for text in (done.stdout, done.stderr))
    notes = "\n".join(part for part in (err, done.note, note) if part)
    return {
        "exit_code": done.returncode,
        "stdout": out[-MAX_OUT:],
        "stderr": notes[-MAX_OUT:],
        "truncated": len(out) > MAX_OUT or len(notes) > MAX_OUT,
        "files": files,
        "removed": removed,
    }


# --------------------------------------------------------------------------- the addresses


def build_dot_hands_router(
    settings: Any, session_ok: Callable[[Request], bool], *, browse: Any | None = None, runner: Any | None = None
) -> APIRouter:
    router = APIRouter()
    allowed = dot_door(settings, session_ok)

    async def default_browse(url: str) -> dict[str, Any]:
        return await web_browse(url, chromium=settings.onyx_chromium_path)

    async def read(request: Request, authorization: str | None, kind: type[BaseModel], limit: int) -> Any:
        if not allowed(request, authorization):
            raise HandsError(401, "auth", "Влез в Onyx 7.3.")
        raw = bytearray()
        async for chunk in request.stream():
            raw += chunk
            if len(raw) > limit:
                raise HandsError(413, "too_long", "Заявката е твърде голяма.")
        try:
            return kind.model_validate_json(bytes(raw))
        except ValidationError as exc:
            raise HandsError(422, "bad_request", "Невалидна заявка.") from exc

    @router.post("/api/v1/dot/page")
    async def page(request: Request, authorization: str | None = Header(default=None)) -> Any:
        try:
            return await read_page(await read(request, authorization, PageRequest, 16_000), browse or default_browse)
        except HandsError as exc:
            return exc.answer()

    @router.post("/api/v1/dot/run")
    async def run(request: Request, authorization: str | None = Header(default=None)) -> Any:
        try:
            body = await read(request, authorization, RunRequest, MAX_BODY)
            return await stoppable(run_command, settings, body, runner=runner)
        except HandsError as exc:
            return exc.answer()

    return router


class _TedFiles(StaticFiles):
    """The page of Ted. A new version shows at once: the browser asks each time and gets a short "same as before"."""

    async def get_response(self, path: str, scope: Any) -> Any:
        response = await super().get_response(path, scope)
        response.headers["Content-Security-Policy"] = PAGE_POLICY
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Cache-Control"] = "no-cache"
        return response


def mount_ted(app: FastAPI, folder: Path) -> bool:
    """Ted at /ted/. Without his files the server starts as before."""
    if not (Path(folder) / "index.html").is_file():
        return False

    @app.get("/ted", include_in_schema=False)
    async def ted() -> RedirectResponse:
        return RedirectResponse("/ted/")

    app.mount("/ted", _TedFiles(directory=str(folder), html=True), name="ted")
    return True
