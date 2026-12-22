"""Logical reasoning: a regex gate decides whether the local model reads, the model returns JSON, the code validates and recomputes."""

import asyncio
import json
import time
from datetime import date

import pytest

from core.reasoning import (
    ANSWER_CHARS,
    CONDITION_CHARS,
    LOGIC_RULES,
    LOGIC_SCHEMA,
    NUM_PREDICT,
    SAID_CHARS,
    VALUE_CHARS,
    Reviewer,
    decide,
    gate,
    logic_block,
    logic_messages,
    reflect_material,
    said,
)
from core.textmatch import evidence_numbers

TODAY = date(2026, 1, 10)
BUDGET = {"kind": "budget", "value": 80000, "unit": "EUR", "per": "total", "text": "до 80 000 евро", "relaxed": False}
NOTHING = {"conditions": [], "violations": [], "contradictions": []}


def found(*conditions: dict, violations: list[dict] | None = None, contradictions: list[dict] | None = None) -> dict:
    return {"conditions": list(conditions), "violations": violations or [], "contradictions": contradictions or []}


def over(condition: str, answer_text: str, value: object = None) -> dict:
    return {"condition": condition, "answer_text": answer_text, "value": value}


class FakeLLM:
    """The local model: answers every call with the same text and remembers what it was asked."""

    def __init__(self, answer: str | dict = NOTHING, fail: bool = False) -> None:
        self.answer = answer if isinstance(answer, str) else json.dumps(answer, ensure_ascii=False)
        self.fail = fail
        self.calls: list[dict] = []

    async def chat(self, messages, model=None, stream=False, response_format=None, options=None):
        self.calls.append({"messages": messages, "model": model, "format": response_format, "options": options})
        if self.fail:
            raise RuntimeError("моделът падна")
        return self.answer


# ----------------------------------------------------------------- the gate


@pytest.mark.parametrize(
    "asked",
    [
        "Търся тристаен апартамент в Габрово до 80 000 евро.",
        "поне 3 стаи",
        "бюджетът ми е около 150 000 лв.",
        "Искам апартамент с гараж",
        "Търся с асансьор",
        "80 000 евро максимум",
        "до 15 март",
        "не повече от 90 кв.м",
        "Задължително тераса.",
        "Срок за нанасяне: 1 юни",
        "до края на юни",
        "Срок: края на юни.",
        "Трябва да се нанеса до края на март.",
        "до септември",
    ],
)
def test_a_limit_word_near_a_number_or_a_feature_opens_the_gate(asked: str) -> None:
    assert gate(asked, "Добре.")


@pytest.mark.parametrize(
    "asked",
    [
        "Здравей!",
        "Добро утро, как си?",
        "Какво да гледам при оглед на апартамент?",
        "Дай ми телефона на собственика",
        "Какво стана с ремонта?",
        "Обобщи сроковете.",
        "Кога е огледът?",
        "Търся апартамент",
        "Апартамент или къща?",
        # Само число, само мярка или само глагол не отварят портата: трябва и дума за граница.
        "Струва 85 000 евро.",
        "Апартаментът е 72 кв.м.",
        "Обява 48213.",
        "Цената е 85 000 €.",
        "Видях обява за 85 000 €",
    ],
)
def test_ordinary_talk_leaves_the_gate_shut(asked: str) -> None:
    assert not gate(asked, "Добре.")


@pytest.mark.parametrize(
    "answer",
    [
        "Цената е 85 000 €. Цената е 95 000 €.",
        "Срокът за нанасяне е 15 март, срокът за нанасяне е 1 април.",
        "Площта е 72 кв.м по документи, а реално площта е 70 кв.м.",
        "Общата площ е 92 кв.м, общата площ е 95 кв.м.",
    ],
)
def test_the_same_labelled_quantity_twice_opens_the_gate(answer: str) -> None:
    assert gate("Опиши обявата.", answer)


@pytest.mark.parametrize(
    "answer",
    [
        "Срокът за нанасяне е 15 март, а срокът за плащане е 30 април.",
        "Срокът е 15 март. Срокът за плащане е 30 април.",
        "Срокът за оглед е 10 януари, срокът за сделка е 20 февруари.",
        "Цената на наема е 400 €. Цената на имота е 80 000 €.",
        "Жилищната площ е 85 кв.м, а застроената площ е 92 кв.м.",
        "Телефонът е 0888 123 456, цена 78 000 €, обява № 48213.",
        "BMW 320d от 2015 г., Euro 5, 180 000 км, цена 12 500 €.",
    ],
)
def test_two_different_labels_leave_the_gate_shut(answer: str) -> None:
    assert not gate("Опиши обявата.", answer)


def test_the_material_is_the_persons_own_words_trimmed() -> None:
    history = [
        {"role": "user", "content": "Търся до 80 000 евро."},
        {"role": "assistant", "content": "Добре, до 1 000 000 евро."},
        {"role": "user", "content": "Покажи ми и по-скъпи варианти."},
    ]
    assert said(history) == "Търся до 80 000 евро.\nПокажи ми и по-скъпи варианти."
    assert said(["първо", "", "второ"]) == "първо\nвторо"
    long = "А" * 3000
    assert len(said([long])) <= SAID_CHARS + 3 and said([long]).startswith("АААА") and said([long]).endswith("АААА")
    # Най-новото съобщение винаги е вътре; по-старите влизат, докато има място.
    assert said(["старо " * 300, "ново"]).endswith("\nново") or said(["старо " * 300, "ново"]) == "ново"


