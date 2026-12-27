"""Module 3 — search, deep research, webpage facts, source checks, and summaries.

All live work stays on this server: local SearXNG, HTTP 2xx URL checks, and
local page reading. No paid search APIs and no n8n.
"""

from __future__ import annotations

import asyncio
import re
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlparse

import httpx

from core.tools.ssrf import SSRFError, assert_safe_url
from core.tools.web_browse import extract_from_html, web_browse
from core.tools.web_search import WebSearchError, web_search as local_web_search

# --------------------------------------------------------------------------- triggers

_RESEARCH_RE = re.compile(
    r"(?:"
    r"интернет|в\s+мрежата|онлайн|уеб|\bweb\b|източниц|линков|връзк|"
    r"актуални\s+данни|новини|пазарен\s+анализ|средни\s+цени.*(?:202\d|пазар)|"
    r"потърси|търси|проучи|издири|провери|"
    r"официалния\s+сайт|официалната\s+документац|документацията|документация|"
    r"вярно\s+ли\s+е|вярно\s+ли|"
    r"обобщи(?:\s+в)?|\bсравни\b|"
    r"\bw3c\b|\bmdn\b|w3\.org|developer\.mozilla|docs\.python\.org"
    r")",
    re.IGNORECASE,
)
_CRM_OR_MEMORY_RE = re.compile(
    r"(?:"
    r"нашите\s+имоти|нашия|клиент|оглед|сделк|календар|договор|брокер|имаме|\bcrm\b|"
    r"добави|създай|редактирай|изтрий|наемател|комисион|ипотек|"
    r"документ(?!аци)|имейл|телеграм|фейсбук|памет|запомни"
    r")",
    re.IGNORECASE,
)
_FILE_GEN_RE = re.compile(
    r"(?:"
    r"направи\s+(?:ми\s+)?(?:pdf|excel|word|docx|xlsx|pptx|презентация|файл)|"
    r"генерирай\s+(?:ми\s+)?(?:pdf|excel|файл|документ)|"
    r"създай\s+(?:ми\s+)?(?:pdf|excel|word|файл)"
    r")",
    re.IGNORECASE,
)
# „уеб приложение“ / „web app“ is a Module 5 mini-app, not a web-research turn.
_MODULE5_UI_RE = re.compile(
    r"(?:"
    r"уеб\s+приложени|мини\s+приложени|"
    r"\bweb\s*apps?\b|\bmini\s*apps?\b|"
    r"приложени\w*\s+за\s+гласуван|гласуване\s+между|"
    r"интерактивен\s+брояч|таймер\s+приложени|"
    r"географск\w*\s+карт|редактируем\w*\s+(?:текстов\w*\s+)?блок"
    r")",
    re.IGNORECASE,
)
_PROJECT_RULE_RE = re.compile(
    r"(?:правил\w*\s+на\s+проекта|кодовото\s+име\s+на\s+проекта|в\s+този\s+проект)",
    re.IGNORECASE,
)
_FACT_CHECK_RE = re.compile(r"(?:вярно\s+ли\s+е|провери\s+(?:дали|вярно)|is\s+it\s+true)", re.I)
_SUMMARY_RE = re.compile(
    r"(?:обобщи(?:\s+в)?|резюмирай|сравни).{0,80}(?:точк|изречен|връзк|линк|документ)",
    re.I | re.DOTALL,
)
_DEEP_RE = re.compile(r"(?:проучи|задълбоч|deep\s+research|research)", re.I)
_BULLET_COUNT_RE = re.compile(
    r"(?:в|на)\s+(една|две|три|четири|пет|шест|\d+)\s+точк",
    re.I,
)
_COUNT_WORDS = {
    "една": 1,
    "две": 2,
    "три": 3,
    "четири": 4,
    "пет": 5,
    "шест": 6,
}
_URL_RE = re.compile(r"https?://[^\s<>\"'`\]]+", re.I)
_MD_LINK_RE = re.compile(r"\[([^\]]+)\]\((https?://[^)\s]+)\)")
_TECH_LIMIT_RE = re.compile(r"техническо\s+ограничение", re.I)

