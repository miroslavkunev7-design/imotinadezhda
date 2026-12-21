"""Search through local SearXNG only."""

from __future__ import annotations

from typing import Any

import httpx

from core.config import Settings


class WebSearchError(RuntimeError):
    pass


async def web_search(settings: Settings, query: str, limit: int = 5) -> dict[str, Any]:
    q = (query or "").strip()
    if not q:
        raise WebSearchError("празна заявка за търсене")
    url = settings.onyx_searxng_url.rstrip("/") + "/search"
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            response = await client.get(url, params={"q": q, "format": "json"})
            response.raise_for_status()
            data = response.json()
    except httpx.HTTPError as exc:
        raise WebSearchError(f"локалният SearXNG не отговори: {exc}") from exc

    results = []
    for item in data.get("results") or []:
        results.append(
            {
                "title": item.get("title") or "",
                "url": item.get("url") or "",
                "snippet": item.get("content") or item.get("snippet") or "",
            }
        )
        if len(results) >= max(1, min(limit, 10)):
            break
    return {"query": q, "results": results, "source": "searxng-local"}