def test_a_50_kb_pasted_message_passes_the_gate_code_fast() -> None:
    pasted = ("Описание на обявата: тристаен, 85 кв.м, цена 78 000 €, тел. 0888 123 456. " * 700)[:50_000]
    started = time.perf_counter()
    material = said([pasted])
    opened = gate(material, "Добре, прочетох обявата.")
    assert time.perf_counter() - started < 0.2
    assert len(material) <= SAID_CHARS + 3 and isinstance(opened, bool)


# ----------------------------------------------------------------- the model call


def test_a_shut_gate_means_no_model_call() -> None:
    llm = FakeLLM(found(BUDGET, violations=[over("до 80 000 евро", "85 000 €", 85000)]))
    checker = Reviewer(llm, "onyx:core", ["Здравей, как си?"])
    assert asyncio.run(checker("Двустаен за 85 000 €.")) == []
    assert llm.calls == [] and checker.calls == 0


def test_an_open_gate_makes_one_short_call_with_the_material_only() -> None:
    llm = FakeLLM(found(BUDGET, violations=[over("до 80 000 евро", "85 000 €", 85000)]))
    checker = Reviewer(llm, "onyx:core", ["Търся до 80 000 евро."], today=TODAY)
    lines = asyncio.run(checker("Двустаен за 85 000 €."))
    assert lines == ["85 000 € е над посочения бюджет (до 80 000 евро)"]
    [call] = llm.calls
    assert checker.calls == 1 and call["model"] == "onyx:core" and call["format"] == LOGIC_SCHEMA
    assert call["options"] == {"temperature": 0, "num_predict": NUM_PREDICT} and 200 <= NUM_PREDICT <= 300
    assert call["messages"] == logic_messages("Търся до 80 000 евро.", "Двустаен за 85 000 €.")
    assert call["messages"][0]["content"] == LOGIC_RULES and LOGIC_RULES.startswith("Ти проверяваш логиката на отговор")
    assert "null" in LOGIC_RULES and "Не предполагай" in LOGIC_RULES and len(LOGIC_RULES) < 1000
    # Целият материал е до около 1500 знака (~500 токена на кирилица), указанието е под 1000.
    assert SAID_CHARS + ANSWER_CHARS <= 1500


def test_the_answer_sent_to_the_model_is_trimmed_too() -> None:
    llm = FakeLLM()
    long = "Двустаен за 85 000 €. " * 200
    asyncio.run(Reviewer(llm, None, ["Търся до 80 000 евро."])("Двустаен за 85 000 €. " * 200))
    sent = llm.calls[0]["messages"][1]["content"]
    assert len(sent) < len(long) and len(sent) <= ANSWER_CHARS + len("Клиентът каза:\nТърся до 80 000 евро.\n\nОтговорът:\n") + 3


@pytest.mark.parametrize("answer", ["това не е JSON {", "", "[]", "null", '{"conditions": 1}'])
def test_a_bad_answer_from_the_model_is_silence(answer: str) -> None:
    assert asyncio.run(Reviewer(FakeLLM(answer), None, ["Търся до 80 000 евро."])("Двустаен за 85 000 €.")) == []


def test_a_failing_model_call_is_silence_not_an_exception() -> None:
    checker = Reviewer(FakeLLM(fail=True), None, ["Търся до 80 000 евро."])
    assert asyncio.run(checker("Двустаен за 85 000 €.")) == [] and checker.calls == 1


def test_an_empty_answer_is_not_checked() -> None:
    llm = FakeLLM()
    assert asyncio.run(Reviewer(llm, None, ["Търся до 80 000 евро."])("  ")) == [] and llm.calls == []


# ----------------------------------------------------------------- the code: violations


def test_a_budget_violation_is_recomputed_also_in_another_currency() -> None:
    asked = "Търся до 80 000 евро."
    assert decide(asked, "Двустаен за 85 000 €.", found(BUDGET, violations=[over("до 80 000 евро", "85 000 €", 85000)])) == [
        "85 000 € е над посочения бюджет (до 80 000 евро)"
    ]
    assert decide(asked, "Струва 170 000 лв.", found(BUDGET, violations=[over("до 80 000 евро", "170 000 лв.", 170000)])) == [
        "170 000 лв. е над посочения бюджет (до 80 000 евро)"
    ]
    # Моделът каза „нарушение“, но сметката на програмата казва друго: 156 466 лв. са точно 80 000 €.
    assert decide(asked, "Струва 156 466 лв.", found(BUDGET, violations=[over("до 80 000 евро", "156 466 лв.", 156466)])) == []
    assert decide(asked, "Струва 78 000 €.", found(BUDGET, violations=[over("до 80 000 евро", "78 000 €", 78000)])) == []


@pytest.mark.parametrize(
    "data",
    [
        found(BUDGET, violations=[over("до 80 000 евро", "95 000 €", 95000)]),  # цитат, който не е в отговора
        found(BUDGET, violations=[over("до 80 000 евро", "85 000 €", 95000)]),  # число, което не е в цитата
        found(BUDGET, violations=[over("до 80 000 евро", "85 000 €", "85000")]),  # число като текст
        found(BUDGET, violations=[over("до 80 000 евро", 85000, 85000)]),  # цитат, който не е текст
        found(BUDGET, violations=[over("до 90 000 евро", "85 000 €", 85000)]),  # условие, което не е извлечено
        found({**BUDGET, "value": "осемдесет хиляди"}, violations=[over("до 80 000 евро", "85 000 €", 85000)]),
        found({**BUDGET, "value": 70000}, violations=[over("до 80 000 евро", "85 000 €", 85000)]),  # число, различно от думите
        found({**BUDGET, "text": "до 70 000 евро", "value": 70000}, violations=[over("до 70 000 евро", "85 000 €", 85000)]),
        found({**BUDGET, "kind": "price"}, violations=[over("до 80 000 евро", "85 000 €", 85000)]),
        found({**BUDGET, "relaxed": True}, violations=[over("до 80 000 евро", "85 000 €", 85000)]),
        found(BUDGET, violations=[over("до 80 000 евро", "построен 2010 г.", 2010)]),  # без сума
        found(BUDGET, violations=[{"condition": "до 80 000 евро"}]),
        found(BUDGET, violations=[None, 5, "85 000 €"]),
        {"conditions": "до 80 000 евро", "violations": 5, "contradictions": None},
        {},
        None,
        [],
        "{}",
    ],
)
def test_anything_ungrounded_mistyped_or_relaxed_is_dropped(data: object) -> None:
    assert decide("Търся до 80 000 евро.", "Двустаен за 85 000 €, построен 2010 г.", data) == []


