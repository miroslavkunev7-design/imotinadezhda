"""Logical reasoning: the code reads the conditions and finds what breaks them, the local model only confirms, and silence wins."""

import asyncio
import json
import time
from datetime import date

import pytest

from core.reasoning import (
    ANSWER_CHARS,
    ASKED_CHARS,
    LOGIC_RULES,
    LOGIC_SCHEMA,
    NUM_PREDICT,
    SAID_CHARS,
    Reviewer,
    conditions,
    logic_block,
    logic_messages,
    reflect_material,
    said,
    suspicions,
)
from core.textmatch import evidence_numbers

TODAY = date(2026, 1, 10)
BUDGET = "Търся до 80 000 евро"


def lines(asked: str, answer: str) -> list[str]:
    return [item.line for item in suspicions(asked, answer, TODAY)]


class FakeLLM:
    """The local model: answers every call with the same text and remembers what it was asked."""

    def __init__(self, answer: str | dict | None = None, fail: bool = False, pause: float = 0.0) -> None:
        self.answer = answer if isinstance(answer, str) else json.dumps(answer or {"confirmed": []}, ensure_ascii=False)
        self.fail = fail
        self.pause = pause
        self.calls: list[dict] = []

    async def chat(self, messages, model=None, stream=False, response_format=None, options=None):
        self.calls.append({"messages": messages, "model": model, "format": response_format, "options": options})
        await asyncio.sleep(self.pause)
        if self.fail:
            raise RuntimeError("моделът падна")
        return self.answer


# ----------------------------------------------------------------- the conditions the person states


@pytest.mark.parametrize(
    ("asked", "expected"),
    [
        ("Търся тристаен апартамент в Габрово до 80 000 евро.", {("budget", 80000.0), ("min_rooms", 3.0)}),
        ("поне 3 стаи", {("min_rooms", 3.0)}),
        ("бюджетът ми е около 150 000 лв.", {("budget", 150000.0)}),
        ("Искам апартамент с гараж", {("feature", "гараж")}),
        ("Търся с асансьор", {("feature", "асансьор")}),
        ("80 000 евро максимум", {("budget", 80000.0)}),
        ("до 15 март", {("deadline", date(2026, 3, 15))}),
        ("не повече от 90 кв.м", {("max_area", 90.0)}),
        ("Търся над 70 кв.м, до 80 хил. евро", {("min_area", 70.0), ("budget", 80000.0)}),
        ("Задължително тераса.", {("feature", "тераса")}),
        ("Срок за нанасяне: 1 юни", {("deadline", date(2026, 6, 1))}),
        ("Трябва да се нанеса до края на март.", {("deadline", date(2026, 3, 31))}),
        ("Търся до 80 000, пиши ми цените в евро", {("budget", 80000.0)}),
    ],
)
def test_a_limit_word_next_to_its_value_is_a_condition(asked: str, expected: set) -> None:
    assert {(item.kind, item.value) for item in conditions(asked, TODAY)} == expected


@pytest.mark.parametrize(
    "asked",
    [
        "Здравей!",
        "Какво да гледам при оглед на апартамент?",
        "Дай ми телефона на собственика",
        "Обобщи сроковете.",
        "Търся апартамент",
        "Апартамент или къща?",
        # Само число, само мярка или само глагол е факт, не граница.
        "Струва 85 000 евро.",
        "Апартаментът е 72 кв.м.",
        "Обява 48213.",
        "Видях обява за 85 000 €",
        "Имаше гараж до блока.",
        "Видях го на 15 март.",
        # Без валута никъде в думите на човека числото не е бюджет.
        "Търся до 80 000",
        # Обратното на условие: продавач, отказ, горна граница за стаите, кредит.
        "Искам да продам не под 80 000 евро",
        "Продавам за до 80 000 евро",
        "Не искам с гараж",
        "Не търся тристаен",
        "Търся до 3 стаи",
        "Търся кредит до 100 000 евро",
        # Варианти: кое от двете е условието, не е казано.
        "Искам апартамент с гараж или паркомясто",
        "Искам тристаен или двустаен",
        "Търся тристаен, може и двустаен",
        "Търся с гараж, но може и без гараж",
        "Търся тристаен. А двустаен има ли?",
    ],
)
def test_facts_refusals_and_alternatives_are_no_conditions(asked: str) -> None:
    assert conditions(asked, TODAY) == []