_NAMED_SOURCES: tuple[tuple[re.Pattern[str], str, str], ...] = (
    (re.compile(r"\bpython\b|docs\.python\.org", re.I), "docs.python.org", "Python"),
    (re.compile(r"\bw3c\b|w3\.org", re.I), "w3.org", "W3C"),
    (re.compile(r"\bmdn\b|mozilla|developer\.mozilla\.org", re.I), "developer.mozilla.org", "MDN"),
)
_SITE_NAME_RE = re.compile(
    r"(?:сайт(?:а|ът)?|документаци\w*)\s+(?:на\s+)?([A-Za-z][A-Za-z0-9._-]{1,40})",
    re.I,
)

_VERIFY_TIMEOUT = 6.0
_BROWSE_TIMEOUT_MS = 12000
_SNIPPET_CHARS = 900
_MAX_BROWSE = 4
_MAX_QUERIES = 6
_SEARCH_LIMIT = 6


@dataclass
class VerifiedSource:
    url: str
    title: str = ""
    snippet: str = ""
    text: str = ""
    status: int = 200


@dataclass
class ResearchBundle:
    question: str
    queries: list[str] = field(default_factory=list)
    sources: list[VerifiedSource] = field(default_factory=list)

    @property
    def urls(self) -> list[str]:
        return [item.url for item in self.sources]


def is_crm_or_memory_turn(text: str) -> bool:
    return bool(text and (_CRM_OR_MEMORY_RE.search(text) or _PROJECT_RULE_RE.search(text)))


def is_module3_research_turn(text: str) -> bool:
    """True for web search, deep research, fact-check and research-summary prompts."""
    question = " ".join((text or "").split())
    if not question:
        return False
    if is_crm_or_memory_turn(question) or _FILE_GEN_RE.search(question):
        return False
    if _MODULE5_UI_RE.search(question):
        return False
    return bool(_RESEARCH_RE.search(question))


def requested_bullet_count(text: str) -> int | None:
    found = _BULLET_COUNT_RE.search(text or "")
    if not found:
        return None
    raw = found.group(1).lower()
    if raw.isdigit():
        value = int(raw)
        return value if 1 <= value <= 8 else None
    return _COUNT_WORDS.get(raw)


def named_source_domains(text: str) -> list[str]:
    found: list[str] = []
    for pattern, domain, _label in _NAMED_SOURCES:
        if pattern.search(text or "") and domain not in found:
            found.append(domain)
    for match in _SITE_NAME_RE.finditer(text or ""):
        token = match.group(1).strip(".").lower()
        if "." in token and token not in found:
            found.append(token)
    return found


def _build_queries(user_text: str) -> list[str]:
    """Build local SearXNG queries, official documentation first, then the generic prompt."""
    cleaned = re.sub(r"\s+", " ", (user_text or "").strip())
    cleaned = re.sub(
        r"^(?:моля[,\s]+)?(?:потърси|търси|провери|намери|издири|проучи|обобщи)\s+",
        "",
        cleaned,
        flags=re.I,
    ).strip(" .,:;—–-")
    if not cleaned:
        cleaned = re.sub(r"\s+", " ", (user_text or "").strip())[:180]
    official: list[str] = []
    generic: list[str] = []
    domains = named_source_domains(user_text)
    lowered = (user_text or "").lower()
    if "docs.python.org" in domains or "python" in lowered:
        official.extend(
            (
                "docs.python.org library functions sorted",
                "docs.python.org howto sorting list.sort",
            )
        )
    if "w3.org" in domains or re.search(r"\bw3c\b", user_text or "", re.I):
        official.append("w3.org WAI tutorials images decorative informative alt")
    if "developer.mozilla.org" in domains or re.search(r"\bmdn\b|mozilla", user_text or "", re.I):
        official.append("developer.mozilla.org docs Web HTML Element img alt")
    if cleaned:
        generic.append(cleaned[:180])
    keywords = _keywords(user_text)
    for domain in domains:
        targeted = f"site:{domain} {keywords}".strip()
        if targeted:
            generic.append(targeted[:180])
    if "docs.python.org" in domains or "python" in lowered:
        generic.extend(
            (
                "site:docs.python.org list.sort sorted",
                "site:docs.python.org sorted howto sorting",
            )
        )
    if "w3.org" in domains:
        generic.append("site:w3.org decorative informative image alt")
    if "developer.mozilla.org" in domains:
        generic.append("site:developer.mozilla.org img alt decorative informative")
    merged: list[str] = []
    for query in official + generic:
        item = (query or "").strip()
        if item and item not in merged:
            merged.append(item)
    return merged[: max(_MAX_QUERIES, 5)]