@pytest.mark.parametrize(
    ("asked", "text", "value", "unit"),
    [
        ("до 80 хил. евро", "до 80 хил. евро", 80000, "EUR"),
        ("до 80.000 €", "до 80.000 €", 80000, None),
        ("до 80000 евро", "до 80000 евро", 80000, None),
        ("максимум 80k €", "максимум 80k €", 80000, None),
        ("Имам бюджет 80 000. Плащам в евро.", "бюджет 80 000", 80000, "BGN"),  # валутата е от думите на човека, не от модела
    ],
)
def test_every_written_form_of_the_same_number_is_grounded(asked: str, text: str, value: int, unit: str | None) -> None:
    condition = {"kind": "budget", "value": value, "unit": unit, "per": "total", "text": text, "relaxed": False}
    assert decide(asked, "Двустаен за 85 000 €.", found(condition, violations=[over(text, "85 000 €", 85000)])) == [
        f"85 000 € е над посочения бюджет ({text})"
    ]


def test_a_budget_without_a_currency_anywhere_is_no_budget() -> None:
    for unit in [None, "EUR"]:  # и думата на модела за валута не стига: тя не е от думите на човека
        condition = {"kind": "budget", "value": 80000, "unit": unit, "per": "total", "text": "бюджет 80 000", "relaxed": False}
        assert decide("бюджет 80 000", "Двустаен за 85 000 €.", found(condition, violations=[over("бюджет 80 000", "85 000 €", 85000)])) == []


def test_the_currency_of_a_bare_budget_is_the_one_the_person_names() -> None:
    # 160 000 лева са 81 800 €: с валутата на човека офертата е над бюджета, с грешното EUR на модела не би била.
    condition = {"kind": "budget", "value": 160000, "unit": "EUR", "per": "total", "text": "бюджет 160 000", "relaxed": False}
    data = found(condition, violations=[over("бюджет 160 000", "85 000 €", 85000)])
    assert decide("Имам бюджет 160 000, в лева.", "Двустаен за 85 000 €.", data) == ["85 000 € е над посочения бюджет (бюджет 160 000)"]
    # Обратното: човекът плаща в евро, моделът казва BGN; 45 000 € не са над 80 000 €, фалшива тревога няма.
    condition = {"kind": "budget", "value": 80000, "unit": "BGN", "per": "total", "text": "бюджет 80 000", "relaxed": False}
    data = found(condition, violations=[over("бюджет 80 000", "45 000 €", 45000)])
    assert decide("Имам бюджет 80 000. Плащам в евро.", "Двустаен за 45 000 €.", data) == []
    # Две валути в думите на човека: никоя не е сигурна.
    assert decide("Имам бюджет 80 000, евро или лева.", "Двустаен за 85 000 €.", found(condition, violations=[over("бюджет 80 000", "85 000 €", 85000)])) == []


def test_the_budget_stated_last_is_the_one_that_counts() -> None:
    asked = "Търся до 80 000 евро.\nВдигам бюджета на 100 000 евро."
    later = {"kind": "budget", "value": 100000, "unit": "EUR", "per": "total", "text": "на 100 000 евро", "relaxed": False}
    data = found(BUDGET, later, violations=[over("до 80 000 евро", "98 000 €", 98000)])
    assert decide(asked, "Тристаен за 98 000 €.", data) == []
    data = found(BUDGET, later, violations=[over("на 100 000 евро", "120 000 €", 120000)])
    assert decide(asked, "Тристаен за 120 000 €.", data) == ["120 000 € е над посочения бюджет (на 100 000 евро)"]


def test_an_approximate_budget_has_ten_percent_of_slack() -> None:
    soft = {"kind": "budget", "value": 80000, "unit": "EUR", "per": "total", "text": "около 80 000 евро", "relaxed": False}
    assert decide("Бюджетът ми е около 80 000 евро.", "Тристаен за 83 000 €.", found(soft, violations=[over("около 80 000 евро", "83 000 €", 83000)])) == []
    assert decide("Бюджетът ми е около 80 000 евро.", "Тристаен за 95 000 €.", found(soft, violations=[over("около 80 000 евро", "95 000 €", 95000)])) == [
        "95 000 € е над посочения бюджет (около 80 000 евро)"
    ]


