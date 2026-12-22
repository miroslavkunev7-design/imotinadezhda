"""A PDF behind a link: downloaded through the network guard with a size and a time limit, then read on this machine."""

from __future__ import annotations

import asyncio
import re
from collections.abc import Iterable
from typing import Any
from urllib.parse import unquote, urlparse

import httpx

from core.file_text import MAX_BYTES, FileTextError, read_file_text
from core.tools.page_date import page_date
from core.tools.web_browse import BrowseError

DOWNLOAD_SECONDS = 25.0
READ_SECONDS = 40.0
NOT_REACHED = "Файлът не можа да се свали от този адрес."


def is_pdf_link(url: str) -> bool:
    return urlparse(url or "").path.lower().endswith(".pdf")


async def read_web_pdf(url: str, *, resolver: Any = None, allow: Iterable[str] = ()) -> dict[str, Any]:
    """The text of the document in the shape of a read page. ``resolver`` and ``allow`` exist for tests only."""
    from core.computer.guards import NetworkGuard

    guard = NetworkGuard(resolver=resolver, allow=allow)
    await asyncio.to_thread(guard.check, url)
    await asyncio.to_thread(guard.start)
    try:
        final, data = await asyncio.wait_for(_download(url, guard), DOWNLOAD_SECONDS)
    except TimeoutError as exc:
        raise BrowseError("Файлът се сваля твърде бавно и го прекъснах.") from exc
    except httpx.HTTPError as exc:
        raise BrowseError(NOT_REACHED) from exc
    finally:
        await asyncio.to_thread(guard.stop)
    try:
        read = await asyncio.wait_for(asyncio.to_thread(read_file_text, data), READ_SECONDS)
    except TimeoutError as exc:
        raise BrowseError("Файлът се чете твърде дълго и го прекъснах.") from exc
    except FileTextError as exc:
        raise BrowseError(str(exc)) from exc
    text = read["text"]
    if len(text) < 20:
        raise BrowseError("Файлът се отвори, но в него няма четим текст.")
    return {
        "url": final,
        "title": _title(text, final),
        "text": text,
        "tables": [],
        "status": 200,
        "published": page_date("", text),
        "pages": read["pages"],
        "read_pages": read["read_pages"],
        "cut": read["cut"],
    }


async def _download(url: str, guard: Any) -> tuple[str, bytes]:
    timeout = httpx.Timeout(DOWNLOAD_SECONDS, connect=10.0)
    async with httpx.AsyncClient(proxy=guard.server, timeout=timeout, follow_redirects=True, max_redirects=5, trust_env=False) as client:
        async with client.stream("GET", url, headers={"User-Agent": "Mozilla/5.0"}) as response:
            final = str(response.url)
            await asyncio.to_thread(guard.check, final)
            if guard.failure_for(final) or response.status_code >= 400:
                raise BrowseError(NOT_REACHED)
            if int(response.headers.get("content-length") or 0) > MAX_BYTES:
                raise BrowseError("Файлът е по-голям от 12 MB и не го чета.")
            data = bytearray()
            async for chunk in response.aiter_bytes():
                data += chunk
                if len(data) > MAX_BYTES:
                    raise BrowseError("Файлът е по-голям от 12 MB и не го чета.")
    if not bytes(data[:1024]).lstrip().startswith(b"%PDF"):
        raise BrowseError("На този адрес няма PDF документ.")
    return final, bytes(data)


def _title(text: str, url: str) -> str:
    """The first line that reads like a title, otherwise the name of the file."""
    first = next((line.strip() for line in text.splitlines()[:12] if 8 <= len(line.strip()) <= 140), "")
    name = re.sub(r"[_-]+", " ", unquote(urlparse(url).path.rsplit("/", 1)[-1]).removesuffix(".pdf")).strip()
    return first or name or "Документ"
