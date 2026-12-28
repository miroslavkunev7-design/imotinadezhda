"""Workspace file upload/download with path-traversal protection."""

from __future__ import annotations

from pathlib import Path

from core.config import Settings
from core.memory.markdown_sync import atomic_write
from core.tools.documents import DocumentError, resolve_inside

MEMORY_MARKDOWN_FILES = ("profile.md", "projects.md", "decisions.md")


def save_upload(settings: Settings, filename: str, content: bytes) -> dict[str, str | int]:
    root = settings.onyx_workspace_dir.resolve()
    uploads = (root / "uploads").resolve()
    uploads.mkdir(parents=True, exist_ok=True)
    safe_name = Path(filename).name
    if not safe_name or safe_name != Path(filename).name or ".." in filename:
        raise DocumentError("невалидно име на файл")
    target = resolve_inside(uploads, safe_name)
    target.write_bytes(content)
    return {"path": str(target.relative_to(root)), "bytes": len(content)}


def resolve_download(settings: Settings, relative_path: str) -> Path:
    root = settings.onyx_workspace_dir.resolve()
    target = resolve_inside(root, relative_path)
    if not target.is_file():
        raise DocumentError("файлът липсва")
    return target


def resolve_memory_markdown(settings: Settings, filename: str) -> Path:
    if filename not in MEMORY_MARKDOWN_FILES:
        raise DocumentError("позволени са само profile.md, projects.md и decisions.md")
    root = settings.onyx_memory_dir.resolve()
    root.mkdir(parents=True, exist_ok=True)
    return resolve_inside(root, filename)


def read_memory_markdown(settings: Settings, filename: str) -> dict[str, str]:
    path = resolve_memory_markdown(settings, filename)
    content = path.read_text(encoding="utf-8") if path.is_file() else ""
    return {"name": filename, "content": content}


def write_memory_markdown(settings: Settings, filename: str, content: str) -> dict[str, str]:
    path = resolve_memory_markdown(settings, filename)
    atomic_write(path, content)
    return {"name": filename, "content": content}