def test_a_monthly_budget_judges_only_monthly_amounts_and_shows_the_unit() -> None:
    rent = {"kind": "budget", "value": 500, "unit": "EUR", "per": "total", "text": "наем до 500 евро", "relaxed": False}
    answer = "Наемът е 480 €, а подобен се продава за 85 000 €."
    assert decide("Търся наем до 500 евро", answer, found(rent, violations=[over("наем до 500 евро", "85 000 €", 85000)])) == []
    assert decide("Търся наем до 500 евро", "Наемът е 520 €, депозит 1 040 €.", found(rent, violations=[over("наем до 500 евро", "Наемът е 520 €", 520)])) == [
        "520 € на месец е над посочения бюджет (наем до 500 евро)"
    ]
    monthly = {**rent, "per": "month", "text": "наем до 500 евро на месец"}
    answer = "Наемът е 600 € на месец, депозит 1 200 €. Продажната цена е 90 000 €."
    data = found(monthly, violations=[over("наем до 500 евро на месец", "600 € на месец", 600), over("наем до 500 евро на месец", "90 000 €", 90000)])
    assert decide("наем до 500 евро на месец", answer, data) == ["600 € на месец е над посочения бюджет (наем до 500 евро на месец)"]


def test_a_budget_per_square_metre_judges_only_prices_per_square_metre_and_shows_the_unit() -> None:
    sqm = {"kind": "budget", "value": 1500, "unit": "EUR", "per": "sqm", "text": "до 1 500 евро на кв.м", "relaxed": False}
    asked = "Търся до 1 500 евро на кв.м"
    assert decide(asked, "Цената е 1 600 €/кв.м.", found(sqm, violations=[over("до 1 500 евро на кв.м", "1 600 €/кв.м", 1600)])) == [
        "1 600 €/кв.м е над посочения бюджет (до 1 500 евро на кв.м)"
    ]
    assert decide(asked, "Цената е 1 200 €/кв.м, общо 96 000 €.", found(sqm, violations=[over("до 1 500 евро на кв.м", "96 000 €", 96000)])) == []
    whole = {**sqm, "per": "total", "text": "до 80 000 евро", "value": 80000}
    assert decide("до 80 000 евро", "Цената е 1 600 €/кв.м.", found(whole, violations=[over("до 80 000 евро", "1 600 €/кв.м", 1600)])) == []


def test_rooms_area_deadline_and_feature_are_recomputed() -> None:
    asked = "Търся поне 3 стаи, над 70 кв.м, до 90 кв.м, с гараж, до 15 март."
    conditions = [
        {"kind": "min_rooms", "value": 3, "unit": None, "per": None, "text": "поне 3 стаи", "relaxed": False},
        {"kind": "min_area", "value": 70, "unit": None, "per": None, "text": "над 70 кв.м", "relaxed": False},
        {"kind": "max_area", "value": 90, "unit": None, "per": None, "text": "до 90 кв.м", "relaxed": False},
        {"kind": "feature", "value": "гараж", "unit": None, "per": None, "text": "с гараж", "relaxed": False},
        {"kind": "deadline", "value": None, "unit": None, "per": None, "text": "до 15 март", "relaxed": False},
    ]
    answer = "Предлагам двустаен от 55 кв.м с тераса 12 кв.м. Готов на 20 април. Имотът няма гараж."
    violations = [
        over("поне 3 стаи", "двустаен", 2),
        over("над 70 кв.м", "55 кв.м", 55),
        over("до 90 кв.м", "55 кв.м", 55),
        over("с гараж", "Имотът няма гараж"),
        over("до 15 март", "Готов на 20 април"),
    ]
    assert decide(asked, answer, found(*conditions, violations=violations), today=TODAY, limit=10) == [
        "посочен е имот с 2 стаи (двустаен), а условието е поне 3 стаи",
        "посочени са 55 кв.м, а условието е над 70 кв.м",
        "в отговора няма гараж, а това е задължително условие (с гараж)",
        "20 април е след срока (до 15 март)",
    ]
    fine = "Тристаен от 72 кв.м с гараж, готов на 1 март."
    violations = [over("поне 3 стаи", "Тристаен", 3), over("над 70 кв.м", "72 кв.м", 72), over("с гараж", "с гараж"), over("до 15 март", "готов на 1 март")]
    assert decide(asked, fine, found(*conditions, violations=violations), today=TODAY) == []


def test_a_room_count_or_an_area_the_model_misread_is_dropped() -> None:
    rooms = {"kind": "min_rooms", "value": 3, "unit": None, "per": None, "text": "поне 3 стаи", "relaxed": False}
    assert decide("Търся поне 3 стаи", "Тристаен за 90 000 €.", found(rooms, violations=[over("поне 3 стаи", "Тристаен", 2)])) == []
    assert decide("Търся поне 3 стаи", "Имам тристаен за 90 000 €.", found(rooms, violations=[over("поне 3 стаи", "тристаен за 90 000 €", 3)])) == []
    wrong = {**rooms, "value": 4}  # думите казват 3
    assert decide("Търся поне 3 стаи", "Двустаен.", found(wrong, violations=[over("поне 3 стаи", "Двустаен", 2)])) == []
    area = {"kind": "min_area", "value": 70, "unit": None, "per": None, "text": "над 70 кв.м", "relaxed": False}
    assert decide("над 70 кв.м", "Апартаментът е 75 кв.м.", found(area, violations=[over("над 70 кв.м", "75 кв.м", 55)])) == []


def test_a_feature_the_person_did_not_name_is_no_condition() -> None:
    garage = {"kind": "feature", "value": "гараж", "unit": None, "per": None, "text": "с гараж", "relaxed": False}
    assert decide("Търся с асансьор", "Няма гараж.", found(garage, violations=[over("с гараж", "Няма гараж")])) == []
    assert decide("Търся с гараж", "Има гараж.", found(garage, violations=[over("с гараж", "Има гараж")])) == []
    lift = {**garage, "value": "асансьор", "text": "с асансьор"}
    assert decide("Търся с асансьор", "Сградата е без асансьор.", found(lift, violations=[over("с асансьор", "без асансьор")])) == [
        "в отговора няма асансьор, а това е задължително условие (с асансьор)"
    ]


