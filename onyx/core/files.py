"""Workspace file upload/download with path-traversal protection."""

from __future__ import annotations

from pathlib import Path

from core.config import Settings
from core.tools.documents import DocumentError, resolve_inside


def save_upload(settings: Settings, filename: str, content: bytes) -> dict[str, str | int]:
    root = settings.onyx_workspace_dir.resolve()
    uploads = (root / "uploads").resolve()
    uploads.mkdir(parents=True, exist_ok=True)
    safe_name = Path(filename).name
    if not safe_name or safe_name != Path(filename).name or ".." in filename:
        raise DocumentError("невалидно име на файл")
    target = resolve_inside(uploads, safe_name)
    number = 2
    while target.exists() and target.read_bytes() != content:
        # Друг файл със същото име остава непокътнат.
        target = resolve_inside(uploads, f"{Path(safe_name).stem}-{number}{Path(safe_name).suffix}")
        number += 1
    target.write_bytes(content)
    return {"path": str(target.relative_to(root)), "bytes": len(content)}


def resolve_download(settings: Settings, relative_path: str) -> Path:
    root = settings.onyx_workspace_dir.resolve()
    target = resolve_inside(root, relative_path)
    if not target.is_file():
        raise DocumentError("файлът липсва")
    return target
