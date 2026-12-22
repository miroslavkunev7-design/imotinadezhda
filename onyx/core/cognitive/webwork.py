"""What a conversation turn needs to know about the web: links in the message, pages from tools, how far a research may go."""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

from core.auto_learn import Page, Research, deep_wanted, page_from_tool, page_key
from core.textmatch import evidence_numbers, similar, stems
from core.tools.page_date import read_date

URL = re.compile(r"https?://[^\s<>\"'“”„]+", re.IGNORECASE)
_TLD = (
    "bg|com|eu|net|org|info|biz|de|at|ch|uk|co|us|ca|fr|it|es|nl|be|pl|cz|sk|hu|ro|gr|tr|rs|mk|al|hr|si|ru|ua|se|no|fi|dk|ie|pt|lt|lv|ee"
    "|jp|kr|cn|ae|io|ai|app|dev|site|online|shop|store|agency|house|estate|properties|auto|cars|tv|me|gov|edu|int|бг|ею"
)
# „imot.bg/obiavi“ без „https://“. Имейл, име на файл и число с точка не са сайт.
_BARE = re.compile(
    rf"(?<![\w@./:-])((?:[a-zа-я0-9](?:[a-zа-я0-9-]{{0,61}}[a-zа-я0-9])?\.){{1,4}}(?:{_TLD}))(?![\w@-]|\.\w)(/[^\s<>\"'“”„]*)?", re.IGNORECASE
)
# Сайт, споменат между другото („работя в firma.bg“), не се отваря. За отваряне се иска молба или въпрос за него.
_OPEN = re.compile(
    r"\b(?:отвори|отворете|влез|влезте|виж|вижте|разгледай|разгледайте|погледни|прочети|прочетете|провери|проверете|зареди|посети|намери|намерете"
    r"|потърси|потърсете|покажи|обобщи|извади|вземи|сравни)\b|\bкакво\s+(?:пише|има|предлага|продава|казва)\b|\b(?:на|от|в)\s+сайта\b",
    re.IGNORECASE,
)
MAX_ROUNDS = 3
MAX_SECONDS = 420.0


def links_in(text: str) -> list[str]:
    """The addresses the person wants opened, also those written without „https://“."""
    text = text or ""
    found = [match.rstrip(").,;!?»") for match in URL.findall(text)]
    rest = URL.sub(" ", text)
    for match in _BARE.finditer(rest):
        name = match[1].lower()
        alone = len(rest.split()) == 1
        if re.search(r"[a-zа-я]", name.rpartition(".")[0]) and (alone or _OPEN.search(rest)):
            found.append(f"https://{name}{(match[2] or '').rstrip(').,;!?»')}")
    return list(dict.fromkeys(found))


def tool_pages(results: Iterable[dict[str, Any]]) -> list[Page]:
    """The web results of tools as pages, so their numbers and sources are treated like those of a research."""
    pages: list[Page] = []
    for item in results:
        payload = item.get("result") if item.get("ok") else None
        if not isinstance(payload, dict):
            continue
        if item.get("tool") == "web_search":
            for row in payload.get("results") or []:
                if isinstance(row, dict) and row.get("url") and row.get("snippet"):
                    text, title = str(row["snippet"]), str(row.get("title") or "")
                    pages.append(Page(url=str(row["url"]), title=title, text=text, published=read_date(row.get("published_date")), excerpt=True))
        elif item.get("tool") == "browser_task":
            pages += [page_from_tool(str(row.get("url") or ""), row) for row in payload.get("pages") or [] if isinstance(row, dict)]
        elif item.get("tool") in {"web_browse", "browse_platform", "computer_navigate"}:
            pages.append(page_from_tool("", payload))
    return [page for page in pages if page.url and page.text and not page.note]


def shown_sources(pages: list[Page], reply: str) -> list[dict[str, Any]]:
    """The pages under the answer. An excerpt from the search engine counts only when the answer really used it."""
    kept: dict[str, Page] = {}
    numbers, words = evidence_numbers(reply), stems(reply)
    for page in pages:
        used = numbers & evidence_numbers(page.text) or len(words & stems(page.text)) >= 4
        known = kept.get(page_key(page.url))
        if (not page.excerpt or used) and (known is None or known.excerpt and not page.excerpt):
            kept[page_key(page.url)] = page
    return Research(query="", pages=list(kept.values())[:12]).sources


def deep_asked(turn: Any) -> bool:
    """A thorough research: chosen as depth for this message or this agent, or asked for with words."""
    request = turn.request
    depth = request.depth or (turn.agent or {}).get("default_depth") or ""
    return depth == "deep" or getattr(request, "effort", None) == "ultra" or deep_wanted(request.message)


def may_go_on(researches: list[Research], query: str, deep: bool) -> bool:
    """Whether one more search is within the budget of the turn and really asks for something else."""
    if len(researches) >= (MAX_ROUNDS if deep else 1) or sum(item.seconds for item in researches) >= MAX_SECONDS:
        return False
    done = [words for item in researches for words in (item.query, *item.searches)]
    return not query or not any(similar(query, words) >= 0.8 for words in done)
