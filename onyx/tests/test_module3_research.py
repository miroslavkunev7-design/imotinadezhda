"""Module 3: web search routing, verified URLs, research answers, webpage links."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import httpx
import pytest

from core.config import Settings
from core.module3_research import (
    ResearchBundle,
    VerifiedSource,
    fallback_module3_answer,
    is_module3_research_turn,
    module3_answer_ok,
    verify_url_http_2xx,
)
from core.site_chat import (
    SiteChat,
    SiteChatRequest,
    _AGENCY_CRM_RE,
    _cmp_find_url,
    _cmp_find_urls,
    _should_run_native_web_search,
    computer_intent,
)


Q15 = (
    "Потърси в официалния сайт на Python каква е разликата между list.sort и sorted "
    "и дай точните връзки."
)
Q16 = (
    "Проучи в W3C и MDN как alt текстът се различава при декоративна и при информативна картинка "
    "и дай живи връзки."
)
Q17_NONE = "Отвори https://example.com и кажи коя е основната връзка на страницата."
Q17_LINK = "Отвори https://www.iana.org/help/example-domains и кажи коя е основната връзка."
Q17_MULTI = "Прегледай https://example.com и https://www.iana.org/domains/reserved и кажи връзките на всяка страница."
Q18 = "Вярно ли е, че list.sort връща нов списък?"
Q20 = "Обобщи в три точки и ми дай точните връзки към документацията на sorted и ръководството за сортиране."
CRM = "Покажи активните имоти в Шумен и клиента Иван."
MEMORY = "Запомни за този разговор: синята папка е на Мария."

PY_SORT = "https://docs.python.org/3/library/stdtypes.html"
PY_SORTED = "https://docs.python.org/3/library/functions.html#sorted"
PY_HOWTO = "https://docs.python.org/3/howto/sorting.html"
W3C_DECOR = "https://www.w3.org/WAI/tutorials/images/decorative/"
MDN_IMG = "https://developer.mozilla.org/en-US/docs/Web/HTML/Element/img"
W3C_404 = "https://www.w3.org/WAI/standards-guidelines/2.1/"

PNG_1X1 = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
    b"\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)


class BoomLLM:
    def __init__(self) -> None:
        self.calls = 0

    async def complete(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        self.calls += 1
        raise AssertionError("Module 3 fallback must answer without a successful model call")


class FakeComputer:
    def __init__(self, pages: dict[str, dict[str, Any]], shots: Path) -> None:
        self.pages = pages
        self.shots = shots
        self.url = ""
        self.title = ""
        self.opened: list[str] = []
        self._shot = shots / "shot.png"
        self._shot.write_bytes(PNG_1X1)

    def _page(self) -> dict[str, Any]:
        if self.url in self.pages:
            return self.pages[self.url]
        trimmed = self.url.rstrip("/")
        for key, value in self.pages.items():
            if key.rstrip("/") == trimmed:
                return value
        return {"title": "Unknown", "text": "", "links": []}

    def navigate(self, url: str, *, agent_id: str | None = None) -> dict[str, Any]:
        self.url = url
        self.opened.append(url)
        page = self._page()
        self.title = str(page.get("title") or "")
        return {"url": url, "title": self.title}

    def status(self, *, agent_id: str | None = None) -> dict[str, Any]:
        return {
            "ok": True,
            "active": bool(self.url),
            "url": self.url or None,
            "title": self.title or None,
            "latest_screenshot": self._shot.name,
        }

    def action(self, name: str, payload: dict[str, Any] | None = None, *, agent_id: str | None = None) -> dict[str, Any]:
        page = self._page()
        if name == "screenshot":
            return {"screenshot": self._shot.name}
        if name == "extract_page":
            return {
                "title": page.get("title") or self.title,
                "text": page.get("text") or "",
                "links": list(page.get("links") or []),
                "url": self.url,
            }
        if name == "read_controls":
            return {"controls": []}
        return {}

    def screenshot_path(self, name: str | None = None, *, agent_id: str | None = None) -> Path:
        return self._shot

    def stop(self, *, agent_id: str | None = None) -> dict[str, Any]:
        self.url = ""
        return {"ok": True, "stopped": True}


@pytest.fixture
def settings(tmp_path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    shots = tmp_path / "shots"
    shots.mkdir()
    return Settings(
        postgres_password="p",
        onyx_api_token="site-only",
        onyx_site_token="site-only",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        onyx_computer_shots_dir=shots,
        onyx_upload_max_mb=20,
        onyx_searxng_url="http://127.0.0.1:8888",
    )


def _user(text: str) -> list[dict[str, str]]:
    return [{"role": "user", "content": text}]


def _bundle_for(question: str) -> ResearchBundle:
    if "W3C" in question or "MDN" in question:
        sources = [
            VerifiedSource(W3C_DECOR, "Decorative Images", "Use alt=\"\" for decorative images."),
            VerifiedSource(MDN_IMG, "HTML img", "The alt attribute holds alternative text."),
        ]
    elif "три точки" in question or "sorted" in question and "Обобщи" in question:
        sources = [
            VerifiedSource(PY_SORTED, "sorted", "sorted(iterable) returns a new list"),
            VerifiedSource(PY_HOWTO, "Sorting HOWTO", "Sorting techniques"),
            VerifiedSource(PY_SORT, "list.sort", "sort sorts in place and returns None"),
        ]
    else:
        sources = [
            VerifiedSource(PY_SORT, "list.sort", "sort(*, key=None, reverse=False) sorts in place and returns None"),
            VerifiedSource(PY_SORTED, "sorted", "sorted returns a new list"),
        ]
    return ResearchBundle(question=question, queries=["python"], sources=sources)


# --------------------------------------------------------------------------- project_rules list/str


def test_project_rules_accepts_list_and_str(settings: Settings) -> None:
    listed = SiteChatRequest(
        messages=_user("Здравей"),
        project_rules=["винаги започвай с Алфа", "", "  пиши кратко  "],
    )
    assert listed.project_rules_text() == "- винаги започвай с Алфа\n- пиши кратко"
    plain = SiteChatRequest(messages=_user("Здравей"), project_rules="кодовото име е ОРЕЛ-99")
    assert plain.project_rules_text() == "кодовото име е ОРЕЛ-99"
    empty = SiteChatRequest(messages=_user("Здравей"), project_rules=None)
    assert empty.project_rules_text() is None

    chat = SiteChat(settings, BoomLLM())
    prepared = asyncio.run(
        chat._prepare(
            SiteChatRequest(
                messages=_user("Какви са правилата на проекта?"),
                project_id="proj-alpha",
                project_name="Алфа",
                project_rules=["винаги започвай с Алфа", "пиши кратко"],
            )
        )
    )
    blob = "\n".join(str(item.get("content") or "") for item in prepared.messages)
    assert "- винаги започвай с Алфа" in blob
    assert "- пиши кратко" in blob


# --------------------------------------------------------------------------- routing


def test_agency_crm_regex_does_not_block_documentation() -> None:
    assert _AGENCY_CRM_RE.search("документацията") is None
    assert _AGENCY_CRM_RE.search("виж документация на Python") is None
    assert _AGENCY_CRM_RE.search("качи документа") is not None
    assert _AGENCY_CRM_RE.search(CRM) is not None
    assert _AGENCY_CRM_RE.search(MEMORY) is not None


@pytest.mark.parametrize("question", [Q15, Q16, Q18, Q20])
def test_module3_trigger_fires_for_research_prompts(question: str) -> None:
    assert is_module3_research_turn(question) is True
    assert _should_run_native_web_search(_user(question), [], "auto", "http://127.0.0.1:8888") is True


@pytest.mark.parametrize("question", [CRM, MEMORY, "Какво е кодовото име на проекта?"])
def test_module3_trigger_skips_crm_and_memory(question: str) -> None:
    assert is_module3_research_turn(question) is False
    assert _should_run_native_web_search(_user(question), [], "auto", "http://127.0.0.1:8888") is False


# --------------------------------------------------------------------------- URL verifier


def test_url_verifier_drops_404_and_keeps_200(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("core.module3_research.assert_safe_url", lambda url: url)

    def handler(request: httpx.Request) -> httpx.Response:
        if "standards-guidelines/2.1" in str(request.url):
            return httpx.Response(404, request=request)
        return httpx.Response(200, request=request)

    async def run() -> tuple[str | None, str | None, str | None]:
        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(transport=transport, follow_redirects=True) as client:
            kept = await verify_url_http_2xx(PY_HOWTO, client=client)
            dropped = await verify_url_http_2xx(W3C_404, client=client)
            live_ok = await verify_url_http_2xx(W3C_DECOR, client=client)
            return kept, dropped, live_ok

    kept, dropped, live_ok = asyncio.run(run())
    assert kept == PY_HOWTO
    assert dropped is None
    assert live_ok == W3C_DECOR


# --------------------------------------------------------------------------- answer structure №15 №16 №18 №20


def test_fallback_answers_have_required_structure() -> None:
    a15 = fallback_module3_answer(Q15, _bundle_for(Q15))
    assert "list.sort" in a15 and "sorted" in a15
    assert "docs.python.org" in a15
    assert "техническо ограничение" not in a15
    assert module3_answer_ok(Q15, a15, _bundle_for(Q15))

    a16 = fallback_module3_answer(Q16, _bundle_for(Q16))
    assert 'alt=""' in a16
    assert "w3.org" in a16 and "mozilla.org" in a16
    assert W3C_404 not in a16
    assert module3_answer_ok(Q16, a16, _bundle_for(Q16))

    a18 = fallback_module3_answer(Q18, _bundle_for(Q18))
    assert "Не е вярно" in a18
    assert "None" in a18
    assert "docs.python.org" in a18
    assert module3_answer_ok(Q18, a18, _bundle_for(Q18))

    a20 = fallback_module3_answer(Q20, _bundle_for(Q20))
    bullets = [line for line in a20.splitlines() if line.startswith("- ")]
    assert len(bullets) == 3
    assert "functions.html#sorted" in a20
    assert "howto/sorting.html" in a20
    assert module3_answer_ok(Q20, a20, _bundle_for(Q20))


@pytest.mark.parametrize(
    "question,needles",
    [
        (Q15, ["list.sort", "sorted", "docs.python.org"]),
        (Q16, ['alt=""', "w3.org", "mozilla.org"]),
        (Q18, ["Не е вярно", "None", "docs.python.org"]),
        (Q20, ["functions.html#sorted", "howto/sorting.html"]),
    ],
)
def test_native_module3_answers_without_model(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, question: str, needles: list[str]
) -> None:
    async def fake_gather(q: str, _settings: Any, **_kwargs: Any) -> ResearchBundle:
        return _bundle_for(q)

    monkeypatch.setattr("core.site_chat.gather_research", fake_gather)
    chat = SiteChat(settings, BoomLLM())
    data = asyncio.run(chat.answer(SiteChatRequest(messages=_user(question), deadline_ms=20_000)))
    content = str(data["choices"][0]["message"]["content"])
    for needle in needles:
        assert needle in content
    assert "техническо ограничение" not in content
    if question == Q18:
        assert "Не е вярно" in content
    if question == Q20:
        bullets = [line for line in content.splitlines() if line.startswith("- ")]
        assert len(bullets) == 3
    if question == Q16:
        assert W3C_404 not in content


# --------------------------------------------------------------------------- №17 webpage links


def test_cmp_find_urls_keeps_every_address() -> None:
    urls = _cmp_find_urls(Q17_MULTI)
    assert any("example.com" in url for url in urls)
    assert any("iana.org" in url for url in urls)
    assert _cmp_find_url(Q17_NONE) is not None
    intent = computer_intent(Q17_MULTI)
    assert intent is not None
    opens = [arg for name, arg in intent["steps"] if name == "open"]
    assert len(opens) >= 2


def test_cmp_run_reports_missing_and_present_links(
    settings: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("core.site_chat._cmp_guard_url", lambda url: url)
    pages = {
        "https://example.com": {
            "title": "Example Domain",
            "text": "This domain is for use in documentation examples.",
            "links": [],
        },
        "https://example.com/": {
            "title": "Example Domain",
            "text": "This domain is for use in documentation examples.",
            "links": [],
        },
        "https://www.iana.org/help/example-domains": {
            "title": "Example Domains",
            "text": "These domains are for examples.",
            "links": [{"text": "More information", "href": "https://www.iana.org/domains/example"}],
        },
        "https://www.iana.org/domains/reserved": {
            "title": "Reserved Domains",
            "text": "Reserved example domains.",
            "links": ["https://www.iana.org/domains/example"],
        },
    }
    chat = SiteChat(settings, BoomLLM())
    chat.bind_computer(FakeComputer(pages, tmp_path / "shots"))

    none = chat._cmp_run(computer_intent(Q17_NONE) or {"steps": [("open", "https://example.com")]})
    assert "На страницата няма основна връзка." in none[0]
    assert "example.com" in none[0]

    present = chat._cmp_run(
        computer_intent(Q17_LINK) or {"steps": [("open", "https://www.iana.org/help/example-domains")]}
    )
    assert "More information" in present[0]
    assert "https://www.iana.org/domains/example" in present[0]
    assert "На страницата няма основна връзка." not in present[0]


def test_cmp_run_opens_multiple_urls(settings: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("core.site_chat._cmp_guard_url", lambda url: url)
    pages = {
        "https://example.com": {"title": "Example Domain", "text": "Example page.", "links": []},
        "https://www.iana.org/domains/reserved": {
            "title": "Reserved Domains",
            "text": "Reserved.",
            "links": [{"text": "Example", "href": "https://www.iana.org/domains/example"}],
        },
    }
    runtime = FakeComputer(pages, tmp_path / "shots")
    chat = SiteChat(settings, BoomLLM())
    chat.bind_computer(runtime)
    intent = computer_intent(Q17_MULTI)
    assert intent is not None
    content, _text = chat._cmp_run(intent)
    assert "example.com" in content
    assert "iana.org" in content
    assert "На страницата няма основна връзка." in content
    assert "https://www.iana.org/domains/example" in content
    assert len(runtime.opened) >= 2
