"""Headless Chromium browse. All its traffic goes through the network guard."""

from __future__ import annotations

import asyncio
import re
from collections.abc import Iterable
from typing import Any
from urllib.parse import urljoin, urlsplit

from core.tools.page_date import page_date
from core.tools.ssrf import SSRFError, assert_safe_url

# Scripts often fill the page after the first HTML. Same rule as the local computer.
_DRAWN_JS = "() => document.body && (document.body.innerText.trim().length > 200 || !document.scripts.length)"
_LOAD_WAIT_MS = 4000
_DRAW_WAIT_MS = 2000
_SKIP_HREF = re.compile(r"^(?:javascript|data|mailto|tel|about|blob):", re.IGNORECASE)

MISSING_URL = "Липсва адрес на страницата."
BLOCKED_URL = "Този адрес е вътрешен и е блокиран."
BAD_SCHEME = "Мога да отварям само адреси с http или https."
UNKNOWN_SITE = "Адресът на сайта не беше намерен. Провери дали линкът е изписан вярно."
TIMEOUT = "Страницата не се зареди навреме. Опитай пак след малко."
UNREACHABLE = "Няма връзка с този адрес."
FAILED = "Страницата не се отвори."
NO_BROWSER = "Браузърът за четене на страници не е наличен на сървъра."
NO_PARSER = "Четенето на страницата не е налично на сървъра."

_TECHNICAL = re.compile(
    r"traceback|playwright|chromium|beautifulsoup|bs4|lxml|errno|exception|file \"|net::|"
    r"onyx:|gemma|qwen|llama|asyncio|runtimeerror|timeouterror",
    re.IGNORECASE,
)


class BrowseError(RuntimeError):
    pass


def extract_from_html(html: str, url: str = "") -> dict[str, Any]:
    try:
        from bs4 import BeautifulSoup
    except ImportError as exc:
        raise BrowseError(NO_PARSER) from exc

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
    links: list[dict[str, str]] = []
    seen: set[str] = set()
    for anchor in soup.find_all("a", href=True):
        href = str(anchor.get("href") or "").strip()
        if not href or _SKIP_HREF.search(href):
            continue
        absolute = urljoin(url, href) if url else href
        if urlsplit(absolute).scheme not in {"http", "https", ""}:
            continue
        if absolute in seen:
            continue
        seen.add(absolute)
        links.append({"text": anchor.get_text(" ", strip=True), "href": absolute})
        if len(links) >= 30:
            break
    forms: list[dict[str, Any]] = []
    for form in soup.find_all("form"):
        fields = []
        for field in form.find_all(["input", "select", "textarea"]):
            kind = (field.get("type") or field.name or "").lower()
            if kind in {"hidden", "submit", "button", "reset", "image"}:
                continue
            label = _field_label(form, field)
            fields.append({"type": kind, "name": field.get("name") or "", "label": label})
            if len(fields) >= 40:
                break
        forms.append(
            {
                "method": (form.get("method") or "get").lower(),
                "action": urljoin(url, form.get("action") or "") if url else (form.get("action") or ""),
                "fields": fields,
            }
        )
        if len(forms) >= 10:
            break
    text = soup.get_text("\n", strip=True)
    title = soup.title.get_text(strip=True) if soup.title else ""
    return {
        "title": title,
        "text": text[:20000],
        "tables": tables[:10],
        "links": links,
        "forms": forms,
        "published": page_date(html, text),
    }


def _field_label(form: Any, field: Any) -> str:
    if field.get("aria-label"):
        return str(field.get("aria-label")).strip()
    field_id = field.get("id")
    if field_id:
        named = form.find("label", attrs={"for": field_id})
        if named:
            return named.get_text(" ", strip=True)
    parent = field.find_parent("label")
    if parent:
        return parent.get_text(" ", strip=True)
    return str(field.get("placeholder") or field.get("name") or "").strip()


def public_ssrf_message(exc: BaseException) -> str:
    """What the person may hear when an address is refused. Never an IP, a host internals or a traceback."""
    text = str(exc or "").lower()
    if "http/https" in text or "http или https" in text:
        return BAD_SCHEME
    if "липсва hostname" in text or "липсва адрес" in text:
        return MISSING_URL
    if "dns" in text or "няма dns" in text or "не беше намерен" in text:
        return UNKNOWN_SITE
    return BLOCKED_URL