def test_a_deadline_is_resolved_the_way_the_person_means_it() -> None:
    deadline = {"kind": "deadline", "value": None, "unit": None, "per": None, "text": "до 5 януари", "relaxed": False}
    data = found(deadline, violations=[over("до 5 януари", "готов на 20 януари")])
    # 5 януари вече е минал: човекът има предвид следващата година, а 20 януари на тази е преди нея.
    assert decide("до 5 януари", "Ще е готов на 20 януари.", data, today=TODAY) == []
    data = found(deadline, violations=[over("до 5 януари", "готов на 20.01.2027")])
    assert decide("до 5 януари", "Ще е готов на 20.01.2027.", data, today=TODAY) == ["20.01.2027 е след срока (до 5 януари)"]


# ----------------------------------------------------------------- the code: contradictions


def test_the_same_quantity_of_the_same_item_with_two_values() -> None:
    answer = "Срокът за нанасяне е 15 март, срокът за нанасяне е 1 април."
    data = found(contradictions=[{"quantity": "срокът за нанасяне", "values": ["15 март", "1 април"], "same_item": True}])
    assert decide("Обобщи.", answer, data) == ["срокът за нанасяне се среща два пъти с различни стойности: 15 март и 1 април"]
    answer = "Цената е 85 000 €. Цената е 95 000 €."
    data = found(contradictions=[{"quantity": "цената", "values": ["85 000 €", "95 000 €"], "same_item": True}])
    assert decide("Опиши.", answer, data) == ["цената се среща два пъти с различни стойности: 85 000 € и 95 000 €"]
    answer = "Общата площ е 92 кв.м, общата площ е 95 кв.м."
    data = found(contradictions=[{"quantity": "общата площ", "values": ["92 кв.м", "95 кв.м"], "same_item": True}])
    assert decide("Опиши.", answer, data) == ["общата площ се среща два пъти с различни стойности: 92 кв.м и 95 кв.м"]


@pytest.mark.parametrize(
    ("answer", "row"),
    [
        ("Цената е 85 000 €. Цената е 95 000 €.", {"quantity": "цената", "values": ["85 000 €", "95 000 €"], "same_item": False}),
        ("Цената е 85 000 €. Цената е 95 000 €.", {"quantity": "цената", "values": ["85 000 €", "95 000 €"]}),
        ("Цената е 85 000 €. Цената е 95 000 €.", {"quantity": "цената", "values": ["85 000 €", "99 000 €"], "same_item": True}),
        ("Цената е 85 000 €. Цената е 95 000 €.", {"quantity": "наемът", "values": ["85 000 €", "95 000 €"], "same_item": True}),
        ("Цената е 85 000 €. Цената е 95 000 €.", {"quantity": "цената", "values": ["85 000 €"], "same_item": True}),
        ("Цената е 85 000 €. Цената е 95 000 €.", {"quantity": "цената", "values": [85000, 95000], "same_item": True}),
        ("Цената е 85 000 €. Цената е 85 500 €.", {"quantity": "цената", "values": ["85 000 €", "85 500 €"], "same_item": True}),
        ("Цената е 1 000 €/кв.м. Цената е 75 000 €.", {"quantity": "цената", "values": ["1 000 €/кв.м", "75 000 €"], "same_item": True}),
        ("Цената на наема е 400 €. Цената на имота е 80 000 €.", {"quantity": "цената", "values": ["400 €", "80 000 €"], "same_item": False}),
        ("Площта е 72 кв.м по документи, а реално площта е 70 кв.м.", {"quantity": "площта", "values": ["72 кв.м", "70 кв.м"], "same_item": False}),
        ("Площта е 85 кв.м. Цената е 80 000 €.", {"quantity": "площта", "values": ["85 кв.м", "80 000 €"], "same_item": True}),
    ],
)
def test_a_contradiction_is_kept_only_for_one_item_with_two_grounded_unlike_values(answer: str, row: dict) -> None:
    assert decide("Опиши обявата.", answer, found(contradictions=[row])) == []


def test_the_lines_are_capped_and_read_like_the_arithmetic_check() -> None:
    answer = "Двустаен от 55 кв.м за 85 000 €, няма гараж, готов на 20 април. Цената е 85 000 €. Цената е 95 000 €."
    conditions = [
        BUDGET,
        {"kind": "min_rooms", "value": 3, "unit": None, "per": None, "text": "поне 3 стаи", "relaxed": False},
        {"kind": "min_area", "value": 70, "unit": None, "per": None, "text": "над 70 кв.м", "relaxed": False},
        {"kind": "feature", "value": "гараж", "unit": None, "per": None, "text": "с гараж", "relaxed": False},
    ]
    violations = [over("до 80 000 евро", "85 000 €", 85000), over("поне 3 стаи", "Двустаен", 2), over("над 70 кв.м", "55 кв.м", 55), over("с гараж", "няма гараж")]
    data = found(*conditions, violations=violations, contradictions=[{"quantity": "цената", "values": ["85 000 €", "95 000 €"], "same_item": True}])
    lines = decide("Търся до 80 000 евро, поне 3 стаи, над 70 кв.м, с гараж.", answer, data)
    assert len(lines) == 3 and lines[0].startswith("85 000 €")
    assert logic_block(lines).startswith("\n\n**Проверка на логиката:**\n- 85 000 €") and logic_block([]) == ""
    assert reflect_material(lines).startswith("Проверка на логиката на черновата") and "- 85 000 €" in reflect_material(lines)