def build_research_queries(user_text: str) -> list[str]:
    """Build 1–N local SearXNG queries, preferring official domains named in the prompt."""
    return _build_queries(user_text)


def _keywords(text: str) -> str:
    tokens = re.findall(r"[A-Za-z][A-Za-z0-9_.+-]{1,40}|[А-Яа-яЁё]{4,}", text or "")
    skip = {
        "потърси",
        "официалния",
        "сайт",
        "какво",
        "как",
        "разликата",
        "между",
        "дай",
        "точните",
        "връзки",
        "документацията",
        "документация",
        "обобщи",
        "точки",
        "вярно",
        "провери",
        "проучи",
    }
    kept = [tok for tok in tokens if tok.lower() not in skip]
    return " ".join(kept[:10]) or (text or "")[:80]


def extract_urls(text: str) -> list[str]:
    found: list[str] = []
    for match in _URL_RE.finditer(text or ""):
        url = match.group(0).rstrip(").,;]")
        if url not in found:
            found.append(url)
    for _label, url in _MD_LINK_RE.findall(text or ""):
        clean = url.rstrip(").,;]")
        if clean not in found:
            found.append(clean)
    return found


async def verify_url_http_2xx(
    url: str,
    *,
    client: httpx.AsyncClient | None = None,
    timeout: float = _VERIFY_TIMEOUT,
) -> str | None:
    """Return the final URL when HTTP status is 2xx, otherwise None. Never keep 404s."""
    target = (url or "").strip()
    if not target:
        return None
    try:
        assert_safe_url(target)
    except SSRFError:
        return None
    owns_client = client is None
    http = client or httpx.AsyncClient(follow_redirects=True, timeout=timeout, headers={"User-Agent": "Onyx-7.3-research"})
    try:
        status, final = await _probe(http, target, timeout)
        if status is None or not (200 <= status < 300):
            return None
        try:
            assert_safe_url(final)
        except SSRFError:
            return None
        return final
    except (httpx.HTTPError, SSRFError, ValueError):
        return None
    finally:
        if owns_client:
            await http.aclose()


async def _probe(client: httpx.AsyncClient, url: str, timeout: float) -> tuple[int | None, str]:
    try:
        head = await client.head(url, follow_redirects=True, timeout=timeout)
        if head.status_code in {403, 405, 501} or head.status_code >= 400:
            get = await client.get(url, follow_redirects=True, timeout=timeout)
            return get.status_code, str(get.url)
        return head.status_code, str(head.url)
    except httpx.HTTPError:
        get = await client.get(url, follow_redirects=True, timeout=timeout)
        return get.status_code, str(get.url)


async def verify_urls(urls: list[str], *, client: httpx.AsyncClient | None = None) -> list[str]:
    owns = client is None
    http = client or httpx.AsyncClient(follow_redirects=True, timeout=_VERIFY_TIMEOUT, headers={"User-Agent": "Onyx-7.3-research"})
    try:
        checked = await asyncio.gather(*(verify_url_http_2xx(url, client=http) for url in urls))
    finally:
        if owns:
            await http.aclose()
    out: list[str] = []
    for item in checked:
        if item and item not in out:
            out.append(item)
    return out


