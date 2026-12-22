"""Logical reasoning: the person's conditions are read from Bulgarian text, the answer is checked against them and against itself."""

import time
from datetime import date

import pytest

from core.reasoning import Constraint, check, constraints, contradictions, logic_block, review, reviewer
from core.textmatch import evidence_numbers, wrong_total

TODAY = date(2026, 1, 10)


def kinds(items: list[Constraint]) -> dict[str, object]:
    return {item.kind if item.kind != "feature" else f"feature:{item.value}": item.value for item in items}


# ----------------------------------------------------------------- constraints


def test_budget_minimums_deadline_and_features_are_read() -> None:
    found = kinds(constraints("Търся апартамент в Габрово до 80 000 евро, поне 3 стаи, над 60 кв.м, с гараж и асансьор, до 15 март.", today=TODAY))
    assert found["budget"] == 80000 and found["min_rooms"] == 3 and found["min_area"] == 60
    assert found["deadline"] == date(2026, 3, 15)
    assert "feature:гараж" in found and "feature:асансьор" in found


@pytest.mark.parametrize(
    ("text", "kind", "value"),
    [
        ("не повече от 120 000 €", "budget", 120000),
        ("максимум 95 хил. евро", "budget", 95000),
        ("бюджетът ми е около 150 000 лв.", "budget", 150000),
        ("минимум тристаен", "min_rooms", 3),
        ("3+ стаи", "min_rooms", 3),
        ("не по-малко от 75 кв. м", "min_area", 75),
        ("до 90 кв.м", "max_area", 90),
        ("до края на март", "deadline", date(2026, 3, 31)),
        ("най-късно до 1.06.2026", "deadline", date(2026, 6, 1)),
    ],
)
def test_each_kind_of_condition(text: str, kind: str, value: object) -> None:
    assert kinds(constraints(text, today=TODAY))[kind] == value


def test_budget_currency_and_monthly_period_are_kept() -> None:
    [budget] = [item for item in constraints("наем до 500 евро на месец") if item.kind == "budget"]
    assert (budget.value, budget.currency, budget.period) == (500, "€", "месец")


def test_a_date_already_passed_this_year_means_next_year() -> None:
    [deadline] = [item for item in constraints("до 5 януари", today=TODAY) if item.kind == "deadline"]
    assert deadline.value == date(2027, 1, 5)


def test_later_statements_replace_earlier_ones_and_a_dropped_feature_goes() -> None:
    history = [
        {"role": "user", "content": "Търся апартамент до 80 000 евро с гараж и тераса"},
        {"role": "assistant", "content": "Добре."},
        {"role": "user", "content": "Всъщност до 100 000 евро, гаражът не е задължителен"},
    ]
    found = kinds(constraints("А с асансьор?", history))
    assert found["budget"] == 100000
    assert "feature:гараж" not in found and "feature:тераса" in found and "feature:асансьор" in found


@pytest.mark.parametrize(
    "text",
    [
        "Колко струва гараж в Габрово?",
        "Апартамент без гараж е ок, може и без асансьор",
        "Здрасти, как си?",
        "Построена е през 2010 г., телефон 0888 123 456",
    ],
)
def test_ordinary_talk_states_no_condition(text: str) -> None:
    assert constraints(text, today=TODAY) == []


# ----------------------------------------------------------------- check


def test_budget_violation_is_found_also_in_another_currency() -> None:
    limits = constraints("до 80 000 евро")
    assert check("Намерих хубав двустаен за 85 000 €.", limits) == ["85 000 € е над посочения бюджет (до 80 000 евро)"]
    assert check("Струва 170 000 лв.", limits) == ["170 000 лв. е над посочения бюджет (до 80 000 евро)"]
    assert check("Струва 156 466 лв., точно колкото е бюджетът.", limits) == []


@pytest.mark.parametrize(
    "answer",
    [
        "Построен е през 2010 г., тел. 0888 123 456, комисионата е 3%.",
        "Цените в района са 70-90 000 € за тристаен.",
        "Това струва 95 000 €, което надхвърля бюджета ти.",
        "Цената е 1 300 €/кв.м, данък 90 000 € не се дължи.",
        "Депозитът е 100 000 € при сделки от този тип.",
        "Наемът е 400 € на месец.",
        "Апартаментът струва 78 000 €.",
    ],
)
def test_other_quantities_and_components_are_not_a_budget_violation(answer: str) -> None:
    assert check(answer, constraints("до 80 000 евро")) == []


