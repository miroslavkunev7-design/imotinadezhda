"""Logical reasoning: the person's conditions are read from Bulgarian text, the answer is checked against them and against itself."""

from datetime import date

import pytest

from core.reasoning import Constraint, check, constraints, contradictions, logic_block, review, reviewer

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
    found = check("Ще е готов на 20 април. Имотът няма гараж, но има паркомясто.", limits)
    assert found == ["20 април е след срока (до 15 март)", "в отговора няма гараж, а това е задължително условие (гараж)"]
    assert check("Готов е на 1 март, с гараж.", limits) == []


def test_a_clean_answer_gives_nothing() -> None:
    limits = constraints("Търся тристаен до 80 000 евро, над 60 кв.м, с гараж, до 15 март.", today=TODAY)
    answer = "Тристаен за 78 000 €, 72 кв.м, с гараж и асансьор, нанасяне на 1 март. Построен през 2015 г., данък 3% = 2 340 €."
    assert check(answer, limits) == [] and contradictions(answer) == [] and review(answer, limits) == []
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