def test_the_limit_stated_last_counts_and_a_lifted_budget_is_gone() -> None:
    assert [item.value for item in conditions("Търся до 80 000 евро.\nА може до 90 000 евро.", TODAY)] == [90000.0]
    assert lines("Търся до 80 000 евро.\nДобре, до 90 000 евро.", "Тристаен за 85 000 €.") == []
    assert lines("Търся до 80 000 евро.\nПокажи ми и по-скъпи варианти.", "Тристаен за 120 000 €.") == []
    assert lines("Търся до 80 000 евро.\nМоже и малко над бюджета.", "Тристаен за 85 000 €.") == []


# ----------------------------------------------------------------- what breaks them


@pytest.mark.parametrize(
    ("asked", "answer", "line"),
    [
        (BUDGET, "Намерих хубав двустаен за 85 000 €, построен 2010 г., тел. 0888 123 456.", "85 000 € е над посочения бюджет (до 80 000 евро)"),
        (BUDGET, "Двустаен за 170 000 лв. в центъра.", "170 000 лв. е над посочения бюджет (до 80 000 евро)"),
        ("Търся до 150 000 лв.", "Тристаен за 95 000 €.", "95 000 € е над посочения бюджет (до 150 000 лв.)"),
        ("Търся къща до 1,250,000 €.", "Къща за 1 300 000 €.", "1 300 000 € е над посочения бюджет (до 1,250,000 €)"),
        ("Търся до 1 500 евро на кв.м", "Цената е 1 600 €/кв.м.", "1 600 €/кв.м е над посочения бюджет (до 1 500 евро на кв.м)"),
        ("Търся наем до 500 евро", "Наемът е 520 €.", "520 € на месец е над посочения бюджет (до 500 евро)"),
        ("Търся тристаен", "Имам двустаен в Люлин за 70 000 €.", "посочен е имот с 2 стаи (двустаен), а условието е тристаен"),
        ("не повече от 90 кв.м", "Апартаментът е 120 кв.м.", "посочени са 120 кв.м, а условието е не повече от 90 кв.м"),
        ("Търся над 60 кв.м", "Имотът е 45 кв.м, за 50 000 €.", "посочени са 45 кв.м, а условието е над 60 кв.м"),
        ("Трябва да се нанеса до края на юни.", "Ще е готов на 15 юли.", "15 юли е след срока (до края на юни)"),
        ("Търся с гараж", "Двустаен за 75 000 €, няма гараж.", "имотът няма гараж, а условието е с гараж"),
        ("Търся обзаведен апартамент", "Апартаментът не е обзаведен.", "имотът няма обзавеждане, а условието е обзаведен"),
        ("Опиши обявата.", "Цената е 85 000 €. Цената е 95 000 €.", "цената се среща два пъти с различни стойности: 85 000 € и 95 000 €"),
        ("Опиши.", "Общата площ е 92 кв.м, общата площ е 95 кв.м.", "общата площ се среща два пъти с различни стойности: 92 кв.м и 95 кв.м"),
        ("Обобщи.", "Срокът за нанасяне е 15 март, срокът за нанасяне е 1 април.", "срокът за нанасяне се среща два пъти с различни стойности: 15 март и 1 април"),
    ],
)
def test_a_broken_condition_or_a_second_value_is_found(asked: str, answer: str, line: str) -> None:
    assert lines(asked, answer) == [line]


