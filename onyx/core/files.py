"""Workspace file upload/download with path-traversal protection."""

from __future__ import annotations

import filecmp
import shutil
import threading
from pathlib import Path
from typing import BinaryIO
from uuid import uuid4

from core.config import Settings
from core.tools.documents import DocumentError, resolve_inside

# Две снимки с едно име, пратени заедно, не бива да си вземат едно и също място.
_naming = threading.Lock()


def save_upload(settings: Settings, filename: str, source: BinaryIO, folder: Path | None = None) -> dict[str, str | int]:
    root = settings.onyx_workspace_dir.resolve()
    uploads = (folder or root / "uploads").resolve()
    uploads.mkdir(parents=True, exist_ok=True)
    safe_name = Path(filename).name
    if not safe_name or safe_name != Path(filename).name or ".." in filename:
        raise DocumentError("невалидно име на файл")
    target = resolve_inside(uploads, safe_name)
    number = 2
    part = uploads / f".{uuid4().hex}.part"
    try:
        with part.open("xb") as handle:
            shutil.copyfileobj(source, handle, 1024 * 1024)
        with _naming:
            while target.exists() and not filecmp.cmp(part, target, shallow=False):
                # Друг файл със същото име остава непокътнат.
                target = resolve_inside(uploads, f"{Path(safe_name).stem}-{number}{Path(safe_name).suffix}")
                number += 1
            part.replace(target)
    finally:
        part.unlink(missing_ok=True)
    path = target.relative_to(root) if target.is_relative_to(root) else Path(target.name)
    return {"path": str(path), "bytes": target.stat().st_size}


def resolve_download(settings: Settings, relative_path: str) -> Path:
    root = settings.onyx_workspace_dir.resolve()
    target = resolve_inside(root, relative_path)
    if not target.is_file():
        raise DocumentError("файлът липсва в папката на този агент")
    return target
