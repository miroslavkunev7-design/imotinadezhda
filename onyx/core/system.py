"""Local system stats from psutil and Ollama."""

from __future__ import annotations

from typing import Any

import httpx
import psutil

from core.config import Settings


async def system_stats(settings: Settings) -> dict[str, Any]:
    memory = psutil.virtual_memory()
    disk = psutil.disk_usage("/")
    ollama: dict[str, Any] = {"ok": False, "models": []}
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(settings.ollama_url.rstrip("/") + "/api/ps")
            response.raise_for_status()
            data = response.json()
            ollama = {"ok": True, "models": data.get("models") or []}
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