# ----------------------------------------------------------------- the findings of the last review, one by one


def test_a_follow_up_that_raises_or_drops_the_budget_relaxes_it() -> None:
    answer = "Тристаен за 120 000 € в Лозенец."
    for follow in ["Покажи ми и по-скъпи варианти.", "Може и над бюджета.", "Цената няма значение.", "Без ограничение в цената.", "Мога да дам и 100 000 евро.", "Вдигам бюджета на 100 000 евро.", "А за 100 000 евро?"]:
        asked = f"Търся до 80 000 евро.\n{follow}"
        data = found({**BUDGET, "relaxed": True}, violations=[over("до 80 000 евро", "120 000 €", 120000)])
        assert decide(asked, answer, data) == [], follow


def test_bank_talk_is_a_violation_only_when_the_model_says_so_and_the_code_agrees() -> None:
    for answer in ["Банката дава максимум 85 000 €, имотът е 79 000 €.", "Общо върнатата сума ще е около 100 200 €.", "Банката би ви дала 85 000 €"]:
        assert gate("Търся до 80 000 евро", answer) and decide("Търся до 80 000 евро", answer, found(BUDGET)) == []


def test_a_two_room_offer_next_to_a_three_room_one_is_the_models_call() -> None:
    rooms = {"kind": "min_rooms", "value": 3, "unit": None, "per": None, "text": "поне 3 стаи", "relaxed": False}
    answer = "Двустаен с гараж, тристаен за 90 000 €."
    assert decide("Търся поне 3 стаи", answer, found(rooms)) == []
    assert decide("Търся поне 3 стаи", "Имам тристаен за 90 000 €.", found(rooms, violations=[over("поне 3 стаи", "тристаен", 3)])) == []


def test_two_deadlines_of_a_deal_summary_are_two_quantities() -> None:
    for answer in [
        "Срокът за нанасяне е 15 март, а срокът за плащане е 30 април.",
        "Срокът е 15 март. Срокът за плащане е 30 април.",
        "Срокът за оглед е 10 януари, срокът за сделка е 20 февруари.",
    ]:
        assert not gate("Обобщи сроковете.", answer), answer
    assert gate("Обобщи сроковете.", "Срокът за нанасяне е 15 март, срокът за нанасяне е 1 април.")


def test_an_explained_second_area_is_no_contradiction_when_the_model_says_so() -> None:
    answer = "Площта е 72 кв.м по документи, а реално площта е 70 кв.м."
    assert gate("Опиши обявата.", answer)
    assert decide("Опиши обявата.", answer, found(contradictions=[{"quantity": "площта", "values": ["72 кв.м", "70 кв.м"], "same_item": False}])) == []
    assert decide("Опиши обявата.", answer, NOTHING) == []


# ----------------------------------------------------------------- the findings of the fifth review, one by one


def huge_json(value: str) -> str:
    """The model's JSON with a number of 400 digits, which json.loads turns into a Python int that overflows a float."""
    return (
        '{"conditions": [{"kind": "budget", "value": ' + value + ', "unit": "EUR", "per": "total", "text": "до 80 000 евро", "relaxed": false}],'
        ' "violations": [{"condition": "до 80 000 евро", "answer_text": "85 000 €", "value": ' + value + '}], "contradictions": []}'
    )


def test_a_huge_number_from_the_model_is_silence_not_an_overflow() -> None:
    checker = Reviewer(FakeLLM(huge_json("1" + "0" * 400)), None, ["Търся до 80 000 евро."])
    assert asyncio.run(checker("Двустаен за 85 000 €.")) == [] and checker.calls == 1 and checker.found == []
    # Проверката на JSON-а стои в същия try като извикването: и парсер, който връща странни типове, е тишина.
    assert decide("Търся до 80 000 евро.", "Двустаен за 85 000 €.", json.loads(huge_json("1" + "0" * 400))) == []


@pytest.mark.parametrize("value", [float("nan"), float("inf"), -float("inf"), True, False, "85000", "80 000", 10**400, 1e16, [85000], {"n": 85000}])
def test_nan_infinity_bools_text_and_oversized_numbers_are_rejected_not_converted(value: object) -> None:
    data = found({**BUDGET, "value": value}, violations=[over("до 80 000 евро", "85 000 €", 85000)])
    assert decide("Търся до 80 000 евро.", "Двустаен за 85 000 €.", data) == []
    data = found(BUDGET, violations=[over("до 80 000 евро", "85 000 €", value)])
    assert decide("Търся до 80 000 евро.", "Двустаен за 85 000 €.", data) == []
    # Схемата вече не кани текст като число.
    assert LOGIC_SCHEMA["properties"]["conditions"]["items"]["properties"]["value"] == {"type": ["number", "null"]}
    assert LOGIC_SCHEMA["properties"]["violations"]["items"]["properties"]["value"] == {"type": ["number", "null"]}