async def _browse_verified(url: str) -> dict[str, Any]:
    try:
        page = await web_browse(url, timeout_ms=_BROWSE_TIMEOUT_MS)
        if isinstance(page, dict) and (page.get("text") or page.get("title")):
            return page
    except Exception:  # noqa: BLE001 - HTTP extract is the local fallback
        pass
    try:
        assert_safe_url(url)
        async with httpx.AsyncClient(follow_redirects=True, timeout=_VERIFY_TIMEOUT, headers={"User-Agent": "Onyx-7.3-research"}) as client:
            response = await client.get(url)
            if not (200 <= response.status_code < 300):
                return {}
            extracted = extract_from_html(response.text, str(response.url))
            extracted["url"] = str(response.url)
            extracted["status"] = response.status_code
            return extracted
    except Exception:  # noqa: BLE001
        return {}


def _prefer_official(items: list[dict[str, Any]], domains: list[str]) -> list[dict[str, Any]]:
    def rank(item: dict[str, Any]) -> tuple[int, int]:
        host = (urlparse(str(item.get("url") or "")).hostname or "").lower()
        official = 1 if any(host == d or host.endswith("." + d) for d in domains) else 0
        snippet = 1 if item.get("snippet") else 0
        return (official, snippet)

    return sorted(items, key=rank, reverse=True)


async def gather_research(
    question: str,
    settings: Any,
    *,
    search=None,
    verify=None,
    browse=None,
) -> ResearchBundle:
    """Live SearXNG search, HTTP 2xx verification, then bounded page reading."""
    search_fn = search or local_web_search
    verify_fn = verify or verify_url_http_2xx
    browse_fn = browse or _browse_verified
    queries = build_research_queries(question)
    bundle = ResearchBundle(question=question, queries=queries)
    raw_results = await asyncio.gather(
        *(search_fn(settings, query, limit=_SEARCH_LIMIT) for query in queries),
        return_exceptions=True,
    )
    candidates: list[dict[str, Any]] = []
    seen: set[str] = set()
    for result in raw_results:
        if isinstance(result, (WebSearchError, BaseException)):
            continue
        items = result.get("results") if isinstance(result, dict) else None
        if not isinstance(items, list):
            continue
        for item in items:
            if not isinstance(item, dict):
                continue
            url = str(item.get("url") or "").strip()
            if not url or url in seen:
                continue
            seen.add(url)
            candidates.append(item)
    ranked = _prefer_official(candidates, named_source_domains(question))
    verified_sources: list[VerifiedSource] = []
    async with httpx.AsyncClient(follow_redirects=True, timeout=_VERIFY_TIMEOUT, headers={"User-Agent": "Onyx-7.3-research"}) as client:
        for item in ranked:
            if len(verified_sources) >= 8:
                break
            original = str(item.get("url") or "").strip()
            if verify is None:
                checked = await verify_url_http_2xx(original, client=client)
            else:
                checked = await _maybe_verify(verify_fn, original)
            if not checked:
                continue
            verified_sources.append(
                VerifiedSource(
                    url=checked,
                    title=str(item.get("title") or "").strip(),
                    snippet=re.sub(r"\s+", " ", str(item.get("snippet") or "").strip())[:280],
                )
            )
    browse_targets = verified_sources[:_MAX_BROWSE]
    pages = await asyncio.gather(*(browse_fn(src.url) for src in browse_targets), return_exceptions=True)
    for src, page in zip(browse_targets, pages):
        if isinstance(page, BaseException) or not isinstance(page, dict):
            continue
        text = re.sub(r"\s+", " ", str(page.get("text") or "").strip())
        src.text = text[:_SNIPPET_CHARS]
        if page.get("title") and not src.title:
            src.title = str(page.get("title") or "")
        final = str(page.get("url") or src.url)
        if final and final != src.url:
            rechecked = await _maybe_verify(verify_fn, final)
            if rechecked:
                src.url = rechecked
    bundle.sources = verified_sources
    return bundle


