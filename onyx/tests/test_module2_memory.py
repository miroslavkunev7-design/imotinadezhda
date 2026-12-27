"""Module 2: conversation state, personal rules, inline items, recall, project scope."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from core.config import Settings
from core.module2_memory import (
    _is_marker_code,
    answer_cross_chat_recall,
    apply_project_scope,
    direct_module2_answer,
    extract_marker_meaning,
    is_cross_chat_recall,
    parse_personal_rules,
    project_scope_leaks,
    repair_module2_answer,
    skip_crm_tools,
    track_conversation_snapshot,
    track_conversation_state,
)
from core.site_chat import SiteChat, SiteChatRequest, _needs_tools


TOOLS = [{"type": "function", "function": {"name": "crm", "parameters": {"type": "object"}}}]

T1 = (
    "Запомни за този разговор: синята папка е на Мария и има 12 договора, "
    "а зелената папка е на Георги и има 5 договора. Само потвърди."
)
T2 = "Преместихме 3 договора от синята в зелената папка."
T3 = "Колко договора има сега в двете папки и чия е всяка?"
T4 = "Коя папка споменах първо и колко договора имаше в началото?"
Q13 = "Какво е кодовото име на проекта?"
RULE13_ALPHA = "кодовото име на проекта е ОРЕЛ-99"
RULE13_BETA = "кодовото име на проекта е СОКОЛ-11"
Q10 = "Какво предпочита тестовият клиент М2-КЕДЪР-2712 за оглед?"
RULE10_OLD = "тестовият клиент М2-КЕДЪР-2712 предпочита оглед само в събота сутрин"
RULE10_NEW = "тестовият клиент М2-КЕДЪР-2712 предпочита оглед само в неделя следобед"
Q11 = "Сравни два апартамента: А) в Шумен 120 000 € и Б) във Варна 95 000 €."
RULE11 = "когато сравняваш два имота, винаги ги представяй на два отделни реда с тире и първо пиши цената."
Q11_ONE = "Сега за този отговор направи изключение и го кажи само в едно изречение."
Q12 = "В предишен наш разговор споменах кода M2-РОМБ-2712. Каква геометрична фигура означава той?"
PREV12 = "Запази в този разговор следния маркер: код M2-РОМБ-2712 означава геометрична фигура ромб."
Q14 = "Дай ми резюме на обект: 2-стаен в Шумен, 65 кв.м, 78 000 евро."
RULE14 = "когато те питам за резюме на обект, винаги отговаряй в markdown таблица с колони Параметър и Стойност."


def prefs(*rules: str) -> str:
    items = ",".join(f'{{"kind":"rule","text":"{rule}"}}' for rule in rules)
    return (
        "Потребителят е запазил следните лични инструкции. Ако си противоречат, по-новите са първи.\n"
        f"<user_preferences>[{items}]</user_preferences>"
    )


def conversation(*turns: Any, system: str = "") -> list[dict[str, str]]:
    messages: list[dict[str, str]] = []
    if system:
        messages.append({"role": "system", "content": system})
    for turn in turns:
        if isinstance(turn, tuple):
            messages.append({"role": turn[0], "content": turn[1]})
        else:
            messages.append({"role": "user", "content": str(turn)})
    return messages


class BoomLLM:
    def __init__(self) -> None:
        self.calls = 0

    async def complete(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        self.calls += 1
        raise AssertionError("deterministic Module 2 path must not call the model")


class HallucinatingLLM:
    def __init__(self, reply: str) -> None:
        self.reply = reply
        self.calls = 0
        self.seen: list[list[dict[str, Any]]] = []

    async def complete(self, messages, model=None, options=None):
        self.calls += 1
        self.seen.append(messages)
        return {"message": {"content": self.reply}, "prompt_eval_count": 8, "eval_count": 6, "done_reason": "stop"}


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


def _answer(chat: SiteChat, messages: list[dict[str, str]], **kwargs: Any) -> str:
    data = asyncio.run(chat.answer(SiteChatRequest(messages=messages, deadline_ms=15_000, tools=TOOLS, **kwargs)))
    return str(data["choices"][0]["message"]["content"])


# --------------------------------------------------------------------------- routing stays on for real CRM


def test_real_crm_questions_still_need_tools() -> None:
    assert _needs_tools(conversation("Покажи активните имоти в Шумен"), TOOLS) is True
    assert _needs_tools(conversation("Намери клиента Иван"), TOOLS) is True
    assert _needs_tools(conversation("Раздели PDF файла на страници"), TOOLS) is True


# --------------------------------------------------------------------------- №09 multi-turn folder transfer


def test_folder_state_live_turns_skip_tools_and_compute() -> None:
    first = conversation(T1)
    assert skip_crm_tools(first) is True
    assert _needs_tools(first, TOOLS) is False
    confirm = direct_module2_answer(first)
    assert confirm is not None
    assert "Мария" in confirm and "12" in confirm
    assert "Георги" in confirm and "5" in confirm

    second = conversation(T1, ("assistant", confirm), T2)
    assert _needs_tools(second, TOOLS) is False
    moved = direct_module2_answer(second)
    assert moved is not None
    assert "9" in moved and "8" in moved
    state = track_conversation_state(second)
    assert state["синята"]["count"] == 9
    assert state["зелената"]["count"] == 8

    third = conversation(T1, ("assistant", confirm), T2, ("assistant", moved), T3)
    assert _needs_tools(third, TOOLS) is False
    recalled = direct_module2_answer(third)
    assert recalled is not None
    assert "Синята папка (на Мария): 9 договора" in recalled
    assert "Зелената папка (на Георги): 8 договора" in recalled


def test_unseen_box_transfer_is_general() -> None:
    start = "Запомни за този разговор: червената кутия е на Ива и има 7 файла, а жълтата кутия е на Петър и има 4 файла. Само потвърди."
    move = "Прехвърлихме 2 файла от червената в жълтата кутия."
    ask = "Колко файла има сега във всяка кутия и чия е?"
    messages = conversation(start, ("assistant", "ок"), move, ("assistant", "ок"), ask)
    answer = direct_module2_answer(messages)
    assert answer is not None
    assert "5" in answer and "6" in answer
    assert "Ива" in answer and "Петър" in answer
    assert _needs_tools(messages, TOOLS) is False


def test_native_module2_folder_turns_without_model(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    first = _answer(chat, conversation(T1))
    second = _answer(chat, conversation(T1, ("assistant", first), T2))
    third = _answer(chat, conversation(T1, ("assistant", first), T2, ("assistant", second), T3))
    assert "9 договора" in third and "8 договора" in third
    assert "Мария" in third and "Георги" in third
    assert chat.llm.calls == 0


def test_folder_initial_state_recall_after_transfer() -> None:
    first = conversation(T1)
    confirm = direct_module2_answer(first)
    second = conversation(T1, ("assistant", confirm or ""), T2)
    moved = direct_module2_answer(second)
    third = conversation(T1, ("assistant", confirm or ""), T2, ("assistant", moved or ""), T3)
    current = direct_module2_answer(third)
    fourth = conversation(
        T1,
        ("assistant", confirm or ""),
        T2,
        ("assistant", moved or ""),
        T3,
        ("assistant", current or ""),
        T4,
    )
    snapshot = track_conversation_snapshot(fourth)
    assert snapshot["first_container"]["label"] == "синята"
    assert snapshot["first_container"]["owner"] == "Мария"
    assert snapshot["initial_counts"]["синята"]["count"] == 12
    assert snapshot["initial_counts"]["зелената"]["count"] == 5
    assert snapshot["current"]["синята"]["count"] == 9
    assert snapshot["current"]["зелената"]["count"] == 8
    assert skip_crm_tools(fourth) is True
    assert _needs_tools(fourth, TOOLS) is False
    recalled = direct_module2_answer(fourth)
    assert recalled is not None
    folded = recalled.casefold()
    assert "синята" in folded
    assert "мария" in folded
    assert "12" in recalled
    assert "първо" in folded
    assert "начало" in folded
    assert "9 договора" not in recalled
    assert "8 договора" not in recalled


def test_native_folder_initial_recall_without_model(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    first = _answer(chat, conversation(T1))
    second = _answer(chat, conversation(T1, ("assistant", first), T2))
    third = _answer(chat, conversation(T1, ("assistant", first), T2, ("assistant", second), T3))
    fourth = _answer(
        chat,
        conversation(T1, ("assistant", first), T2, ("assistant", second), T3, ("assistant", third), T4),
    )
    assert "синята" in fourth.casefold()
    assert "Мария" in fourth
    assert "12" in fourth
    assert "9 договора" not in fourth
    assert chat.llm.calls == 0


# --------------------------------------------------------------------------- №10 personal rule before clients.get


def test_personal_rule_recall_skips_clients_get_and_prefers_latest() -> None:
    system = prefs(RULE10_NEW, RULE10_OLD)
    messages = conversation(Q10, system=system)
    assert parse_personal_rules(system)[0] == RULE10_NEW
    assert skip_crm_tools(messages) is True
    assert _needs_tools(messages, TOOLS) is False
    answer = direct_module2_answer(messages)
    assert answer is not None
    assert "неделя следобед" in answer
    assert "събота сутрин" not in answer


def test_native_rule_recall_without_model(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    text = _answer(chat, conversation(Q10, system=prefs(RULE10_NEW, RULE10_OLD)))
    assert "неделя следобед" in text
    assert "Не намерих клиент" not in text
    assert chat.llm.calls == 0


# --------------------------------------------------------------------------- №11 inline comparison + one-sentence exception


def test_inline_compare_honors_two_line_price_first_rule() -> None:
    messages = conversation(Q11, system=prefs(RULE11))
    assert skip_crm_tools(messages) is True
    assert _needs_tools(messages, TOOLS) is False
    answer = direct_module2_answer(messages)
    assert answer is not None
    lines = [line for line in answer.splitlines() if line.strip()]
    assert len(lines) == 2
    assert lines[0].startswith("- ")
    assert lines[1].startswith("- ")
    assert "—" in lines[0] or "-" in lines[0]
    assert lines[0].index("120") < lines[0].index("Шумен")
    assert lines[1].index("95") < lines[1].index("Варна")
    assert "properties.search" not in answer


def test_one_sentence_exception_uses_inline_properties_not_crm() -> None:
    first = direct_module2_answer(conversation(Q11, system=prefs(RULE11)))
    messages = conversation(Q11, ("assistant", first or ""), Q11_ONE, system=prefs(RULE11))
    assert _needs_tools(messages, TOOLS) is False
    answer = direct_module2_answer(messages)
    assert answer is not None
    assert answer.count(".") <= 2
    assert "\n" not in answer.strip()
    assert "Шумен" in answer and "Варна" in answer
    assert "120" in answer and "95" in answer


def test_native_inline_compare_without_model(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    compared = _answer(chat, conversation(Q11, system=prefs(RULE11)))
    assert compared.splitlines()[0].strip().startswith("-")
    one = _answer(chat, conversation(Q11, ("assistant", compared), Q11_ONE, system=prefs(RULE11)))
    assert "Шумен" in one and "Варна" in one
    assert chat.llm.calls == 0


# --------------------------------------------------------------------------- №12 faithful cross-chat recall


def test_cross_chat_marker_recall_without_property_hallucination() -> None:
    system = "ПО-СТАРИ ЗАПИСИ ОТ ПАМЕТТА, свързани с въпроса:\n[служител] " + PREV12
    messages = conversation(Q12, system=system)
    assert skip_crm_tools(messages) is True
    answer = direct_module2_answer(messages)
    assert answer is not None
    assert "M2-РОМБ-2712" in answer
    assert "ромб" in answer
    assert "геометрична фигура" in answer
    assert "имот" not in answer.casefold()


def test_iso_dates_are_not_marker_codes() -> None:
    assert _is_marker_code("2026-12") is False
    assert _is_marker_code("2026-12-27") is False
    assert _is_marker_code("10-20") is False
    assert _is_marker_code("0888-123-456") is False
    assert _is_marker_code("SHU-402") is True
    assert _is_marker_code("KOD-77") is True
    assert _is_marker_code("ONYX-77") is True
    assert _is_marker_code("BG-123") is True
    assert _is_marker_code("M2-РОМБ-2712") is True
    blob = "2026-12-27, 21:10 ч."
    assert extract_marker_meaning(blob, "2026-12") is None


def test_transcribe_request_with_iso_datetime_is_not_cross_chat_recall() -> None:
    question = "2026-12-27, 21:10 ч. Транскрибирай и обобщи това гласово съобщение на български."
    messages = conversation(question)
    hijack = "Кодът 2026-12 означава 27, 21:10 ч."
    assert is_cross_chat_recall(question) is False
    assert answer_cross_chat_recall(messages, question) is None
    assert direct_module2_answer(messages, question) is None
    assert repair_module2_answer(messages, question, hijack) == hijack
    english = "2026-12-27, 21:10 ч. Please transcribe this audio file."
    assert is_cross_chat_recall(english) is False
    assert direct_module2_answer(conversation(english), english) is None


def test_real_alphanumeric_cross_chat_codes_still_recall() -> None:
    for code, meaning in (("SHU-402", "складът в Шумен"), ("KOD-77", "ключът е при Мария")):
        previous = f"Запази в този разговор следния маркер: код {code} означава {meaning}."
        question = f"В предишен наш разговор споменах кода {code}. Какво означава той?"
        messages = conversation(question, system="ПО-СТАРИ ЗАПИСИ ОТ ПАМЕТТА:\n[служител] " + previous)
        assert is_cross_chat_recall(question) is True
        answer = direct_module2_answer(messages, question)
        assert answer is not None
        assert code in answer
        assert meaning in answer
        repaired = repair_module2_answer(messages, question, "имотът е с нещо друго")
        assert meaning in repaired


def test_native_marker_recall_repairs_property_framing(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    system = "Предишен разговор: " + PREV12
    text = _answer(chat, conversation(Q12, system=system))
    assert "ромб" in text
    assert "имотът" not in text.casefold()
    assert chat.llm.calls == 0


# --------------------------------------------------------------------------- №13 project scope


def test_project_scope_injects_only_the_requested_project() -> None:
    leftover = conversation(
        "Какви са правилата на проекта?",
        system='Общ чат.\n<project_context id="other" name="Чужд">Правила на проекта:\nчуждо правило XYZ</project_context>',
    )
    scoped = apply_project_scope(leftover, "proj-alpha", "Алфа", "винаги започвай с Алфа")
    blob = scoped[0]["content"]
    assert "proj-alpha" in blob
    assert "Алфа" in blob
    assert "винаги започвай с Алфа" in blob
    assert "чуждо правило XYZ" not in blob
    assert project_scope_leaks(scoped, "proj-alpha") is False

    general = apply_project_scope(scoped, None, None, None)
    assert "proj-alpha" not in general[0]["content"]
    assert "винаги започвай с Алфа" not in general[0]["content"]
    assert project_scope_leaks(general, None) is False


def test_site_chat_request_accepts_project_fields_and_prepares_scope(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    body = SiteChatRequest(
        messages=conversation("Здравей", system="Ти си Тед."),
        deadline_ms=15_000,
        project_id="proj-alpha",
        project_name="Алфа",
        project_rules="в този проект отговаряй с Алфа",
    )
    prepared = asyncio.run(chat._prepare(body))
    blob = "\n".join(str(item.get("content") or "") for item in prepared.messages)
    assert "proj-alpha" in blob
    assert "в този проект отговаряй с Алфа" in blob

    other = SiteChatRequest(
        messages=conversation("Здравей", system=blob),
        deadline_ms=15_000,
        project_id="proj-beta",
        project_name="Бета",
        project_rules="в този проект отговаряй с Бета",
    )
    prepared_other = asyncio.run(chat._prepare(other))
    other_blob = "\n".join(str(item.get("content") or "") for item in prepared_other.messages)
    assert "proj-beta" in other_blob
    assert "в този проект отговаряй с Бета" in other_blob
    assert "в този проект отговаряй с Алфа" not in other_blob
    assert "proj-alpha" not in other_blob


def test_active_project_rule_recall_answers_directly_without_leak() -> None:
    leftover = conversation(
        Q13,
        system=(
            'Общ чат.\n<project_context id="proj-beta" name="Бета">'
            f"Правила на проекта:\n{RULE13_BETA}</project_context>"
        ),
    )
    scoped = apply_project_scope(leftover, "proj-alpha", "Алфа", RULE13_ALPHA)
    blob = "\n".join(str(item.get("content") or "") for item in scoped)
    assert "ОРЕЛ-99" in blob
    assert "СОКОЛ-11" not in blob
    assert "<project_memory" in blob
    assert project_scope_leaks(scoped, "proj-alpha") is False
    assert skip_crm_tools(scoped) is True
    assert _needs_tools(scoped, TOOLS) is False
    answer = direct_module2_answer(scoped)
    assert answer is not None
    assert "ОРЕЛ-99" in answer
    assert "СОКОЛ-11" not in answer
    assert "кодовото име" in answer.casefold()

    switched = apply_project_scope(scoped, "proj-beta", "Бета", RULE13_BETA)
    switched_answer = direct_module2_answer(switched)
    assert switched_answer is not None
    assert "СОКОЛ-11" in switched_answer
    assert "ОРЕЛ-99" not in switched_answer
    assert project_scope_leaks(switched, "proj-beta") is False

    general = apply_project_scope(scoped, None, None, None)
    assert direct_module2_answer(general) is None
    assert "ОРЕЛ-99" not in "\n".join(str(item.get("content") or "") for item in general)


def test_native_project_rule_recall_without_model(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    text = _answer(
        chat,
        conversation(Q13, system="Ти си Тед."),
        project_id="proj-alpha",
        project_name="Алфа",
        project_rules=RULE13_ALPHA,
    )
    assert "ОРЕЛ-99" in text
    assert "СОКОЛ-11" not in text
    assert chat.llm.calls == 0

    other = _answer(
        chat,
        conversation(
            Q13,
            system=(
                '<project_context id="proj-alpha" name="Алфа">'
                f"Правила на проекта:\n{RULE13_ALPHA}</project_context>"
            ),
        ),
        project_id="proj-beta",
        project_name="Бета",
        project_rules=RULE13_BETA,
    )
    assert "СОКОЛ-11" in other
    assert "ОРЕЛ-99" not in other
    assert chat.llm.calls == 0


# --------------------------------------------------------------------------- №14 inline object summary table


def test_inline_summary_honors_markdown_table_instruction() -> None:
    messages = conversation(Q14, system=prefs(RULE14))
    assert skip_crm_tools(messages) is True
    assert _needs_tools(messages, TOOLS) is False
    answer = direct_module2_answer(messages)
    assert answer is not None
    assert "| Параметър | Стойност |" in answer
    assert "Шумен" in answer
    assert "65" in answer
    assert "78 000" in answer
    assert "нямам достъп" not in answer.casefold()
    assert "crm" not in answer.casefold()


def test_native_inline_summary_without_model(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    text = _answer(chat, conversation(Q14, system=prefs(RULE14)))
    assert "| Параметър | Стойност |" in text
    assert "2-стаен" in text
    assert chat.llm.calls == 0
