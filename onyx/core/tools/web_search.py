"""Search through local SearXNG only."""

from __future__ import annotations

from typing import Any

import httpx

from core.config import Settings
from core.tools.page_date import read_date

NO_ANSWER = "Търсачката на сървъра не отговори. Опитай пак след малко."
BAD_ANSWER = "Търсачката на сървъра върна неразбираем отговор. Настройката ѝ трябва да се провери."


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
    except httpx.HTTPStatusError as exc:
        # 403 е изключеният JSON формат, 429 е ограничителят на самата търсачка.
        raise WebSearchError(BAD_ANSWER if exc.response.status_code in {403, 404} else NO_ANSWER) from exc
    except httpx.HTTPError as exc:
        raise WebSearchError(NO_ANSWER) from exc
    except ValueError as exc:
        raise WebSearchError(BAD_ANSWER) from exc
    if not isinstance(data, dict):
        raise WebSearchError(BAD_ANSWER)

    results = []
    for item in data.get("results") or []:
        if not isinstance(item, dict):
            continue
        results.append(
            {
                "title": item.get("title") or "",
                "url": item.get("url") or "",
                "snippet": item.get("content") or item.get("snippet") or "",
                "published_date": read_date(item.get("publishedDate") or item.get("pubdate")),
            }
        )
        if len(results) >= max(1, min(limit, 10)):
            break
    return {
        "query": q,
        "results": results,
        "unresponsive_engines": _silent_engines(data.get("unresponsive_engines")),
        "source": "searxng-local",
    }


def _silent_engines(raw: Any) -> list[str]:
    """The names of the search engines that did not answer. SearXNG gives [[name, reason], …]."""
    names = [str(item[0] if isinstance(item, (list, tuple)) and item else item) for item in raw or []]
    return list(dict.fromkeys(name for name in names if name))[:20]