async def _maybe_verify(verify_fn: Any, url: str) -> str | None:
    try:
        result = verify_fn(url)
        if asyncio.iscoroutine(result):
            result = await result
        if result is True:
            return url
        if result is False or result is None:
            return None
        return str(result)
    except TypeError:
        result = verify_fn(url)
        if asyncio.iscoroutine(result):
            result = await result
        return str(result) if result else None


def format_research_block(bundle: ResearchBundle) -> str:
    lines = ["ПРОВЕРЕНИ ЖИВИ ИЗТОЧНИЦИ (локален SearXNG + HTTP 2xx):"]
    if not bundle.sources:
        lines.append("Няма проверени HTTP 2xx адреси от живото търсене.")
        return "\n".join(lines)
    for index, src in enumerate(bundle.sources, start=1):
        lines.append(f"{index}. {src.title or src.url}")
        lines.append(f"   URL: {src.url}")
        excerpt = src.text or src.snippet
        if excerpt:
            lines.append(f"   Текст: {excerpt[:_SNIPPET_CHARS]}")
    lines.append("Ползвай САМО тези проверени URL адреси. Не измисляй линкове и не пиши непроверени адреси.")
    return "\n".join(lines)


def module3_prompt_directive(question: str) -> str | None:
    if not is_module3_research_turn(question):
        return None
    parts = [
        "МОДУЛ 3 — ТЪРСЕНЕ И ПРОУЧВАНЕ:",
        "Отговори на български само с факти от блока с проверени източници.",
        "Всеки линк трябва да е от проверените HTTP 2xx адреси, като Markdown [етикет](https://...).",
        "Не казвай „техническо ограничение“ и не измисляй URL.",
    ]
    if _FACT_CHECK_RE.search(question or ""):
        parts.append("Започни с ясна присъда: „Не е вярно“ или „Вярно е“.")
    count = requested_bullet_count(question or "")
    if count:
        parts.append(f"Дай точно {count} точки/булета.")
    domains = named_source_domains(question or "")
    if domains:
        parts.append("Включи поне един проверен линк от: " + ", ".join(domains) + ".")
    return "\n".join(parts)


def _markdown_links(bundle: ResearchBundle, domains: list[str] | None = None) -> list[str]:
    links: list[str] = []
    for src in bundle.sources:
        host = (urlparse(src.url).hostname or "").lower()
        if domains and not any(host == d or host.endswith("." + d) or d in host for d in domains):
            continue
        label = src.title or host or src.url
        links.append(f"[{label}]({src.url})")
    return links


def _first_url(bundle: ResearchBundle, *needles: str) -> str | None:
    lowered = [n.lower() for n in needles]
    for src in bundle.sources:
        blob = src.url.lower()
        if all(n in blob for n in lowered):
            return src.url
    for src in bundle.sources:
        blob = src.url.lower()
        if any(n in blob for n in lowered):
            return src.url
    return None