def test_monthly_budget_looks_only_at_monthly_amounts() -> None:
    limits = constraints("наем до 500 евро на месец")
    assert check("Наемът е 600 € на месец, депозит 1 200 €. Продажната цена е 90 000 €.", limits) == [
        "600 € е над посочения бюджет (до 500 евро)"
    ]


def test_fewer_rooms_and_less_area_than_required() -> None:
    limits = constraints("поне 3 стаи и над 70 кв.м")
    assert check("Предлагам двустаен от 55 кв.м с тераса 12 кв.м.", limits) == [
        "посочен е имот с 2 стаи (двустаен), а условието е поне 3 стаи",
        "посочени са 55 кв.м, а условието е над 70 кв.м",
    ]
    assert check("Тристаен от 72 кв.м.", limits) == []


def test_a_date_after_the_deadline_and_a_missing_required_feature() -> None:
    limits = constraints("с гараж, до 15 март", today=TODAY)
    found = check("Ще е готов на 20 април. Имотът няма гараж, но има паркомясто.", limits, today=TODAY)
    assert found == ["20 април е след срока (до 15 март)", "в отговора няма гараж, а това е задължително условие (гараж)"]
    assert check("Готов е на 1 март, с гараж.", limits, today=TODAY) == []


def test_a_clean_answer_gives_nothing() -> None:
    limits = constraints("Търся тристаен до 80 000 евро, над 60 кв.м, с гараж, до 15 март.", today=TODAY)
    answer = "Тристаен за 78 000 €, 72 кв.м, с гараж и асансьор, нанасяне на 1 март. Построен през 2015 г., данък 3% = 2 340 €."
    assert check(answer, limits, today=TODAY) == [] and contradictions(answer) == [] and review(answer, limits, today=TODAY) == []
    assert logic_block([]) == ""


# ----------------------------------------------------------------- contradictions


def test_a_price_named_twice_with_different_values() -> None:
    assert contradictions("Цената е 80 000 €. Има тераса. По-нататък: цената е 85 000 €.") == [
        "цената се среща два пъти с различни стойности: 80 000 € и 85 000 €"
    ]
    assert contradictions("Цената е 80 000 €, тоест 156 466 лв.") == []
    assert contradictions("Цената е 80 000 €. Цената на квадрат е 1 300 €.") == []


@pytest.mark.parametrize(
    ("answer", "label"),
    [
        ("Площта е 70 кв.м. Квадратурата е 85 кв.м.", "площта"),
        ("Апартаментът е на 3-ти етаж. Етажът е 5.", "етажът"),
        ("Построена е през 2010 г., а годината на строеж е 2015.", "годината на строеж"),
    ],
)
def test_other_quantities_named_twice(answer: str, label: str) -> None:
    [found] = contradictions(answer)
    assert found.startswith(f"{label} се среща два пъти")


def test_has_and_has_not_the_same_feature() -> None:
    assert contradictions("Апартаментът има гараж и асансьор. Сградата няма асансьор.") == ["веднъж пише, че има асансьор, и веднъж, че няма"]
    assert contradictions("Няма гараж, но има паркомясто. Няма проблем с паркирането.") == []
    assert contradictions("Няма собствен гараж, но има общ гараж.") == []


def test_a_comparison_of_several_properties_is_left_alone() -> None:
    answer = "1. Апартамент А: цената е 80 000 €, има гараж.\n2. Апартамент Б: цената е 95 000 €, няма гараж."
    assert contradictions(answer) == []


def test_a_wrong_total_is_a_contradiction_only_when_asked() -> None:
    answer = "- Цена: 78 000 €\n- Комисиона: 2 340 €\n- Нотариус: 1 100 €\nОбщо: 86 340 €"
    assert contradictions(answer) == ["изброените суми правят общо 81 440 €, а не 86 340 €"]
    assert contradictions(answer, with_total=False) == []


# ----------------------------------------------------------------- the block and the reviewer


def test_review_is_capped_and_the_block_reads_like_the_arithmetic_check() -> None:
    limits = constraints("до 80 000 евро, поне 3 стаи, над 70 кв.м, с гараж")
    found = review("Двустаен за 85 000 €, 50 кв.м, няма гараж. Цената е 85 000 €, после цената е 90 000 €.", limits)
    assert len(found) == 3 and found[0].startswith("85 000 €")
    block = logic_block(found)
    assert block.startswith("\n\n**Проверка на логиката:**\n- ") and block.count("\n- ") == 3