@pytest.mark.parametrize(
    ("asked", "answer"),
    [
        # Отговорът сам казва, че е над бюджета или че нещо липсва.
        (BUDGET, "Двустайният за 85 000 € е над бюджета Ви, затова предлагам друг за 78 000 €."),
        ("Търся до 70 000 евро", "Първият е 65 000 €, вторият е 74 000 € и е малко над бюджета Ви."),
        (BUDGET, "Има и тристаен за 95 000 €, ако сте склонни да надвишите бюджета."),
        (BUDGET, "Двустаен за 85 000 €. Това е над бюджета Ви."),
        ("Търся с гараж", "Двустаен за 75 000 €, за съжаление няма гараж."),
        ("Търся с гараж", "Няма гараж, но съседният паркинг дава места под наем."),
        ("Търся тристаен", "За съжаление имам само двустаен за 60 000 €."),
        ("Търся тристаен до 80 000 евро", "Вместо двустаен Ви предлагам тристаен за 79 000 €."),
        ("Търся тристаен", "Имам двустаен за 60 000 € и тристаен за 79 000 €."),
        # Суми, които не са оферта.
        (BUDGET, "Предлагам имот за 78 000 €. Банката отпуска кредит до 85 000 €."),
        (BUDGET, "Собственикът свали цената от 85 000 € на 79 000 €."),
        (BUDGET, "Старата цена е 95 000 €."),
        (BUDGET, "Данъчната оценка е 95 000 €."),
        (BUDGET, "95 000 € е данъчната оценка."),
        (BUDGET, "Застрахователната стойност е 95 000 €."),
        (BUDGET, "Продадохме го за 95 000 €."),
        ("Търся до 70 000 евро", "Първоначално искаха 75 000 €."),
        (BUDGET, "Общо с лихвите ще върнете 98 000 €."),
        ("Търся до 70 000 евро", "Подобните са между 75 000 € и 95 000 €."),
        ("Търся до 70 000 евро", "Да вдигнем ли бюджета до 80 000 €?"),
        (BUDGET, "Депозитът е 85 000 €."),
        (BUDGET, "Миналата година беше 95 000 €."),
        (BUDGET, "Средната цена е 90 000 €."),
        # Сума, която човекът сам е назовал, не е наша оферта.
        (BUDGET + ". Виж тази за 85 000 €, става ли?", "85 000 € е нормална цена за района."),
        # Други единици и периоди.
        ("Търся наем до 500 евро", "Наемът е 480 €, а подобен се продава за 85 000 €."),
        (BUDGET, "Цената е 1 200 € на кв.м, или общо 78 000 €."),
        ("Бюджетът ми е около 80 000 евро.", "Тристаен за 83 000 €."),
        # Условия с вариант или отказ.
        ("Искам апартамент с гараж или паркомясто", "Няма гараж, но има паркомясто."),
        ("Искам тристаен или двустаен до 80 000 евро", "Имам двустаен за 60 000 €."),
        ("Търся тристаен, може и двустаен", "Имам двустаен за 60 000 €."),
        ("Искам да продам не под 80 000 евро", "Можем да пуснем обявата на 86 000 €."),
        ("Не искам с гараж", "Няма гараж, точно както искате."),
        # Дата, която не е за нанасяне.
        ("до 15 март", "Огледът е на 20 март. Данъкът се плаща до 30 април, а имотът е готов."),
        # Две обяснени стойности, два имота, капаро до цената.
        ("Кажи цената", "Без ДДС цената е 100 000 €. С ДДС цената е 120 000 €."),
        ("Кажи цената", "Цената е 78 000 €. С гараж цената е 85 000 €."),
        ("Кажи цената", "Цената е 78 000 €, капарото е 7 800 €."),
        ("Опиши", "Площта е 72 кв.м по документи, а реално площта е 70 кв.м."),
        ("Опиши", "Първият е в Люлин. Цената е 85 000 €. Вторият е в Младост. Цената е 95 000 €."),
        ("Опиши", "1. Имот в Люлин. Цената е 85 000 €.\n2. Имот в Младост. Цената е 95 000 €."),
        ("Опиши", "Цената на наема е 400 €. Цената на имота е 80 000 €."),
        ("Опиши", "Срокът за нанасяне е 15 март, а срокът за плащане е 30 април."),
        # Отделни помещения не са площта на имота.
        ("Търся над 70 кв.м с тераса", "Тристаен 72 кв.м с тераса 12 кв.м и мазе 4 кв.м."),
    ],
)
def test_an_honest_or_explained_answer_raises_no_suspicion(asked: str, answer: str) -> None:
    assert lines(asked, answer) == []