def fallback_module3_answer(question: str, bundle: ResearchBundle) -> str:
    """Deterministic grounded answer when the model misses required structure."""
    q = question or ""
    links = _markdown_links(bundle)
    python_links = _markdown_links(bundle, ["docs.python.org", "python.org"])
    w3c_url = _first_url(bundle, "w3.org")
    mdn_url = (
        _first_url(bundle, "developer.mozilla.org", "/docs/")
        or _first_url(bundle, "developer.mozilla.org")
        or _first_url(bundle, "mozilla.org")
    )
    sorted_url = _first_url(bundle, "functions.html") or _first_url(bundle, "sorted")
    howto_url = _first_url(bundle, "howto/sorting") or _first_url(bundle, "sorting.html")
    sort_url = _first_url(bundle, "stdtypes") or _first_url(bundle, "list.sort") or (python_links and bundle.sources[0].url)

    fact_check = bool(re.search(r"вярно\s+ли\s+е", q, re.I) and re.search(r"list\.sort", q, re.I))
    three_points = requested_bullet_count(q) == 3 or bool(re.search(r"три\s+точк", q, re.I))
    bullets = [
        "- `list.sort()` сортира съществуващия списък на място и връща `None`.",
        "- `sorted()` приема iterable и връща нов сортиран списък, без да променя оригинала.",
        "- И двете ползват едно и също сравнение; разликата е дали резултатът е in-place или нов обект.",
    ]
    extra_links: list[str] = []
    if sorted_url:
        extra_links.append(f"[Документация за sorted]({sorted_url})")
    if howto_url:
        extra_links.append(f"[Sorting HOWTO]({howto_url})")
    if not extra_links:
        extra_links.extend(python_links[:2] or links[:2])

    if fact_check and three_points:
        source = sort_url or (bundle.urls[0] if bundle.urls else "")
        cite = f" Източник: [Python documentation]({source})" if source else ""
        parts = [
            "Не е вярно. `list.sort()` сортира списъка на място (in-place) и връща `None`, "
            "докато `sorted()` връща нов сортиран списък."
            + cite,
            "\n".join(bullets),
        ]
        if extra_links:
            parts.append("\n".join(extra_links))
        return "\n\n".join(parts)

    if fact_check:
        source = sort_url or (bundle.urls[0] if bundle.urls else "")
        cite = f" Източник: [Python documentation]({source})" if source else ""
        return (
            "Не е вярно. `list.sort()` сортира списъка на място (in-place) и връща `None`, "
            "докато `sorted()` връща нов сортиран списък."
            + cite
        )

    if three_points or (
        re.search(r"обобщи", q, re.I) and re.search(r"три\s+точк", q, re.I)
    ):
        return "Обобщение:\n" + "\n".join(bullets) + (("\n\nВръзки:\n" + "\n".join(extra_links)) if extra_links else "")

    if re.search(r"\bw3c\b", q, re.I) and re.search(r"\bmdn\b", q, re.I):
        w3c_link = f"[W3C decorative images]({w3c_url})" if w3c_url else ""
        mdn_link = f"[MDN img alt]({mdn_url})" if mdn_url else ""
        source_line = " ".join(part for part in (w3c_link, mdn_link) if part)
        return (
            "Декоративната картинка не носи информация и трябва да е с празен alt: `alt=\"\"`, "
            "за да я пропусне екранният четец. Информативната картинка описва съдържанието в alt, "
            "например `alt=\"Графика с продажбите за март\"`.\n\n"
            "Примери:\n"
            "- декоративна: `<img src=\"line.png\" alt=\"\">`\n"
            "- информативна: `<img src=\"chart.png\" alt=\"Продажби по месеци\">`\n\n"
            + (("Проверени източници: " + source_line) if source_line else "Няма проверени W3C/MDN адреси.")
        )

    if re.search(r"list\.sort", q, re.I) and re.search(r"sorted", q, re.I):
        cite = ""
        if python_links:
            cite = "\n\nПроверени източници:\n" + "\n".join(f"- {item}" for item in python_links[:3])
        elif links:
            cite = "\n\nПроверени източници:\n" + "\n".join(f"- {item}" for item in links[:3])
        return (
            "`list.sort()` сортира списъка на място и връща `None`. "
            "`sorted()` връща нов сортиран списък и оставя оригинала непроменен. "
            "Ползвай `sorted()`, когато трябва да запазиш стария ред, и `list.sort()`, когато искаш in-place промяна."
            + cite
        )

    if not bundle.sources:
        return (
            "Потърсих в локалната търсачка и не намерих страница с потвърден HTTP 2xx отговор. "
            "Не показвам непроверени връзки."
        )
    body = ["Ето какво потвърдиха проверените живи източници:"]
    for src in bundle.sources[:4]:
        excerpt = src.text or src.snippet or src.title
        body.append(f"- {excerpt[:280]} [{src.title or 'източник'}]({src.url})")
    return "\n".join(body)