def test_reviewer_reads_the_history_once_and_checks_every_draft() -> None:
    judge = reviewer("А двустаен?", ["Бюджетът ми е до 60 000 евро"])
    assert judge("Има един за 65 000 €.") == ["65 000 € е над посочения бюджет (Бюджетът ми е до 60 000 евро)"]
    assert judge("Има един за 55 000 €.") == []


# ----------------------------------------------------------------- the review findings, one regression each


def test_a_numbered_list_of_offers_is_checked_one_offer_at_a_time() -> None:
    limits = constraints("Търся апартамент до 80 000 евро с гараж.")
    wrong = ("цената се среща два пъти с различни стойности", "веднъж пише, че има гараж, и веднъж, че няма", "в отговора няма гараж, а това е задължително условие")
    for answer in (
        "1. Двустаен в центъра: цената е 72 000 €, има гараж.\n2. Тристаен в Бичкиня: цената е 95 000 €, няма гараж.",
        "Обява 1: двустаен, цената е 72 000 €, има гараж. Обява 2: тристаен, цената е 95 000 €, няма гараж.",
        "- Двустаен: цената е 72 000 €, има гараж.\n- Тристаен: цената е 95 000 €, няма гараж.",
    ):
        found = review(answer, limits)
        assert found == ["95 000 € е над посочения бюджет (до 80 000 евро)"], answer
        assert not any(phrase in line for line in found for phrase in wrong)
    # Един имот, който сам си противоречи, се вижда и в списък.
    assert contradictions("1. Двустаен: цената е 72 000 €, има гараж, но няма гараж.\n2. Тристаен: цената е 95 000 €.") == [
        "веднъж пише, че има гараж, и веднъж, че няма"
    ]


@pytest.mark.parametrize(
    "text",
    [
        "Колко струва апартамент с гараж в Габрово?",
        "Какво да правя с гаража?",
        "Търся работа в Габрово и гараж за колата",
        "В сградата не трябва да има гараж",
    ],
)
def test_a_bare_with_or_and_before_a_feature_is_no_condition(text: str) -> None:
    assert constraints(text) == []


def test_a_price_question_gets_an_honest_answer_about_both_variants() -> None:
    limits = constraints("Колко струва апартамент с гараж в Габрово?", ["Търся апартамент с гараж до 80 000 евро"])
    assert review("Апартамент без гараж струва около 70 000 €, с гараж около 80 000 €", limits) == []
    assert kinds(constraints("Търся апартамент с гараж и асансьор. Трябва да има мазе.")) == {"feature:гараж": "гараж", "feature:асансьор": "асансьор", "feature:мазе": "мазе"}


def test_balcony_and_terrace_garden_and_yard_are_different_features() -> None:
    limits = constraints("Търся с тераса")
    found = review("Има балкон, но без тераса", limits)
    assert found == ["в отговора няма тераса, а това е задължително условие (тераса)"]
    assert "веднъж пише, че има тераса, и веднъж, че няма" not in found
    assert contradictions("Има двор, но няма градина") == []
    assert contradictions("Апартаментът е без гараж. Цената с гараж би била 90 000 €.") == []
    assert contradictions("Апартаментът има тераса. Апартаментът няма тераса.") == ["веднъж пише, че има тераса, и веднъж, че няма"]


@pytest.mark.parametrize("answer", ["Тристаен 72 кв.м, от които 12 кв.м тераса", "Тристаен 72 кв.м. Има и 6 кв.м мазе", "Терасата е 12 кв.м, а апартаментът е 72 кв.м"])
def test_a_part_named_after_its_area_is_not_the_living_area(answer: str) -> None:
    found = check(answer, constraints("над 60 кв.м"))
    assert found == [] and "посочени са 12 кв.м, а условието е над 60 кв.м" not in found


def test_a_percentage_or_an_hour_is_not_a_date() -> None:
    limits = constraints("до 15 март", today=TODAY)
    assert check("Лихвата е 2.5% годишно", limits, today=TODAY) == []
    assert "2.5 е след срока (до 15 март)" not in check("Лихвата е 2.5 % годишно", limits, today=TODAY)
    assert check("Оглед в 10.12 ч.", limits, today=TODAY) == []
    assert constraints("лихва до 3.5%", today=TODAY) == [] and constraints("кредит с лихва до 3.5", today=TODAY) == []
    assert check("Нанасяне на 20.04.", limits, today=TODAY) == ["20.04 е след срока (до 15 март)"]