def public_browse_message(exc: BaseException) -> str:
    """One Bulgarian sentence for a failed open. Technical names stay inside."""
    if isinstance(exc, BrowseError):
        message = str(exc).strip()
        return message if message and not _TECHNICAL.search(message) else FAILED
    if isinstance(exc, SSRFError):
        return public_ssrf_message(exc)
    name = type(exc).__name__
    text = str(exc or "")
    if "Timeout" in name or "timeout" in text.lower() or "навреме" in text:
        return TIMEOUT
    if re.search(r"Download is starting|ERR_ABORTED", text):
        return FAILED
    if re.search(r"ERR_NAME_NOT_RESOLVED|NS_ERROR_UNKNOWN_HOST", text):
        return UNKNOWN_SITE
    if re.search(r"ERR_CONNECTION|ERR_ADDRESS|ERR_TUNNEL|ERR_PROXY|ERR_FAILED|net::", text):
        return UNREACHABLE
    return FAILED


async def web_browse(
    url: str, timeout_ms: int = 15000, *, chromium: str = "", resolver: Any = None, allow: Iterable[str] = ()
) -> dict[str, Any]:
    """`resolver` and `allow` are passed to NetworkGuard and exist for tests only. A link to a PDF gives its text."""
    target = (url or "").strip()
    if not target:
        raise BrowseError(MISSING_URL)
    try:
        return await _browse(target, timeout_ms, chromium=chromium, resolver=resolver, allow=allow)
    except BrowseError:
        raise
    except SSRFError as exc:
        raise SSRFError(public_ssrf_message(exc)) from None
    except Exception as exc:
        raise BrowseError(public_browse_message(exc)) from None


async def _browse(
    url: str, timeout_ms: int, *, chromium: str, resolver: Any, allow: Iterable[str]
) -> dict[str, Any]:
    from core.computer.guards import NetworkGuard
    from core.computer.session import LAUNCH_ARGS, browser_env
    from core.tools.web_file import is_pdf_link, read_web_pdf

    if is_pdf_link(url):
        return await read_web_pdf(url, resolver=resolver, allow=allow)
    try:
        from playwright.async_api import Error, TimeoutError as PlaywrightTimeout, async_playwright
    except ImportError as exc:
        raise BrowseError(NO_BROWSER) from exc

    file = False
    response = None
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
                try:
                    response = await page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)
                except PlaywrightTimeout as exc:
                    raise BrowseError(TIMEOUT) from exc
                except Error as exc:
                    # Адрес без „.pdf“ на края, зад който стои файл.
                    if not re.search(r"Download is starting|ERR_ABORTED", str(exc)):
                        raise BrowseError(public_browse_message(exc)) from exc
                    file = True
                if not file:
                    await _wait_until_drawn(page, timeout_ms)
                final_url = url if file else page.url
                _refuse_landing(guard, final_url)
                html = "" if file else await page.content()
            finally:
                await browser.close()
    finally:
        await asyncio.to_thread(guard.stop)

    if file:
        return await read_web_pdf(url, resolver=resolver, allow=allow)
    extracted = extract_from_html(html, final_url)
    extracted["url"] = final_url
    extracted["status"] = response.status if response else None
    return extracted


async def _wait_until_drawn(page: Any, timeout_ms: int) -> None:
    """Give scripts a moment to draw the page, including content that arrives after the first HTML."""
    from playwright.async_api import Error

    budget = max(500, min(_LOAD_WAIT_MS, timeout_ms))
    try:
        await page.wait_for_load_state("load", timeout=budget)
    except Error:
        pass
    try:
        await page.wait_for_function(_DRAWN_JS, timeout=min(_DRAW_WAIT_MS, max(500, timeout_ms)))
    except Error:
        pass


def _refuse_landing(guard: Any, final_url: str) -> None:
    """The address after redirects has to pass the same rule as the first one."""
    raw = (final_url or "").strip()
    if raw.startswith(("chrome-error:", "about:")):
        reason = guard.failure_for(raw)
        if reason == "private":
            raise SSRFError(BLOCKED_URL)
        raise BrowseError(UNREACHABLE if reason else FAILED)
    try:
        guard.check(raw)
    except SSRFError as exc:
        raise SSRFError(public_ssrf_message(exc)) from None
    reason = guard.failure_for(raw)
    if reason == "private":
        raise SSRFError(BLOCKED_URL)
    if reason == "dns":
        raise BrowseError(UNKNOWN_SITE)
    if reason:
        raise BrowseError(UNREACHABLE)


def browse_sync_extract_only(html: str, url: str = "https://example.invalid/") -> dict[str, Any]:
    """Test helper: extract without launching Chromium, still validating URL shape."""
    if url:
        try:
            assert_safe_url(url)
        except SSRFError:
            raise
    return extract_from_html(html, url)