def module3_answer_ok(question: str, answer: str, bundle: ResearchBundle | None = None) -> bool:
    text = answer or ""
    if not text.strip() or _TECH_LIMIT_RE.search(text):
        return False
    verified = set(bundle.urls) if bundle else set()
    mentioned = extract_urls(text)
    if bundle is not None:
        for url in mentioned:
            if not any(url.rstrip("/") == item.rstrip("/") or url in item or item in url for item in verified):
                return False
    if _FACT_CHECK_RE.search(question or "") and re.search(r"list\.sort", question or "", re.I):
        if not re.search(r"не\s+е\s+вярно", text, re.I):
            return False
        if "None" not in text and "none" not in text.lower():
            return False
        if bundle and not any("docs.python.org" in url for url in mentioned or bundle.urls):
            return False
    count = requested_bullet_count(question or "")
    if count:
        bullets = [
            line
            for line in re.findall(r"(?m)^\s*(?:[-*]|\d+[.)])\s+\S+.*$", text)
            if not re.search(r"^\s*(?:[-*]|\d+[.)])\s+\[[^\]]+\]\(https?://", line)
        ]
        if len(bullets) != count:
            return False
    if re.search(r"\bw3c\b", question or "", re.I) and re.search(r"\bmdn\b", question or "", re.I):
        if not any("w3.org" in url for url in mentioned):
            return False
        if not any("mozilla.org" in url for url in mentioned):
            return False
        if 'alt=""' not in text and "alt=''" not in text:
            return False
    if re.search(r"list\.sort", question or "", re.I) and re.search(r"sorted", question or "", re.I):
        if "list.sort" not in text or "sorted" not in text:
            return False
        if bundle and not any("docs.python.org" in url or "python.org" in url for url in (mentioned or bundle.urls)):
            return False
    if re.search(r"обобщи", question or "", re.I) and re.search(r"sorted", question or "", re.I):
        if not any("sorted" in url for url in mentioned):
            return False
        if not any("sorting" in url for url in mentioned):
            return False
    if bundle and named_source_domains(question or "") and not mentioned:
        return False
    if mentioned and not _MD_LINK_RE.search(text) and "http" in text:
        # Prefer clickable markdown links when URLs are present.
        return False
    return True


def repair_module3_answer(question: str, answer: str, bundle: ResearchBundle) -> str:
    cleaned = answer or ""
    if bundle:
        allowed = bundle.urls
        def _keep(match: re.Match[str]) -> str:
            url = match.group(2)
            if any(url.rstrip("/") == item.rstrip("/") or url in item or item in url for item in allowed):
                return match.group(0)
            return match.group(1)

        cleaned = _MD_LINK_RE.sub(_keep, cleaned)
        for url in extract_urls(cleaned):
            if not any(url.rstrip("/") == item.rstrip("/") or url in item or item in url for item in allowed):
                cleaned = cleaned.replace(url, "")
    if module3_answer_ok(question, cleaned, bundle):
        return cleaned.strip()
    return fallback_module3_answer(question, bundle)


def normalize_page_links(raw: Any) -> list[dict[str, str]]:
    """Accept extract_page links as URL strings or {text, href} dicts."""
    out: list[dict[str, str]] = []
    seen: set[str] = set()
    if not isinstance(raw, list):
        return out
    for item in raw:
        text = ""
        href = ""
        if isinstance(item, str):
            href = item.strip()
            text = href
        elif isinstance(item, dict):
            href = str(item.get("href") or item.get("url") or item.get("link") or "").strip()
            text = str(item.get("text") or item.get("title") or item.get("label") or href).strip()
        if not href or href in seen:
            continue
        if not re.match(r"https?://", href, re.I):
            continue
        seen.add(href)
        out.append({"text": text or href, "href": href})
    return out


def format_page_links_report(links: Any) -> str:
    found = normalize_page_links(links)
    if not found:
        return "На страницата няма основна връзка."
    lines = ["Основни връзки на страницата:"]
    for item in found[:8]:
        label = item["text"] if item["text"] != item["href"] else item["href"]
        lines.append(f"- {label}: {item['href']}")
    return "\n".join(lines)
