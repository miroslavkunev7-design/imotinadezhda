"""Which logo and avatar files the Studio folder really has. The brand files live on the server, not in git."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

STUDIO = Path(__file__).resolve().parents[1] / "studio"
IMAGES = {".svg", ".png", ".webp", ".jpg", ".jpeg", ".ico", ".avif"}


def read_branding(studio: Path = STUDIO) -> dict[str, Any]:
    # dist се показва на живо, public е изходното място. Първата папка с файлове печели.
    roots = [studio / "dist", studio / "public"]
    brand = next((files for root in roots if (files := _images(root, "brand"))), [])
    avatars = next((rows for root in roots if (rows := _avatars(root))), [])
    return {"logo": _pick(brand, ("logo", "wordmark", "horizontal")), "mark": _pick(brand, ("mark", "icon", "symbol", "favicon")), "brand": brand, "avatars": avatars}


def _images(root: Path, folder: str) -> list[str]:
    base = root / folder
    if not base.is_dir():
        return []
    return sorted(f"/{path.relative_to(root).as_posix()}" for path in base.rglob("*") if path.suffix.lower() in IMAGES)


def _pick(files: list[str], names: tuple[str, ...]) -> str | None:
    """The best match by name; vector files first."""
    ranked = sorted(files, key=lambda path: (not path.endswith(".svg"), len(path)))
    return next((path for name in names for path in ranked if name in Path(path).stem.lower()), None)


def _avatars(root: Path) -> list[dict[str, str]]:
    files = _images(root, "avatars")
    known: dict[str, dict[str, Any]] = {}
    try:
        manifest = json.loads((root / "avatars" / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        manifest = []
    if isinstance(manifest, dict):
        manifest = next((value for value in manifest.values() if isinstance(value, list)), [])
    for item in manifest if isinstance(manifest, list) else []:
        source = item if isinstance(item, str) else next((item[key] for key in ("src", "file", "path", "url", "id") if isinstance(item, dict) and item.get(key)), "")
        known[Path(str(source)).stem] = item if isinstance(item, dict) else {}
    rows = []
    for number, src in enumerate(files, 1):
        stem = Path(src).stem
        info = known.get(stem, {})
        text = f"{info.get('group') or info.get('style') or info.get('theme') or ''} {src}".lower()
        group = next((name for name in ("cyber", "ice") if name in text), "")
        rows.append({"src": src, "label": str(info.get("label") or info.get("name") or info.get("title") or f"Аватар {number}"), "group": group})
    return rows