def test_nothing_the_model_returns_raises() -> None:
    weird = [
        {"conditions": [{"kind": "budget", "value": 80000, "text": 5, "relaxed": "yes"}], "violations": [{"condition": 1, "answer_text": None}], "contradictions": [{"quantity": 1, "values": "85 000 €", "same_item": True}]},
        {"conditions": [{"kind": "feature", "value": "г" * 10_000, "text": "с гараж", "relaxed": False}], "violations": [{"condition": "с гараж", "answer_text": "х" * 100_000}], "contradictions": [{"quantity": "ц" * 5000, "values": ["85 000 €", 7, None], "same_item": True}]},
        {"conditions": [{"kind": "deadline", "value": None, "text": "до 15 март", "relaxed": None}], "violations": [{"condition": "до 15 март", "answer_text": "99.99.9999", "value": None}], "contradictions": [{"quantity": "срокът", "values": ["31.02", "30.02"], "same_item": True}]},
        {"conditions": [[], {}, {"kind": None}], "violations": [{}], "contradictions": [{"values": []}]},
    ]
    for data in weird:
        assert decide("Търся до 80 000 евро, с гараж, до 15 март.", "Двустаен за 85 000 €, няма гараж, готов на 31.02.", data, today=TODAY) == []


def test_the_contradiction_label_is_the_codes_not_the_models() -> None:
    answer = "Цената е 85 000 €. Цената е 95 000 €."
    for quantity in ["е", "Банката", "сумата", "цен", "Цената е 85 000 €"]:
        data = found(contradictions=[{"quantity": quantity, "values": ["85 000 €", "95 000 €"], "same_item": True}])
        assert decide("Опиши.", answer, data) == [], quantity
    # Етикетът пред двете стойности е същият и е този, който се показва: „цената на имота“, не думата на модела.
    answer = "Цената на имота е 85 000 €. Цената на имота е 95 000 €."
    data = found(contradictions=[{"quantity": "цената", "values": ["85 000 €", "95 000 €"], "same_item": True}])
    assert decide("Опиши.", answer, data) == ["цената на имота се среща два пъти с различни стойности: 85 000 € и 95 000 €"]
    # Два различни етикета пред двете стойности са две величини, каквото и да твърди моделът.
    answer = "Цената на наема е 400 €. Цената на имота е 80 000 €."
    data = found(contradictions=[{"quantity": "цената", "values": ["400 €", "80 000 €"], "same_item": True}])
    assert decide("Опиши.", answer, data) == []
    # Стойност без етикет на величина до нея (в рамките на 60 знака) не се брои.
    answer = "Цената е 85 000 €. В друга обява на същия сайт, качена миналата седмица за същия апартамент, пише 95 000 €."
    data = found(contradictions=[{"quantity": "цената", "values": ["85 000 €", "95 000 €"], "same_item": True}])
    assert decide("Опиши.", answer, data) == []


def test_comma_thousands_still_read_as_before_and_a_list_of_digits_does_not_glue() -> None:
    assert evidence_numbers("Цената е 1,250,000 €") == {"1250000"}
    assert evidence_numbers("1.250.000 лв. и 80.000 €") == {"1250000", "80000"}
    assert evidence_numbers("12 500,00 лв. и 12.500 и 12500") == {"12500"}
    assert evidence_numbers("$5,900.00 USD и 41,250 mi") == {"5900", "41250"}
    assert evidence_numbers("тел. 0888 123 456") == {"888123456"}
    assert "123" not in evidence_numbers("1,2,3,4") and "1234" not in evidence_numbers("1,2,3,4")
    assert evidence_numbers("12,5 и 3.5 и 2010 г.") == {"12.5", "3.5", "2010"}
    condition = {"kind": "budget", "value": 1250000, "unit": None, "per": "total", "text": "до 1,250,000 €", "relaxed": False}
    data = found(condition, violations=[over("до 1,250,000 €", "1 300 000 €", 1300000)])
    assert decide("Търся къща до 1,250,000 €.", "Къща за 1 300 000 €.", data) == ["1 300 000 € е над посочения бюджет (до 1,250,000 €)"]


def test_a_month_name_deadline_is_checked_too() -> None:
    deadline = {"kind": "deadline", "value": None, "unit": None, "per": None, "text": "до края на юни", "relaxed": False}
    data = found(deadline, violations=[over("до края на юни", "готов на 15 юли")])
    assert decide("Трябва да се нанеса до края на юни.", "Ще е готов на 15 юли.", data, today=TODAY) == ["15 юли е след срока (до края на юни)"]


def test_a_quote_as_long_as_the_whole_message_is_no_condition() -> None:
    asked = "Търся двустаен до 80 000 евро в Младост, минимум 60 кв.м, с паркомясто, близо до метро и училище, тих вход."
    assert len(asked) > CONDITION_CHARS
    whole = {"kind": "budget", "value": 80000, "unit": "EUR", "per": "total", "text": asked, "relaxed": False}
    assert decide(asked, "Двустаен за 85 000 €.", found(whole, violations=[over(asked, "85 000 €", 85000)])) == []
    short = {**whole, "text": "до 80 000 евро"}
    assert decide(asked, "Двустаен за 85 000 €.", found(short, violations=[over("до 80 000 евро", "85 000 €", 85000)])) == [
        "85 000 € е над посочения бюджет (до 80 000 евро)"
    ]
    # Стойност в противоречие, дълга колкото изречение, също отпада.
    answer = "Цената е 85 000 €. Цената е 95 000 €."
    long_value = "Цената е 95 000 €" + " " * 0
    assert len(long_value) <= VALUE_CHARS
    data = found(contradictions=[{"quantity": "цената", "values": ["85 000 €", "95 000 €, както пише в обявата, която ми изпратихте вчера"], "same_item": True}])
    assert decide("Опиши.", answer + " 95 000 €, както пише в обявата, която ми изпратихте вчера.", data) == []


def test_relaxed_as_the_word_true_also_drops_the_condition() -> None:
    data = found({**BUDGET, "relaxed": "true"}, violations=[over("до 80 000 евро", "120 000 €", 120000)])
    assert decide("Търся до 80 000 евро.\nМоже и над бюджета.", "Тристаен за 120 000 €.", data) == []