def test_at_most_three_lines_and_they_read_like_the_arithmetic_check() -> None:
    asked = "Търся тристаен до 80 000 евро, над 70 кв.м, с гараж, до 15 март"
    answer = "Двустаен от 45 кв.м за 85 000 €, няма гараж, готов на 1 юни."
    found = lines(asked, answer)
    assert len(found) == 3 and found[0].startswith("85 000 €")
    assert logic_block(found).startswith("\n\n**Проверка на логиката:**\n- 85 000 €") and logic_block([]) == ""
    assert reflect_material(found).startswith("Проверка на логиката на черновата") and "- 85 000 €" in reflect_material(found)


def test_a_50_kb_message_and_answer_are_checked_fast() -> None:
    text = "Търся апартамент 85 кв.м до 80 000 евро с гараж, до 15 март; видях за 120 000 евро. " * 700
    assert len(text) > 50_000
    started = time.perf_counter()
    suspicions(said([text]), text, TODAY)
    assert time.perf_counter() - started < 0.5


def test_the_material_is_the_persons_own_words_trimmed() -> None:
    history = [{"role": "user", "content": "Търся до 80 000 евро."}, {"role": "assistant", "content": "До 90 000 евро?"}, {"role": "user", "content": "Покажи."}]
    assert said(history) == "Търся до 80 000 евро.\nПокажи."
    long = said([{"role": "user", "content": "а" * 5000 + " до 80 000 евро"}])
    assert len(long) <= SAID_CHARS + 5 and long.endswith("до 80 000 евро")


# ----------------------------------------------------------------- the one short call


def test_no_suspicion_means_no_model_call() -> None:
    llm = FakeLLM({"confirmed": [1]})
    checker = Reviewer(llm, "onyx:core", [BUDGET], today=TODAY)
    for answer in ("Моля, винаги насреща!", "Тристаен за 78 000 €.", "Банката дава кредит до 90 000 €.", "  ", ""):
        assert asyncio.run(checker(answer)) == [], answer
    assert llm.calls == [] and checker.calls == 0


def test_a_suspicion_makes_one_short_call_and_only_a_confirmed_one_is_shown() -> None:
    answer = "Здравейте! " * 60 + "Двустаен за 85 000 €, няма гараж. " + "Районът е тих. " * 60
    asked = "Имам куче. " * 40 + "Търся до 80 000 евро с гараж."
    llm = FakeLLM({"confirmed": [1]})
    checker = Reviewer(llm, "onyx:core", [asked], today=TODAY)
    assert asyncio.run(checker(answer)) == ["85 000 € е над посочения бюджет (до 80 000 евро)"]
    [call] = llm.calls
    assert checker.calls == 1 and call["model"] == "onyx:core" and call["format"] == LOGIC_SCHEMA and call["options"]["num_predict"] == NUM_PREDICT <= 60
    system, user = (item["content"] for item in call["messages"])
    assert system == LOGIC_RULES and len(LOGIC_RULES) < 600
    # Само изречения около съмнението, не целият чат: на процесор всяка дума в повече е чакане.
    assert len(user) < ASKED_CHARS + ANSWER_CHARS + 250 and "Двустаен за 85 000 €" in user and "Търся до 80 000 евро" in user
    assert "1. 85 000 € е над посочения бюджет" in user and "2. имотът няма гараж" in user


@pytest.mark.parametrize(
    "answer",
    ["", "не знам", "{", "[]", "[1]", '{"confirmed": null}', '{"confirmed": "1"}', '{"confirmed": [0, 2, 99, -1]}', '{"confirmed": [true, 1.5, "1", null, [1]]}', '{"violations": [1]}', '{"confirmed": []}'],
)
def test_a_bad_or_doubtful_answer_from_the_model_is_silence(answer: str) -> None:
    checker = Reviewer(FakeLLM(answer), None, [BUDGET], today=TODAY)
    assert asyncio.run(checker("Двустаен за 85 000 €.")) == [] and checker.confirmed == []


def test_a_failing_or_hanging_model_is_silence_and_never_holds_the_answer(monkeypatch) -> None:
    checker = Reviewer(FakeLLM(fail=True), None, [BUDGET], today=TODAY)
    assert asyncio.run(checker("Двустаен за 85 000 €.")) == [] and checker.calls == 1
    monkeypatch.setattr("core.reasoning.LOGIC_SECONDS", 0.05)
    started = time.perf_counter()
    slow = Reviewer(FakeLLM({"confirmed": [1]}, pause=5), None, [BUDGET], today=TODAY)
    assert asyncio.run(slow("Двустаен за 85 000 €.")) == [] and time.perf_counter() - started < 2


