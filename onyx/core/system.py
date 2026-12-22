"""Local system stats from psutil and Ollama."""

from __future__ import annotations

from typing import Any

import httpx
import psutil

from core.config import Settings
from core.effort import LEVELS, model_of, plain_name
from core.naming import PUBLIC_MODEL


def _loaded(row: dict[str, Any], settings: Settings) -> dict[str, Any]:
    """What stands in the memory, called by what it does and not by its internal name."""
    name = plain_name(row.get("name") or row.get("model"))
    levels = [level.title for level in LEVELS if plain_name(model_of(settings, level)) == name]
    helpers = {
        settings.onyx_embed_model: "търсене в паметта",
        settings.onyx_vision_model: "снимки и екрани",
        settings.onyx_coder_model: "код",
    }
    work = ("ниво " + " и ".join(levels)) if levels else helpers.get(name, "разговор")
    return {key: row.get(key) for key in ("size", "size_vram", "expires_at") if key in row} | {"name": f"{PUBLIC_MODEL} · {work}"}


async def system_stats(settings: Settings) -> dict[str, Any]:
    memory = psutil.virtual_memory()
    disk = psutil.disk_usage("/")
    ollama: dict[str, Any] = {"ok": False, "models": []}
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(settings.ollama_url.rstrip("/") + "/api/ps")
            response.raise_for_status()
            data = response.json()
            ollama = {"ok": True, "models": [_loaded(row, settings) for row in data.get("models") or []]}
    except httpx.HTTPError:
        ollama = {"ok": False, "models": []}
    return {
        "cpu_percent": psutil.cpu_percent(interval=0.0),
        "memory": {
            "total": memory.total,
            "used": memory.used,
            "percent": memory.percent,
        },
        "disk": {
            "total": disk.total,
            "used": disk.used,
            "percent": disk.percent,
        },
        "ollama": ollama,
        "agent_name": settings.onyx_agent_name,
        "version": settings.onyx_agent_version,
    }
