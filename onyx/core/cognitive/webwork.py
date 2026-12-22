"""What a conversation turn needs to know about the web: links in the message, pages from tools, how far a research may go."""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from typing import Any

from core.auto_learn import Page, Research, as_list, deep_wanted, host_of, page_from_tool, page_key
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
# Молба, която иска работа по страницата, а не само четенето ѝ.
_WORK = re.compile(
    r"\b(?:избери|изберете|натисни|натиснете|кликни|щракни|цъкни|потърси|потърсете|търси|въведи|въведете|филтрирай|сортирай"
    r"|(?:попълни|попълнете)(?!\s+(?:ми\s+)?(?:таблиц|файл|документ))|подреди\s+(?:\w+\s+)?по|изпрати(?!\s+(?:ми|го|я)\b)|запиши\s+(?:се|ми|час)|запази\s+(?:ми\s+)?час|поръчай|купи|регистрирай|(?:влез|отиди|мини)\s+(?:в|на|към)\s+(?:раздел\w*|меню\w*|профил\w*|категори\w+|следващ\w+))\b"
    r"|\bнапиши\s+(?:в|във)\s+(?:полето|търсачката|формата)|\bнамери\s+(?:ми\s+)?(?:там|в\s+(?:сайта|него|нея))",
    re.IGNORECASE,
)
_ON_PAGE = re.compile(
    r"\b(?:натисни|натиснете|кликни|щракни|цъкни)\b|\b(?:на|от|в)\s+(?:отворен\w+|тази|тая|същата)\s+(?:страница|сайт)\w*|\bв\s+браузъра\b", re.IGNORECASE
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


def browser_goal(message: str, urls: list[str], page_open: Callable[[], bool]) -> str | None:
    """Where the browser agent should start: an address, "" for the page that is open now, None when nothing is to be done.

    „Потърси в imot.bg двустаен в Габрово“ is work on the site; „виж https://…“ is only reading.
    """
    text = URL.sub(" ", message or "")
    if len(text) > 700:
        return None
    if len(urls) == 1:
        return urls[0] if _WORK.search(text) and not urls[0].lower().endswith(".pdf") else None
    return "" if not urls and _ON_PAGE.search(text) and _WORK.search(text) and page_open() else None


def browser_stop(result: dict[str, Any]) -> str:
    """Why the work stopped, for the person. A technical message in another language stays inside."""
    why = str(result.get("error") or "").strip(" .")
    return f"Работата в браузъра спря: {why if re.search(r'[а-я]{3}', why) else 'браузърът не отговори'}."


def browser_note(payload: dict[str, Any]) -> str:
    """What was done in the browser, for the answer: only real steps, and honestly what was not reached."""
    done = "; ".join(str(step) for step in payload.get("done") or []) or "нищо"
    note = f"Работа в браузъра по молбата. Направено: {done}."
    if payload.get("message"):
        note += f" {payload['message']}"
    if any("Връзки от страницата:" in str(page.get("text")) for page in payload.get("pages") or [] if isinstance(page, dict)):
        note += " Когато изброяваш обяви или резултати, сложи до всеки адреса му от „Връзки от страницата“."
    if not payload.get("finished"):
        note += " Задачата не е довършена. Кажи го честно и дай каквото вече се вижда на страниците."
    return note


def browser_waits(results: Iterable[dict[str, Any]]) -> str:
    """The line about a step in a site that waits for the person, when the model itself started the work."""
    payloads = (item.get("result") for item in results if item.get("tool") == "browser_task" and item.get("ok"))
    return next((str(row["message"]) for row in payloads if isinstance(row, dict) and (row.get("waiting_approval") or row.get("asks"))), "")


def browser_reply(payload: dict[str, Any]) -> str:
    """The whole answer when the work waits for the person: an approval or a detail they did not give. Otherwise empty."""
    if not (payload.get("waiting_approval") or payload.get("asks")):
        return ""
    steps = "\n".join(f"- {step}" for step in payload.get("done") or [])
    return f"Направих дотук:\n{steps}\n\n{payload.get('message')}".strip()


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


def used_facts(rows: list[dict[str, Any]], reply: str) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    """The learned facts the answer really stands on: the row and the fact. The rest was only in the prompt."""
    numbers, words = evidence_numbers(reply), stems(reply)
    used = []
    for row in rows:
        for fact in as_list(row.get("facts_json")):
            text = str(fact.get("text") or "")
            given, about = evidence_numbers(text), {word for word in stems(text) if not word.isdigit()}
            shared = len(about & words) / len(about) if about else 0
            if (given & numbers and shared >= 0.3) or (not given and shared >= 0.6):
                used.append((row, fact))
    return used


def learned_pages(rows: list[dict[str, Any]], reply: str) -> list[Page]:
    """What was learned earlier, as the pages it came from, so the answer shows its sources without a new search."""
    pages: dict[str, Page] = {}
    for row, fact in used_facts(rows, reply):
        for url in filter(None, (str(fact.get("url") or ""), *(fact.get("agrees") or []))):
            title = str(row.get("source_title") or "") if url == row.get("source_url") else ""
            published = str(fact.get("published") or "") if url == fact.get("url") else ""
            page = pages.setdefault(url, Page(url=url, title=title or host_of(url), published=published))
            page.text += f"{fact.get('text')}\n"
        for item in fact.get("conflicts") or []:
            # Сайтът, който казва друго, също се вижда под отговора: човекът може да го отвори и да прецени.
            pages.setdefault(str(item["url"]), Page(url=str(item["url"]), title=host_of(str(item["url"])), text=str(item.get("value") or "")))
    return list(pages.values())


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
    # Нивото само по себе си не стига: задълбоченото проучване отнема минути и затова се иска изрично.
    depth = request.depth or (turn.agent or {}).get("default_depth") or ""
    return depth == "deep" or deep_wanted(request.message)


def may_go_on(researches: list[Research], query: str, deep: bool) -> bool:
    """Whether one more search is within the budget of the turn and really asks for something else."""
    if len(researches) >= (MAX_ROUNDS if deep else 1) or sum(item.seconds for item in researches) >= MAX_SECONDS:
        return False
    done = [words for item in researches for words in (item.query, *item.searches)]
    return not query or not any(similar(query, words) >= 0.8 for words in done)
