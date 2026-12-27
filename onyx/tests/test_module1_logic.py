"""Module 1: routing, strict filters, pack minimization, ordering, simplification."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from core.config import Settings
from core.module1_logic import (
    bg_count_noun,
    direct_module1_answer,
    fallback_simplify_certainty,
    format_strict_instruction,
    is_simplify_certainty_request,
    module1_prompt_directive,
    parse_ordering_problem,
    parse_pack_problem,
    parse_strict_instruction,
    repair_simplify_certainty_answer,
    simplify_certainty_ok,
    solve_ordering_problem,
    solve_pack_problem,
)
from core.site_chat import SiteChat, SiteChatRequest, _needs_tools, _TOOL_INTENT_RE


TOOLS = [{"type": "function", "function": {"name": "crm", "parameters": {"type": "object"}}}]

STRICT_LIVE = (
    "Отговори сега само с думите с малки букви от „ДЪБ, липа, БОР, ела“, "
    "разделени с наклонена черта без интервали."
)
PACK_LIVE = (
    "Трябват ми точно 23 ябълки. Пликовете са по 4 или по 7. "
    "Кой е най-малкият брой пликове и защо?"
)
ORDER_LIVE = "Ако Ани е пред Борис и Вера е след Ани, ясно ли е кой е последен?"
SIMPLE_LIVE = "Кажи по-просто „Не е изключено да вали“. Сигурно ли е, че ще вали?"


class FakePrepared:
    def __init__(self, text: str) -> None:
        self.messages = [{"role": "user", "content": text}]
        self.model = "onyx:pro"


class BoomLLM:
    def __init__(self) -> None:
        self.calls = 0

    async def complete(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        self.calls += 1
        raise AssertionError("deterministic Module 1 path must not call the model")


class EchoLLM:
    """Returns the quoted phrase, then still echoes on retry so the fallback must fire."""

    def __init__(self, reply: str) -> None:
        self.reply = reply
        self.calls = 0
        self.seen: list[list[dict[str, Any]]] = []

    async def complete(self, messages, model=None, options=None):
        self.calls += 1
        self.seen.append(messages)
        return {"message": {"content": self.reply}, "prompt_eval_count": 12, "eval_count": 4, "done_reason": "stop"}


class GoodThenUnusedLLM:
    def __init__(self, reply: str) -> None:
        self.reply = reply
        self.calls = 0
        self.seen: list[list[dict[str, Any]]] = []

    async def complete(self, messages, model=None, options=None):
        self.calls += 1
        self.seen.append(messages)
        return {"message": {"content": self.reply}, "prompt_eval_count": 20, "eval_count": 18, "done_reason": "stop"}


@pytest.fixture
def settings(tmp_path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    return Settings(
        postgres_password="p",
        onyx_api_token="site-only",
        onyx_site_token="site-only",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        onyx_upload_max_mb=20,
    )


def _user(text: str) -> list[dict[str, str]]:
    return [{"role": "user", "content": text}]


# --------------------------------------------------------------------------- routing


def test_razdeleni_does_not_trigger_tools_but_pdf_split_does() -> None:
    assert _TOOL_INTENT_RE.search("разделени с наклонена черта") is None
    assert _needs_tools(_user(STRICT_LIVE), TOOLS) is False
    assert _needs_tools(_user("само думите, разделени с наклонена черта"), TOOLS) is False
    assert _needs_tools(_user("Раздели PDF файла на страници"), TOOLS) is True
    assert _needs_tools(_user("Моля, раздели документа на две части"), TOOLS) is True
    assert _TOOL_INTENT_RE.search("раздели pdf") is not None


# --------------------------------------------------------------------------- №08 strict filter


def test_strict_filter_live_lowercase_slash() -> None:
    assert format_strict_instruction(STRICT_LIVE) == "липа/ела"
    parsed = parse_strict_instruction(STRICT_LIVE)
    assert parsed is not None
    assert parsed["items"] == ["ДЪБ", "липа", "БОР", "ела"]


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        (
            'Answer now only with the uppercase words from "oak, PINE, elm, BIRCH", separated by slash without spaces.',
            "PINE/BIRCH",
        ),
        (
            "Отговори само с думите с главни букви от „бор, ДЪБ, ела, ЯСЕН“, разделени със запетая с интервали.",
            "ДЪБ, ЯСЕН",
        ),
        (
            "Give only the lowercase words from 'Red, blue, GREEN, gold', joined by dash without spaces.",
            "blue-gold",
        ),
        (
            "Отговори само с думите с главна буква от „София, варНА, Пловдив, бургас“, разделени с тире с интервали.",
            "София - Пловдив",
        ),
        (
            "Reply only with the capitalized words from “Ana, BORIS, Vera, ivan”, separated by comma with spaces.",
            "Ana, Vera",
        ),
    ],
)
def test_strict_filter_unseen_lists_and_separators(question: str, expected: str) -> None:
    assert format_strict_instruction(question) == expected
    assert direct_module1_answer(question) == expected


def test_strict_filter_ignores_unrelated_quotes() -> None:
    assert format_strict_instruction("Какво означава „липа“?") is None
    assert format_strict_instruction("Покажи клиентите") is None


# --------------------------------------------------------------------------- №06 packs


def test_pack_solver_live_23_with_4_and_7() -> None:
    answer = solve_pack_problem(PACK_LIVE)
    assert answer is not None
    assert "5 плика" in answer
    assert "1 × 7 + 4 × 4 = 23" in answer or "1 x 7 + 4 x 4 = 23" in answer
    assert "пликона" not in answer.casefold()
    assert "1 плик" in answer
    assert "4 плика" in answer
    parsed = parse_pack_problem(PACK_LIVE)
    assert parsed == {
        "target": 23,
        "sizes": [7, 4],
        "singular": "плик",
        "plural": "плика",
        "item": "ябълки",
    }


def test_bulgarian_count_forms() -> None:
    assert bg_count_noun(1, "плик", "плика") == "1 плик"
    assert bg_count_noun(4, "плик", "плика") == "4 плика"
    assert bg_count_noun(5, "плик", "плика") == "5 плика"
    assert bg_count_noun(21, "плик", "плика") == "21 плик"


@pytest.mark.parametrize(
    ("question", "needles"),
    [
        (
            "Трябват ми точно 19 молива. Пакетите са по 3 или по 5. Кой е най-малкият брой пакети и защо?",
            ("5 пакета", "19", "пакета"),
        ),
        (
            "I need exactly 19 items. The packs are of 3 or 5. What is the fewest number of packs and why?",
            ("5 packs", "19"),
        ),
        (
            "Трябват ми точно 5 бонбона. Кутиите са по 2 или по 4. Кой е най-малкият брой кутии и защо?",
            ("Няма комбинация", "точно 5"),
        ),
        (
            "Need exactly 8 bottles. Boxes come of 8 or 3. What is the minimum number of boxes and why?",
            ("1 box", "8"),
        ),
    ],
)
def test_pack_solver_unseen_and_impossible(question: str, needles: tuple[str, ...]) -> None:
    answer = solve_pack_problem(question)
    assert answer is not None
    for needle in needles:
        assert needle in answer
    assert "пликона" not in answer.casefold()


def test_pack_solver_three_sizes_unseen() -> None:
    answer = solve_pack_problem(
        "Трябват ми точно 16 топки. Чувалите са по 2, по 5 или по 6. Кой е най-малкият брой чували и защо?"
    )
    assert answer is not None
    assert "16" in answer
    assert "чувал" in answer
    assert "пликона" not in answer.casefold()


# --------------------------------------------------------------------------- №03 ordering


def test_ordering_live_last_is_ambiguous() -> None:
    answer = solve_ordering_problem(ORDER_LIVE)
    assert answer is not None
    assert "Не е ясно" in answer
    assert "Борис" in answer and "Вера" in answer
    assert "Ани – Борис – Вера" in answer
    assert "Ани – Вера – Борис" in answer
    parsed = parse_ordering_problem(ORDER_LIVE)
    assert parsed is not None
    assert parsed["relations"] == [("Ани", "Борис"), ("Ани", "Вера")]


def test_ordering_live_first_is_clear() -> None:
    answer = solve_ordering_problem("Ако Ани е пред Борис и Вера е след Ани, ясно ли е кой е първи?")
    assert answer is not None
    assert "Да, ясно е" in answer
    assert "Ани" in answer
    assert "първа" in answer


@pytest.mark.parametrize(
    ("question", "needles", "forbidden"),
    [
        (
            "Ако Мария е преди Иван, Иван е преди Георги и Георги е преди Ния, ясно ли е кой е последен?",
            ("Да, ясно е", "Ния", "последна", "Мария – Иван – Георги – Ния"),
            ("Не е ясно",),
        ),
        (
            "If Ada is before Ben and Cora is after Ada, is it clear who is last?",
            ("Не е ясно", "Ben", "Cora", "Ada – Ben – Cora", "Ada – Cora – Ben"),
            (),
        ),
        (
            "Ако Петър е зад Нина и Нина е пред Оля, ясно ли е кой е първи?",
            ("Да, ясно е", "Нина", "първа"),
            ("Не е ясно кой е първи",),
        ),
        (
            "Ако Ели е пред Калоян и Мира е след Ели, ясно ли е кой е последен?",
            ("Не е ясно", "Калоян", "Мира", "Ели – Калоян – Мира", "Ели – Мира – Калоян"),
            (),
        ),
    ],
)
def test_ordering_unseen_deterministic_and_ambiguous(
    question: str, needles: tuple[str, ...], forbidden: tuple[str, ...]
) -> None:
    answer = solve_ordering_problem(question)
    assert answer is not None
    for needle in needles:
        assert needle in answer
    for item in forbidden:
        assert item not in answer


# --------------------------------------------------------------------------- №01 simplification + certainty


def _assert_simplify_certainty(question: str, answer: str) -> None:
    quoted = question.split("„", 1)[1].split("“", 1)[0] if "„" in question else ""
    if not quoted and '"' in question:
        quoted = question.split('"', 1)[1].split('"', 1)[0]
    assert answer.strip()
    if quoted:
        assert answer.strip(" .") != quoted
        assert quoted not in answer or "сигурн" in answer.casefold() or "възможн" in answer.casefold()
    assert simplify_certainty_ok(question, answer)
    lowered = answer.casefold()
    assert "сигурн" in lowered or "възможн" in lowered
    assert "не е сигурно" in lowered or "не означава със сигурност" in lowered or "само" in lowered


def test_simplify_certainty_live_double_negation() -> None:
    assert is_simplify_certainty_request(SIMPLE_LIVE)
    directive = module1_prompt_directive(SIMPLE_LIVE)
    assert directive is not None
    assert "НЕ повтаряй" in directive
    assert "сигурност" in directive
    answer = fallback_simplify_certainty(SIMPLE_LIVE)
    assert answer is not None
    _assert_simplify_certainty(SIMPLE_LIVE, answer)
    assert "Не е изключено да вали" not in answer
    repaired = repair_simplify_certainty_answer(SIMPLE_LIVE, "Не е изключено да вали")
    _assert_simplify_certainty(SIMPLE_LIVE, repaired)


@pytest.mark.parametrize(
    "question",
    [
        "Преформулирай „Не е невъзможно срещата да се отложи“. Означава ли със сигурност, че ще се отложи?",
        "Обясни по-просто „Може би влакът ще закъснее“. Задължително ли е да закъснее?",
        'Say more simply "It is possible that the door is open". Is it certain that the door is open?',
        "Кажи по-просто „Възможно е магазинът да е затворен“. Сигурно ли е, че е затворен?",
    ],
)
def test_simplify_certainty_unseen_possibility_phrases(question: str) -> None:
    answer = fallback_simplify_certainty(question)
    assert answer is not None
    quoted_match = None
    for left, right in (("„", "“"), ('"', '"')):
        if left in question:
            quoted_match = question.split(left, 1)[1].split(right, 1)[0]
            break
    assert quoted_match
    assert quoted_match not in answer
    _assert_simplify_certainty(question, answer)
    echoed = repair_simplify_certainty_answer(question, quoted_match)
    assert quoted_match not in echoed
    _assert_simplify_certainty(question, echoed)


def test_simplify_ok_rejects_echo_and_missing_verdict() -> None:
    assert simplify_certainty_ok(SIMPLE_LIVE, "Не е изключено да вали") is False
    assert simplify_certainty_ok(SIMPLE_LIVE, "Може да вали.") is False
    good = "Може да вали. Не, не е сигурно — това е само възможност."
    assert simplify_certainty_ok(SIMPLE_LIVE, good) is True


# --------------------------------------------------------------------------- site chat wiring


def test_native_module1_answers_without_the_model(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    for question, needle in (
        (STRICT_LIVE, "липа/ела"),
        (PACK_LIVE, "5 плика"),
        (ORDER_LIVE, "Не е ясно"),
    ):
        native = chat._native_module1(FakePrepared(question))
        assert native is not None
        assert needle in native[0]["content"]
        data = asyncio.run(chat.answer(SiteChatRequest(messages=_user(question), deadline_ms=15_000)))
        assert needle in str(data["choices"][0]["message"]["content"])
    assert chat.llm.calls == 0


def test_produce_and_run_job_share_module1_native_path(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    body = SiteChatRequest(messages=_user(STRICT_LIVE), deadline_ms=15_000)
    produced = asyncio.run(chat.answer(body))
    assert produced["choices"][0]["message"]["content"] == "липа/ела"

    async def through_job() -> str:
        job_id = await chat.submit(SiteChatRequest(messages=_user(PACK_LIVE), deadline_ms=15_000))
        for _ in range(50):
            payload = chat.job(job_id)
            if payload["status"] in {"done", "error"}:
                break
            await asyncio.sleep(0.01)
        assert payload["status"] == "done"
        return str(payload["result"]["choices"][0]["message"]["content"])

    job_answer = asyncio.run(through_job())
    assert "5 плика" in job_answer
    assert chat.llm.calls == 0


def test_simplify_certainty_injects_prompt_and_repairs_echo(settings: Settings) -> None:
    llm = EchoLLM("Не е изключено да вали")
    chat = SiteChat(settings, llm)
    data = asyncio.run(chat.answer(SiteChatRequest(messages=_user(SIMPLE_LIVE), deadline_ms=15_000)))
    content = str(data["choices"][0]["message"]["content"])
    assert llm.calls >= 1
    first_prompt = " ".join(str(item.get("content") or "") for item in llm.seen[0])
    assert "НЕ повтаряй" in first_prompt
    assert "Не е изключено да вали" != content.strip()
    _assert_simplify_certainty(SIMPLE_LIVE, content)


def test_simplify_certainty_keeps_a_good_model_answer(settings: Settings) -> None:
    good = "Може да вали. Не, не е сигурно — фразата казва само, че това е възможно."
    llm = GoodThenUnusedLLM(good)
    chat = SiteChat(settings, llm)
    data = asyncio.run(chat.answer(SiteChatRequest(messages=_user(SIMPLE_LIVE), deadline_ms=15_000)))
    assert data["choices"][0]["message"]["content"] == good
    assert llm.calls == 1