def test_a_later_text_is_judged_again_in_its_own_context_without_the_model() -> None:
    llm = FakeLLM({"confirmed": [1, 2]})
    checker = Reviewer(llm, None, ["Търся до 80 000 евро с гараж."], today=TODAY)
    found = asyncio.run(checker("Чернова: двустаен за 85 000 €, няма гараж."))
    assert found == ["85 000 € е над посочения бюджет (до 80 000 евро)", "имотът няма гараж, а условието е с гараж"]
    # Финалът поправи всичко или го каза честно: нищо не остава, макар че числото още стои в текста.
    for final in (
        "Тристаен за 78 000 € с гараж.",
        "Двустайният за 85 000 € е над бюджета Ви, затова предлагам друг за 78 000 €.",
        "Предлагам имот за 78 000 € с гараж. Банката отпуска кредит до 85 000 €.",
        "Предлагам имот за 185 000 лв. с гараж, тоест под 95 000 €, но над бюджета.",
    ):
        assert checker.recheck(final) == [], final
    # Финалът пренебрегна проверката: същите редове, без ново извикване.
    assert checker.recheck("Двустаен за 85 000 €, няма гараж.") == found
    assert checker.recheck("Двустаен за 85 000 € с гараж.") == found[:1]
    # Ново съмнение, което моделът не е виждал, не се показва.
    assert checker.recheck("Двустаен за 95 000 € с гараж.") == []
    assert len(llm.calls) == 1 and checker.calls == 1


def test_logic_messages_keep_a_short_text_whole() -> None:
    found = suspicions(BUDGET, "Двустаен за 85 000 €.", TODAY)
    [system, user] = logic_messages(BUDGET, "Двустаен за 85 000 €.", found)
    assert system["role"] == "system" and user["content"] == (
        "Клиентът каза:\nТърся до 80 000 евро\n\nОтговорът:\nДвустаен за 85 000 €.\n\nСъмнения:\n1. 85 000 € е над посочения бюджет (до 80 000 евро)"
    )


def test_comma_thousands_still_read_as_before_and_a_list_of_digits_does_not_glue() -> None:
    assert evidence_numbers("Цената е 1,250,000 €") == {"1250000"}
    assert evidence_numbers("1.250.000 лв. и 80.000 €") == {"1250000", "80000"}
    assert evidence_numbers("12 500,00 лв. и 12.500 и 12500") == {"12500"}
    assert evidence_numbers("$5,900.00 USD и 41,250 mi") == {"5900", "41250"}
    assert evidence_numbers("тел. 0888 123 456") == {"888123456"}
    assert "123" not in evidence_numbers("1,2,3,4") and "1234" not in evidence_numbers("1,2,3,4")
    assert evidence_numbers("12,5 и 3.5 и 2010 г.") == {"12.5", "3.5", "2010"}


def test_what_remains_to_be_paid_and_a_dearer_price_break_no_old_budget() -> None:
    asked = "Търся тристаен до 80 000 евро в Габрово"
    assert not suspicions(asked, "Капарото е 10 000 €, остават 90 000 €.")
    assert not suspicions(f"{asked}\nЦената е 100 000 евро, колко излиза с таксите?", "Общо 103 000 € с таксите.")
    assert suspicions(f"{asked}\nВидях един за 95 000 евро, скъп е. Покажи други.", "Има тристаен за 99 000 €."), "бюджетът още важи"


def test_a_smaller_flat_is_seen_next_to_its_commission_too() -> None:
    asked = "Търся тристаен до 80 000 евро в Габрово"
    assert [hit.quote for hit in suspicions(asked, "Предлагам двустаен за 75 000 € с 3% комисиона.")] == ["двустаен"]
    assert not suspicions(asked, "Двустайният в центъра беше продаден за 75 000 €.") and not suspicions(asked, "Депозитът за двустаен е 500 €.")
