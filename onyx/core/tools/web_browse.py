"""Headless Chromium browse. All its traffic goes through the network guard."""

from __future__ import annotations

import asyncio
from collections.abc import Iterable
from typing import Any

from core.tools.ssrf import SSRFError, assert_safe_url


class BrowseError(RuntimeError):
    pass


def extract_from_html(html: str) -> dict[str, Any]:
    try:
        from bs4 import BeautifulSoup
    except ImportError as exc:
        raise BrowseError("beautifulsoup4 липсва") from exc

    soup = BeautifulSoup(html or "", "lxml")
    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()
    tables: list[list[list[str]]] = []
    for table in soup.find_all("table"):
        rows = []
        for tr in table.find_all("tr"):
            cells = [cell.get_text(" ", strip=True) for cell in tr.find_all(["th", "td"])]
            if cells:
                rows.append(cells)
        if rows:
            tables.append(rows)
    text = soup.get_text("\n", strip=True)
    title = soup.title.get_text(strip=True) if soup.title else ""
    return {"title": title, "text": text[:20000], "tables": tables[:10]}


async def web_browse(
    url: str, timeout_ms: int = 15000, *, chromium: str = "", resolver: Any = None, allow: Iterable[str] = ()
) -> dict[str, Any]:
    """`resolver` and `allow` are passed to NetworkGuard and exist for tests only."""
    from core.computer.guards import NetworkGuard
    from core.computer.session import LAUNCH_ARGS, browser_env

    try:
        from playwright.async_api import async_playwright
    except ImportError as exc:
        raise BrowseError("Playwright не е инсталиран") from exc

    guard = NetworkGuard(resolver=resolver, allow=allow)
    await asyncio.to_thread(guard.check, url)
    await asyncio.to_thread(guard.start)
    try:
        async with async_playwright() as playwright:
            browser = await playwright.chromium.launch(
                headless=True,
                executable_path=chromium or None,
                args=LAUNCH_ARGS,
                env=browser_env(),
                proxy={"server": guard.server},
            )
            try:
                page = await browser.new_page()
                response = await page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)
                final_url = page.url
                await asyncio.to_thread(guard.check, final_url)
                # A refused address comes back as a page of the guard itself.
                if guard.failure_for(final_url):
                    raise BrowseError("Няма връзка с този адрес.")
                html = await page.content()
            finally:
                await browser.close()
    finally:
        await asyncio.to_thread(guard.stop)

    extracted = extract_from_html(html)
    extracted["url"] = final_url
    extracted["status"] = response.status if response else None
    return extracted


def browse_sync_extract_only(html: str, url: str = "https://example.invalid/") -> dict[str, Any]:
    """Test helper: extract without launching Chromium, still validating URL shape."""
    if url:
        try:
            assert_safe_url(url)
        except SSRFError:
            raise
    return extract_from_html(html)
