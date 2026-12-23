"""Routes of the file library: search, rename, delete, bring back, a picture of a page, and the templates."""

from __future__ import annotations

import asyncio
import hashlib
import io
import threading
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

from core.config import Settings
from core.library import FileLibrary, rename_file, restore_file, shown_kind, trash_file
from core.tools import doc_blocks, doc_office, doc_pdf, doc_templates
from core.tools.doc_io import DocumentError, source_file, workspace_paths

PREVIEW_SIDE = 1400


class RenameRequest(BaseModel):
    path: str = Field(min_length=1, max_length=1000)
    name: str = Field(min_length=1, max_length=200)
    agent_id: UUID | None = None


class PathRequest(BaseModel):
    path: str = Field(min_length=1, max_length=1000)
    agent_id: UUID | None = None


class RestoreRequest(BaseModel):
    trash: str = Field(min_length=1, max_length=80)
    agent_id: UUID | None = None


class FillRequest(BaseModel):
    template: str = Field(min_length=1, max_length=200)
    values: dict[str, Any] = Field(default_factory=dict)
    kind: str = Field(default="docx", max_length=8)
    output_name: str | None = Field(default=None, max_length=200)
    agent_id: UUID | None = None


class CopyRequest(BaseModel):
    template: str = Field(min_length=1, max_length=200)
    agent_id: UUID | None = None


async def attempt(work: Callable[..., Any], *arguments: Any, **named: Any) -> Any:
    """Slow work in a thread; a problem with the file comes back in Bulgarian and not as a server error."""
    try:
        return await asyncio.to_thread(work, *arguments, **named)
    except DocumentError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def files_router(library: FileLibrary, files_for: Callable[[Any], Settings], require_auth: Callable[..., None]) -> APIRouter:
    router = APIRouter(prefix="/api", dependencies=[Depends(require_auth)])

    @router.get("/files/search")
    async def search_files(q: str = Query(default="", max_length=300), kind: str = Query(default="", max_length=40), limit: int = Query(default=30, ge=1, le=50), agent_id: str | None = None) -> dict[str, Any]:
        files_for(agent_id)
        try:
            return {"ok": True, **await library.search(agent_id, q, kind, limit)}
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @router.post("/files/rename")
    async def rename(body: RenameRequest) -> dict[str, Any]:
        return {"ok": True, "file": await attempt(rename_file, files_for(body.agent_id), body.path, body.name)}

    @router.post("/files/delete")
    async def delete(body: PathRequest) -> dict[str, Any]:
        return {"ok": True, **await attempt(trash_file, files_for(body.agent_id), body.path)}

    @router.post("/files/restore")
    async def restore(body: RestoreRequest) -> dict[str, Any]:
        return {"ok": True, "file": await attempt(restore_file, files_for(body.agent_id), body.trash)}

    @router.get("/files/preview")
    async def preview(path: str = Query(min_length=1), page: int = Query(default=1, ge=1, le=2000), agent_id: str | None = None) -> Response:
        picture = await attempt(page_preview, files_for(agent_id), path, page)
        return FileResponse(picture, media_type="image/png", headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=60"})

    @router.get("/documents/templates")
    async def templates(agent_id: str | None = None) -> dict[str, Any]:
        return {"ok": True, "templates": await attempt(doc_templates.list_templates, files_for(agent_id))}

    @router.post("/documents/templates")
    async def add_template(file: UploadFile = File(...), agent_id: str | None = None, form_agent_id: str | None = Form(default=None, alias="agent_id")) -> dict[str, Any]:
        return {"ok": True, "template": await attempt(doc_templates.save_template, files_for(agent_id or form_agent_id), file.filename or "", file.file)}

    @router.post("/documents/templates/copy")
    async def copy_template(body: CopyRequest) -> dict[str, Any]:
        return {"ok": True, **await attempt(doc_templates.template_copy, files_for(body.agent_id), body.template)}

    @router.post("/documents/templates/fill")
    async def fill_template(body: FillRequest, tasks: BackgroundTasks) -> dict[str, Any]:
        result = await attempt(doc_templates.fill_template, files_for(body.agent_id), body.template, body.values, body.output_name, body.kind)
        tasks.add_task(library.keep_up, [str(body.agent_id) if body.agent_id else None])
        return {"ok": True, **result}

    return router


def folder_entries(folder: Path) -> list[dict[str, Any]]:
    """What the person sees in a folder: size and date of a file, without hidden files and databases."""
    entries = []
    for child in sorted(folder.iterdir(), key=lambda item: item.name.lower()):
        if child.name.startswith((".", "~$")) or ".sqlite" in child.name:
            continue
        if child.is_dir():
            entries.append({"name": child.name, "type": "dir"})
            continue
        info = child.stat()
        entries.append({"name": child.name, "type": "file", "bytes": info.st_size, "modified": datetime.fromtimestamp(info.st_mtime, timezone.utc).isoformat(timespec="seconds")})
    return entries


def page_preview(settings: Settings, path: str, page: int = 1) -> Path:
    """A PNG of one page of a PDF, a Word document, a table or a deck, or of a photo. Kept until the file changes."""
    source = source_file(settings, path)
    info = source.stat()
    folder = workspace_paths(settings)["root"] / ".cache" / "preview"
    folder.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha256(f"{path}|{info.st_size}|{info.st_mtime_ns}".encode()).hexdigest()[:32]
    target = folder / f"{key}-{page}.png"
    if target.is_file():
        return target
    kind = shown_kind(source)
    if kind in {"png", "jpg", "jpeg", "webp", "heic", "heif"}:
        picture = doc_blocks.open_picture(source.read_bytes())
        picture.thumbnail((PREVIEW_SIDE, PREVIEW_SIDE))
        picture = picture.convert("RGBA" if picture.mode in {"RGBA", "LA", "P"} else "RGB")
    else:
        shown = source
        if kind != "pdf":
            if kind not in {"docx", "doc", "odt", "rtf", "xlsx", "xls", "ods", "pptx", "ppt", "odp"}:
                raise DocumentError("за този вид файл няма преглед")
            shown = folder / f"{key}.pdf"
            if not shown.is_file():
                doc_office.office_convert(source, _part(shown))
                _part(shown).replace(shown)
        picture = doc_pdf.page_picture(shown, page, side=PREVIEW_SIDE)
    data = io.BytesIO()
    picture.save(data, "PNG")
    _part(target).write_bytes(data.getvalue())
    _part(target).replace(target)
    _tidy(folder)
    return target


def _part(target: Path) -> Path:
    """Written aside first, so two people who open the same page never get half a picture."""
    return target.with_name(f"part{threading.get_ident()}-{target.name}")


def _tidy(folder: Path, most: int = 200) -> None:
    old = sorted((item for item in folder.iterdir() if item.is_file()), key=lambda item: item.stat().st_mtime)[:-most]
    for item in old:
        item.unlink(missing_ok=True)
