"""Headless Chromium browse with strict SSRF checks."""

from __future__ import annotations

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


async def web_browse(url: str, timeout_ms: int = 15000) -> dict[str, Any]:
    safe_url = assert_safe_url(url)
    try:
        from playwright.async_api import async_playwright
    except ImportError as exc:
        raise BrowseError("Playwright не е инсталиран") from exc

    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=True)
        try:
            page = await browser.new_page()
            response = await page.goto(safe_url, wait_until="domcontentloaded", timeout=timeout_ms)
            final_url = page.url
            assert_safe_url(final_url)
            html = await page.content()
        finally:
            await browser.close()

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