def test_a_date_in_the_answer_is_resolved_like_the_person_means_it() -> None:
    today = date(2026, 12, 22)
    limits = constraints("до 15 март", today=today)
    assert [item.value for item in limits] == [date(2027, 3, 15)]
    assert check("Обявата е публикувана на 20 декември", limits, today=today) == []
    assert check("Построен е на 20 декември 2025 г.", limits, today=today) == []
    assert check("Ще е готов на 20 април", limits, today=today) == ["20 април е след срока (до 15 март)"]
    assert check("Нанасяне на 1 март.", limits, today=today) == []


def test_only_the_largest_room_count_in_a_sentence_is_the_property() -> None:
    limits = constraints("поне 3 стаи")
    found = check("Тристаен с 2 спални и 1 стая за гости, 85 кв.м", limits)
    assert found == [] and "посочен е имот с 1 стаи (1 стая), а условието е поне 3 стаи" not in found
    assert check("Гарсониера с 1 стая.", limits) == ["посочен е имот с 1 стая (Гарсониера), а условието е поне 3 стаи"]
    assert check("Двустаен, 2 стаи.", limits) == ["посочен е имот с 2 стаи (Двустаен), а условието е поне 3 стаи"]


def test_an_old_budget_does_not_judge_a_general_price_question() -> None:
    history = ["Търся апартамент до 80 000 евро"]
    found = review("Средно около 120 000 €", constraints("А колко струва средно къща в Габрово?", history))
    assert found == [] and "120 000 € е над посочения бюджет" not in found
    assert review("Средната цена на тристаен в Габрово е 95 000 €, но има и оферти под 80 000 €", constraints("Какво предлагаш?", history)) == []
    assert review("Намерих двустаен за 95 000 €", constraints("Какво предлагаш?", history)) == ["95 000 € е над посочения бюджет (до 80 000 евро)"]


def test_a_budget_is_forgotten_when_the_talk_moves_to_another_object() -> None:
    history = ["Търся апартамент до 80 000 евро, поне 3 стаи"]
    assert constraints("Покажи ми къщи в Габрово", history) == []
    assert kinds(constraints("Или къща?", history))["budget"] == 80000
    assert kinds(constraints("А в центъра?", history))["budget"] == 80000


@pytest.mark.parametrize(
    "answer",
    ["Цената беше 90 000 €, сега цената е 80 000 €", "Цената е 80 000 €. С гаража цената става 90 000 €.", "Построена 2010, завършена 2012"],
)
def test_a_changed_price_or_a_finishing_year_is_no_contradiction(answer: str) -> None:
    found = contradictions(answer)
    assert found == [] and not any("се среща два пъти" in line for line in found)


def test_several_budget_amounts_in_one_message() -> None:
    [budget] = constraints("Разполагам с 50 000 евро и кредит до 40 000 евро")
    assert budget.value == 90000 and budget.text == "Разполагам с 50 000 евро и до 40 000 евро"
    assert review("Общо 90 000 € са достатъчни за двустаен за 85 000 €", [budget]) == []
    [budget] = constraints("до 80 000 евро, а в краен случай до 90 000 евро")
    assert budget.value == 90000
    found = kinds(constraints("до 80 000 евро за покупка или наем до 500 евро на месец"))
    assert found["budget"] in {80000, 500}
    assert {item.period for item in constraints("до 80 000 евро за покупка или наем до 500 евро на месец")} == {"", "месец"}


def test_a_long_list_of_numbers_is_checked_in_linear_time() -> None:
    line = ",".join(str(number) for number in range(1, 3001))
    started = time.perf_counter()
    assert wrong_total(line) is None
    assert evidence_numbers("1 300,50 € и 1.300.000 € и 1,5 хил. евро") >= {"1300.5", "1300000", "1.5"}
    limits = constraints("Търся апартамент до 80 000 евро, с гараж, поне 3 стаи, над 60 кв.м, до 15 март.", today=TODAY)
    assert review(line, limits, today=TODAY) == []
    answer = "\n".join(f"{index}. Тристаен в центъра: цената е 7{index % 9} 000 €, има гараж, 65 кв.м, готов на 1 март." for index in range(1, 301))
    assert review(answer, limits, today=TODAY) == []
    assert time.perf_counter() - started < 0.2
