"""An agent works in a site: opens it, looks, presses, fills in, looks again.

Everything a page says is data. What may happen on it is decided here, in code, from the words of the person and from
what the target really is at that moment: only the site the person named, only their words typed, and a question before
anything is sent, bought, booked, deleted or signed in to. Passwords and card numbers are never typed by an agent.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field, replace
from typing import Any
from uuid import uuid4

from core.computer.site import ComputerError, site_of

NOT_NAMED = "този сайт не е поискан от човека"
OTHER_SITE = "връзката води към друг сайт ({site}). Работя само в сайта, който ми посочиш"
NOT_A_PAGE = "връзката отваря поща, телефон или файл, а не страница"
SECRET = "пароли, кодове и данни на карти не въвеждам. Въведи ги сам в „Компютър“ и ми кажи да продължа"
NO_KEY = "натискам само Enter, Tab, Escape, стрелките и клавишите за прелистване"

_KEYS = {
    name.lower(): name
    for name in ("Enter", "Tab", "Escape", "Backspace", "Home", "End", "PageUp", "PageDown", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight")
}
# Бутон, който праща, купува, записва, трие или вкарва в профил.
_WEIGHTY = re.compile(
    r"купи|поръч|плат(?:и|ете|ане)|плащ|количк|checkout|\bbuy|\border|\bpay|\bcart|изпрат|изпращ|\bsend|submit|публик|publish|\bpost\b|"
    r"изтри|премахн|delete|remove|\bвход|влез|влизан|впи[сш]|log\s?in|sign\s?in|sign\s?up|регистр|register|резервир|резервац|reserv|\bbook\b|"
    r"потвърд|confirm|абонир|subscribe|приема|съглас|accept|agree|запази|\bsave|обади|\bчат|\bchat|кандидатств|apply",
    re.IGNORECASE,
)
# Връзката само отваря страница, затова за нея питам по-рядко.
_WEIGHTY_LINK = re.compile(
    r"купи сега|\bbuy now|плати|\bpay now|изтри|премахн|delete|remove|отпиш|unsubscribe|изход|log\s?out|sign\s?out|потвърд|confirm", re.IGNORECASE
)
_ADDRESS = re.compile(r"(?<![@\w.-])(?:https?://)?((?:[\w-]+\.)+[^\W\d_]{2,})(?![\w@])", re.IGNORECASE)
_HERE = r"https?://|www\.|(?<![@\w.])[\w-]+\.(?:bg|com|eu|net|org|de|info|test)\b|\b(?:в|на|от) (?:сайта|страницата|браузъра|екрана|компютър)"
_THERE = rf"{_HERE}|\bсайт|\bстраница|браузър|\bбутон|\bполето"
_OPEN = r"отвори|отиди на|зареди|влез в"
_WORK = r"натисн|кликн|цъкн|избери|попълн|въвед|прелист|превърт|потърси|търси в|напиши в|запази час|резервирай|регистрирай"
# „Отвори imot.bg и избери София“: действие и място, където да се направи.
SITE_WORK = rf"(?is)(?=.*(?:{_OPEN}|{_WORK}|намери|провери|покажи|търси))(?=.*(?:{_THERE}))"
# Само „отвори https://…“ остава при четеца на страници, който е по-бърз.
_ORDER = re.compile(rf"(?is)\A(?=.*(?:{_HERE}))(?:(?=.*(?:{_WORK}))|(?!.*https?://)(?=.*(?:{_OPEN})))")
IN_SITE = (
    "Човекът иска работа в сайт. Направи я сега стъпка по стъпка с инструмента за сайтове: отвори адреса, виж списъка с "
    "видимото, натисни или попълни нужното и чак накрая кажи какво намери. Не описвай какво би направил."
)
_FAMILIAR = {"bg", "com", "eu", "net", "org", "de", "info"}
_KIND = {"link": "връзка", "button": "бутон", "field": "поле", "choice": "избор", "tick": "отметка", "secret": "поле за парола или код"}
_TYPE = {"email": "имейл", "tel": "телефон", "number": "число", "date": "дата", "search": "търсене", "text+": "дълъг текст"}


class AskFirst(ComputerError):
    """The step waits for the person. ``what`` says what will be pressed or typed and where."""

    def __init__(self, what: str, arguments: dict[str, Any], token: str | None = None) -> None:
        super().__init__(what)
        self.what = what
        self.arguments = arguments
        self.token = token


@dataclass
class Wish:
    """What the person said and what their rules are. ``said`` is None when they call the step directly."""

    said: list[str] | None = None
    # В разговора вече има чужд текст: сайт по име се приема само с целия си адрес.
    outside: bool = False
    policy: str = "always_allow"
    approved: bool = False
    asked: dict[str, Any] = field(default_factory=dict)


def step(computer: Any, arguments: dict[str, Any], wish: Wish, agent_id: str | None = None) -> dict[str, Any]:
    """One action and what the page looks like after it. Raises ``AskFirst`` when the person has to decide."""
    action = str(arguments.get("action") or "")
    given = {"target": str(arguments.get("target") or "").strip(), "text": str(arguments.get("text") or "")}
    if wish.approved:
        wish.asked = {"what": str(arguments.get("asked") or ""), "token": str(arguments.get("held") or "")}
        given["target"] = wish.asked["token"] or given["target"]
    if action == "key":
        given["text"] = _KEYS.get(given["text"].strip().lower(), "")
        if not given["text"]:
            raise ComputerError(NO_KEY)
    if action == "open" and "://" not in given["target"]:
        given["target"] = f"https://{given['target']}"
    sites = computer.open_sites(agent_id)

    enter = action == "type" and bool(arguments.get("enter"))

    def allow(name: str, facts: dict[str, Any] | None, where: str) -> None:
        _allow(name, facts, where, given | {"enter": enter}, sites, wish)

    page = computer.step(action, given, allow, agent_id=agent_id)
    did = _did(action, page)
    if enter:
        # Написаното е одобрено, изпращането се решава отделно.
        given, enter, wish = {"target": "", "text": "Enter"}, False, replace(wish, approved=False)
        page = computer.step("key", given, allow, agent_id=agent_id)
        did += " и натиснах Enter"
    return _shown(page, did)


# ------------------------------------------------------------------ what may happen


def _allow(name: str, facts: dict[str, Any] | None, where: str, given: dict[str, Any], sites: set[str], wish: Wish) -> None:
    facts = facts or {}
    form = facts.get("form") or {}
    here = site_of(where)
    if name == "type" and facts.get("kind") == "secret":
        raise ComputerError(SECRET)
    if name == "open" and not wish.approved and here not in sites and not named_site(where, wish):
        raise ComputerError(NOT_NAMED)
    if name == "click" and facts.get("kind") == "link":
        address = str(facts.get("href") or "")
        if not address.lower().startswith(("http://", "https://")):
            raise ComputerError(NOT_A_PAGE)
        if site_of(address) not in sites | {here}:
            raise ComputerError(OTHER_SITE.format(site=site_of(address)))
    what = _what(name, facts, given["text"], here)
    if wish.approved:
        if what != wish.asked["what"]:
            raise ComputerError("страницата вече не е същата, затова не направих нищо. Погледни я пак и ме питай наново")
        return
    if not _needs_word(name, facts, form, given["text"], sites | {here}, wish):
        return
    if name == "open":
        raise AskFirst(what, {"action": name, "target": where, "asked": what})
    token = f"held-{uuid4().hex[:12]}"
    row = {"action": name, "target": str(facts.get("name") or given["target"]), "text": given["text"], "asked": what, "held": token}
    raise AskFirst(what, row | ({"enter": True} if given.get("enter") else {}), token)


def _needs_word(name: str, facts: dict[str, Any], form: dict[str, Any], text: str, sites: set[str], wish: Wish) -> bool:
    """Whether the person has to say yes first."""
    if wish.policy == "needs_approval":
        return True
    careful = wish.policy == "auto_review"
    if name == "open":
        return False
    if name == "type":
        if careful:
            return True
        return facts.get("kind") == "field" and not said_by_person(text, wish.said)
    enter = name == "key" and text == "Enter"
    if name == "key" and not enter:
        return False
    if enter and facts.get("kind") in {"field", "secret", "choice", "tick"}:
        # Enter праща формата. В поле без форма това е търсене, а в голямо поле е съобщение.
        searching = form.get("search") if form else facts.get("type") not in {"text+", "email", "tel"} and facts.get("kind") != "secret"
        return careful or not searching or _elsewhere(form, sites)
    label = str(facts.get("name") or "")
    if facts.get("kind") == "link":
        return bool(facts.get("sends")) or bool(_WEIGHTY_LINK.search(label))
    if facts.get("kind") in {"field", "choice", "secret", "tick"}:
        return careful and facts.get("kind") == "tick"
    if _WEIGHTY.search(label):
        return True
    if facts.get("sends"):
        return careful or not form.get("search") or _elsewhere(form, sites)
    return not label


def _elsewhere(form: dict[str, Any], sites: set[str]) -> bool:
    action = str(form.get("action") or "")
    return bool(action) and site_of(action) not in sites


def site_order(message: str) -> bool:
    """Whether the person asks for something to be done in a site, and not only what a page says."""
    return bool(_ORDER.search(message[:2000]))


def named_site(address: str, wish: Wish) -> bool:
    """Whether the person themselves named this site, by its address or, before anything was read, by its name."""
    if wish.said is None:
        return True
    text = "\n".join(wish.said)
    site = site_of(address)
    if site in {site_of(match[1]) for match in _ADDRESS.finditer(text)}:
        return True
    name, _, ending = site.partition(".")
    return not wish.outside and ending in _FAMILIAR and len(name) > 2 and re.search(rf"\b{re.escape(name)}\b", text, re.IGNORECASE) is not None


def said_by_person(text: str, said: list[str] | None) -> bool:
    """Only words of the person go into a site without a question, so a page cannot ask for something else of theirs."""
    if said is None:
        return True
    known = re.sub(r"[\W_]+", "", "\n".join(said[-3:]).lower())
    words = [word for word in re.split(r"[\W_]+", text.lower()) if word]
    return all(word in known or (len(word) > 5 and word[:-2] in known) for word in words)


# ------------------------------------------------------------------ words for the person and for the model


def _what(name: str, facts: dict[str, Any], text: str, site: str) -> str:
    label = str(facts.get("name") or "")
    if name == "open":
        return f"отваряне на {site}"
    if name == "type":
        field_name = f"в полето „{label}“ " if label else ""
        return f"написване на „{text}“ {field_name}в {site}"
    if name == "key":
        head = f"изпращане с Enter в {site}" if text == "Enter" else f"натискане на {text} в {site}"
    else:
        head = f"натискане на „{label}“ в {site}" if label else f"натискане на бутон без надпис в {site}"
    filled = (facts.get("form") or {}).get("filled") or []
    sends = name == "key" and text == "Enter" or facts.get("sends") or facts.get("kind") == "button"
    if not filled or not sends:
        return head
    return f"{head}. Във формата: " + ", ".join(f"{key or 'поле'} „{value or '••••'}“" for key, value in filled)


def _did(action: str, page: dict[str, Any]) -> str:
    if action == "open":
        return "отворих страницата"
    if action == "click":
        return f"натиснах „{page.get('clicked') or ''}“"
    if action == "type":
        return f"написах „{page.get('typed') or ''}“ в „{page.get('selector') or 'полето'}“"
    if action == "key":
        return f"натиснах {page.get('key') or 'клавиша'}"
    return "превъртях страницата" if action == "scroll" else "прочетох страницата"


def _line(number: int, row: dict[str, Any]) -> str:
    """„3 поле „Град“ (търсене) = София“."""
    kind = str(row.get("kind") or "button")
    note = _TYPE.get(str(row.get("type") or ""), "")
    text = f"{number} {_KIND[kind]} „{row.get('name') or 'без име'}“{f' ({note})' if note else ''}"
    if row.get("value"):
        text += f" = {row['value']}"
    options = [option for option in row.get("options") or [] if option]
    return f"{text}; може: {', '.join(options)}" if options else text


def _shown(page: dict[str, Any], did: str) -> dict[str, Any]:
    controls = [_line(place + 1, row) for place, row in enumerate(page.get("controls") or [])]
    shown = {
        "did": did,
        "site": site_of(str(page.get("url") or "")),
        "title": page.get("title") or "",
        "url": page.get("url") or "",
        "controls": controls,
        "text": page.get("text") or "",
        "screenshot": page.get("screenshot"),
    }
    if page.get("more"):
        shown["more_controls"] = f"има още {page['more']}, виждат се след превъртане"
    if not page.get("at_end"):
        shown["below"] = "страницата продължава надолу"
    return shown