@pytest.mark.parametrize(
    ("answer", "shown"),
    [
        ("Банката дава кредит до 90 000 €.", "кредит до 90 000 €"),
        ("Съседът го продаде за 95 000 €.", "продаде за 95 000 €"),
        ("Ипотека до 100 000 €.", "100 000 €"),
        ("Средната цена е 90 000 €.", "90 000 €"),
        ("Депозитът е 85 000 €.", "85 000 €"),
        ("Миналата година беше 95 000 €.", "95 000 €"),
    ],
)
def test_a_credit_deposit_or_past_price_is_never_an_offer_even_when_the_model_slips(answer: str, shown: str) -> None:
    value = float(min(evidence_numbers(shown)))
    assert decide("Търся до 80 000 евро.", answer, found(BUDGET, violations=[over("до 80 000 евро", shown, value)])) == []
    # Предишното изречение не замърсява клаузата на самата оферта.
    answer = "Депозитът е 1 000 €. Цената е 85 000 €."
    assert decide("Търся до 80 000 евро.", answer, found(BUDGET, violations=[over("до 80 000 евро", "85 000 €", 85000)])) == [
        "85 000 € е над посочения бюджет (до 80 000 евро)"
    ]


def test_a_number_counts_only_next_to_its_meaning_so_a_slot_swap_fails() -> None:
    asked = "Търся поне 3 стаи, над 70 кв.м, до 80 000 евро."
    rooms = {"kind": "min_rooms", "value": 70, "unit": None, "per": None, "text": "поне 3 стаи", "relaxed": False}
    area = {"kind": "min_area", "value": 3, "unit": None, "per": None, "text": "над 70 кв.м", "relaxed": False}
    data = found(rooms, area, violations=[over("поне 3 стаи", "двустаен", 2), over("над 70 кв.м", "55 кв.м", 55)])
    assert decide(asked, "Двустаен от 55 кв.м.", data) == []
    # Число без мярката до него („поне 3“) не е условие за стаи, дори да стои в думите на човека.
    bare = {"kind": "min_rooms", "value": 3, "unit": None, "per": None, "text": "поне 3", "relaxed": False}
    assert decide(asked, "Двустаен от 55 кв.м.", found(bare, violations=[over("поне 3", "Двустаен", 2)])) == []
    swapped = {"kind": "min_area", "value": 70, "unit": None, "per": None, "text": "поне 3 стаи", "relaxed": False}
    assert decide(asked, "Двустаен от 55 кв.м.", found(swapped, violations=[over("поне 3 стаи", "55 кв.м", 55)])) == []


def test_a_condition_needs_the_persons_ask_word_of_its_kind() -> None:
    # Сума без дума за граница е факт, не бюджет: „видях обява за 85 000 €“.
    fact = {"kind": "budget", "value": 85000, "unit": "EUR", "per": "total", "text": "85 000 €", "relaxed": False}
    assert decide("Видях обява за 85 000 €.", "Друг е 90 000 €.", found(fact, violations=[over("85 000 €", "90 000 €", 90000)])) == []
    # Черта без „с“, „искам“, „задължително“ не е условие; и само чертите от списъка на кода се показват.
    garage = {"kind": "feature", "value": "гараж", "unit": None, "per": None, "text": "гараж", "relaxed": False}
    assert decide("Имаше гараж до блока.", "Няма гараж.", found(garage, violations=[over("гараж", "Няма гараж")])) == []
    kitchen = {"kind": "feature", "value": "кухня", "unit": None, "per": None, "text": "с кухня", "relaxed": False}
    assert decide("Търся с кухня.", "Няма кухня.", found(kitchen, violations=[over("с кухня", "Няма кухня")])) == []
    date_fact = {"kind": "deadline", "value": None, "unit": None, "per": None, "text": "15 март", "relaxed": False}
    assert decide("Видях го на 15 март.", "Готов на 20 април.", found(date_fact, violations=[over("15 март", "Готов на 20 април")]), today=TODAY) == []


def test_the_reviewer_rechecks_a_later_text_without_the_model() -> None:
    data = found(
        BUDGET,
        {"kind": "feature", "value": "гараж", "unit": None, "per": None, "text": "с гараж", "relaxed": False},
        violations=[over("до 80 000 евро", "85 000 €", 85000), over("с гараж", "няма гараж")],
    )
    llm = FakeLLM(data)
    checker = Reviewer(llm, None, ["Търся до 80 000 евро с гараж."], today=TODAY)
    lines = asyncio.run(checker("Чернова: двустаен за 85 000 €, няма гараж."))
    assert lines == ["85 000 € е над посочения бюджет (до 80 000 евро)", "в отговора няма гараж, а това е задължително условие (с гараж)"]
    assert [item.quotes for item in checker.found] == [("85 000 €",), ("няма гараж",)]
    # Финалът поправи всичко: нищо не остава. Финалът пренебрегна проверката: същите редове, без ново извикване.
    assert checker.recheck("Тристаен за 78 000 € с гараж.") == []
    assert checker.recheck("Двустаен за 85 000 €, за съжаление няма гараж.") == lines
    assert checker.recheck("Двустаен за 85 000 € с гараж.") == lines[:1]
    assert len(llm.calls) == 1 and checker.calls == 1
    # Неуспешно извикване изчиства намереното.
    failing = Reviewer(FakeLLM(fail=True), None, ["Търся до 80 000 евро."])
    failing.found = checker.found
    assert asyncio.run(failing("Двустаен за 85 000 €.")) == [] and failing.recheck("Двустаен за 85 000 €.") == []
