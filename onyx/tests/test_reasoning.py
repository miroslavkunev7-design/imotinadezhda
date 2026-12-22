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
        "Има и тристаен за 95 000 €, ако сте склонни да надвишите бюджета.",
        "Тристаен за 95 000 €, надхвърлящ бюджета с 15 000 €.",
        "При кредит от 100 000 € за 25 години общата върната сума е около 140 000 €.",
        "ДСК отпуска кредит до 150 000 € при самоучастие 20%.",
    ],
)
def test_other_quantities_and_components_are_not_a_budget_violation(answer: str) -> None:
    found = check(answer, constraints("до 80 000 евро"))
    assert found == [] and not any("е над посочения бюджет" in line for line in found)
    assert check("Общата върната сума е около 140 000 €.", constraints("Търся кредит до 100 000 евро")) == []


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
    found = check("Имението струва около 3.5 милиона евро, готово е.", limits, today=TODAY)
    assert found == [] and "3.5 е след срока (до 15 март)" not in found
    assert check("Готов е, 2.5 км от центъра, 3.5 хил. евро капаро.", limits, today=TODAY) == []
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


# ----------------------------------------------------------------- the third review, one regression each


@pytest.mark.parametrize(
    "answer",
    [
        "Жилищната площ е 85 кв.м, а застроената площ е 92 кв.м.",
        "Площта е 85 кв.м. Общата площ е 92 кв.м с общите части.",
        "Чистата площ е 85 кв.м, а общата площ е 95 кв.м.",
        "Цената на наема е 400 €. Цената на имота е 80 000 €.",
        "Цената е 1 000 €/кв.м. Цената е 85 000 €.",
        "Цената е 450 € на месец. Цената на имота е 80 000 €.",
    ],
)
def test_two_differently_labelled_quantities_are_two_quantities(answer: str) -> None:
    found = review(answer, [])
    assert found == [] and "площта се среща два пъти с различни стойности: 85 и 92" not in found
    assert not any("се среща два пъти" in line for line in found)


def test_the_same_label_twice_is_still_a_contradiction() -> None:
    assert contradictions("Общата площ е 85 кв.м. Общата площ е 92 кв.м.") == ["общата площ се среща два пъти с различни стойности: 85 и 92"]
    assert contradictions("Цената на имота е 80 000 €. Цената на имота е 85 000 €.") == [
        "цената на имота се среща два пъти с различни стойности: 80 000 € и 85 000 €"
    ]


@pytest.mark.parametrize(
    ("question", "answer"),
    [
        ("Търся до 1 500 евро на кв.м", "Цената е 1 200 €/кв.м, общо 96 000 €."),
        ("Не повече от 1 200 евро на квадрат", "Цената е 1 100 €/кв.м, общо 93 500 €."),
        ("Бюджет до 1500 €/кв.м", "Цената е 1 400 €/кв.м, общо 119 000 €."),
    ],
)
def test_a_budget_per_square_metre_judges_only_prices_per_square_metre(question: str, answer: str) -> None:
    [budget] = constraints(question)
    assert budget.period == "кв.м"
    found = review(answer, [budget])
    assert found == [] and not any("е над посочения бюджет" in line for line in found)


def test_a_price_per_square_metre_over_its_budget_is_still_flagged() -> None:
    limits = constraints("до 1 500 евро на кв.м")
    assert check("Цената е 1 600 €/кв.м.", limits) == ["1 600 € е над посочения бюджет (до 1 500 евро)"]
    assert check("Цената е 1 600 € на кв.м, общо 96 000 €.", limits) == ["1 600 € е над посочения бюджет (до 1 500 евро)"]
    # Общият бюджет не гледа цените на квадрат.
    assert check("Цената е 1 600 €/кв.м.", constraints("до 80 000 евро")) == []


@pytest.mark.parametrize(
    "answer",
    [
        "Имам два варианта: двустаен за 65 000 € без гараж и двустаен за 69 000 € с гараж.",
        "Двустаен за 65 000 € без гараж, или друг за 69 000 € с гараж.",
        "Този няма гараж, но съседният вариант има.",
    ],
)
def test_a_prose_comparison_of_two_offers_is_left_alone(answer: str) -> None:
    found = review(answer, constraints("Търся двустаен до 70 000 евро с гараж"))
    assert found == []
    assert "в отговора няма гараж, а това е задължително условие (гараж)" not in found
    assert "веднъж пише, че има гараж, и веднъж, че няма" not in found


def test_one_property_that_contradicts_itself_or_breaks_a_condition_is_still_caught() -> None:
    assert contradictions("Апартаментът има гараж. Апартаментът няма гараж.") == ["веднъж пише, че има гараж, и веднъж, че няма"]
    limits = constraints("Търся двустаен до 70 000 евро с гараж")
    assert check("Апартаментът няма гараж, но има паркомясто.", limits) == ["в отговора няма гараж, а това е задължително условие (гараж)"]
    assert check("Имам два варианта: двустаен за 65 000 € и двустаен за 75 000 €.", limits) == ["75 000 € е над посочения бюджет (до 70 000 евро)"]


# ----------------------------------------------------------------- silence over a false alarm


def test_a_date_counts_only_in_a_clause_about_readiness_or_the_deal() -> None:
    limits = constraints("до 15 март", today=TODAY)
    for answer in (
        "Огледът е на 23.12 в 14:30 ч., на ул. Орловска 15.",
        "Данъкът за имота се плаща до 30 април.",
        "Срокът за плащане на данъка изтича на 30 април, а имотът е готов за нанасяне веднага.",
        "Офертата важи до 20 април.",
    ):
        assert check(answer, limits, today=TODAY) == [], answer
    assert check("Сделката може да се изповяда на 20.04.", limits, today=TODAY) == ["20.04 е след срока (до 15 март)"]
    assert check("Ключовете се предават на 20 април, а данъкът е платен.", limits, today=TODAY) == ["20 април е след срока (до 15 март)"]


def test_a_past_price_or_a_bank_limit_is_not_an_offer() -> None:
    limits = constraints("Търся апартамент до 80 000 евро")
    for answer in (
        "Апартаментът е продаден през 2019 г. за 95 000 €, сега собственикът иска 78 000 €.",
        "Собственикът първоначално искаше 95 000 €, сега 78 000 €.",
        "Съседният апартамент се продаде за 95 000 € миналата година.",
        "Банката финансира до 85% от стойността, тоест заем до 120 000 €.",
    ):
        assert check(answer, limits) == [], answer
    assert check("Цената беше 70 000 €, сега цената е 90 000 €.", limits) == ["90 000 € е над посочения бюджет (до 80 000 евро)"]


def test_the_gross_area_is_not_held_against_a_maximum() -> None:
    limits = constraints("Търся апартамент до 90 кв.м")
    for answer in (
        "Жилищна площ 85 кв.м, обща площ 92 кв.м с общите части.",
        "Жилищната площ е 85 кв.м. Общата площ е 92 кв.м с общите части.",
        "85 кв.м чиста площ, 92 кв.м застроена.",
    ):
        found = check(answer, limits)
        assert found == [] and "посочени са 92 кв.м, а условието е до 90 кв.м" not in found, answer
    assert check("Апартаментът е 95 кв.м, на 3-ти етаж.", limits) == ["посочени са 95 кв.м, а условието е до 90 кв.м"]
    assert check("Жилищна площ 55 кв.м, обща 62 кв.м.", constraints("над 60 кв.м")) == []


ORDINARY_CHAT = [
    ("Здравей!", "Здравей! Как мога да помогна днес?"),
    ("Добро утро, как си?", "Добро утро! Готов съм да помогна с имотите в Габрово."),
    ("Какво да гледам при оглед на апартамент?", "Проверете дограмата, инсталациите, влагата по стените и документите за собственост. Питайте за годината на строеж и за ремонтите."),
    ("Да продавам ли сега или да изчакам пролетта?", "Бих изчакал до пролетта: цените растат с 5-7% годишно, а търсенето е най-силно през март и април."),
    ("Опиши ми обявата за тристайния в Бичкиня", "Тристаен, жилищна площ 85 кв.м, обща площ 92 кв.м с общите части, 3-ти етаж от 5, тераса 8 кв.м, цена 78 000 €."),
    ("Търся апартамент до 90 кв.м", "Жилищната площ е 85 кв.м, а застроената площ е 92 кв.м. Има мазе 6 кв.м."),
    ("Търся апартамент до 90 кв.м", "Площта е 85 кв.м. Общата площ е 92 кв.м с общите части."),
    ("Търся апартамент над 60 кв.м", "Чистата площ е 62 кв.м, а общата площ е 70 кв.м."),
    ("Търся двустаен до 70 000 евро с гараж", "Имам два варианта: двустаен за 65 000 € без гараж и двустаен за 69 000 € с гараж."),
    ("Търся двустаен до 70 000 евро с гараж", "Двустаен за 65 000 € без гараж, или друг за 69 000 € с гараж."),
    ("Търся двустаен до 70 000 евро с гараж", "Този няма гараж, но съседният вариант има."),
    ("Търся апартамент до 80 000 евро", "Имам двустаен за 65 000 € в центъра и тристаен за 78 000 € в Бичкиня, и двата с асансьор."),
    ("Какви са условията за ипотека?", "Банките финансират до 85% от стойността, лихвата е около 2.5-2.9%, срокът е до 30 години, а месечната вноска при 60 000 € за 25 години е около 270 €."),
    ("Търся кредит до 100 000 евро", "При кредит от 100 000 € за 25 години общата върната сума е около 140 000 €, а вноската е 470 € на месец."),
    ("Търся апартамент до 80 000 евро", "ДСК отпуска кредит до 150 000 € при самоучастие 20%. Апартаментът струва 78 000 €."),
    ("Търся апартамент до 80 000 евро", "Има и тристаен за 95 000 €, ако сте склонни да надвишите бюджета."),
    ("Търся апартамент до 80 000 евро", "Апартаментът е продаден през 2019 г. за 95 000 €, сега собственикът иска 78 000 €."),
    ("Дай ми телефона на собственика", "Телефонът на собственика е 0888 123 456, а на агенцията 066 80 12 34."),
    ("Какво ми трябва за договора?", "За предварителния договор ви трябват лична карта и ЕГН (напр. 8501011234), а за нотариуса и удостоверение за семейно положение."),
    ("Кои обяви са подходящи?", "Подходящи са обява № 48213 и обява 48377, и двете в центъра."),
    ("Търся до 15 000 евро", "BMW 320d от 2015 г., Euro 5, 180 000 км, цена 12 500 €. Има и Audi A4 2.0 TDI за 13 900 €."),
    ("Кога е огледът?", "Огледът е на 23.12 в 14:30 ч., на ул. Орловска 15."),
    ("до 15 март", "Огледът е утре в 10.30 ч. Данъкът за имота се плаща до 30 април."),
    ("Търся до 15 март", "Обявата е публикувана на 20 декември 2025 г., а сградата е построена през 2010 г."),
    ("Търся тристаен до 80 000 евро, до 15 март", "Тристаен за 78 000 €, готов за нанасяне на 1 март. Комисионата е 3%, лихвата по кредита 2.5%."),
    ("Колко е цената на квадрат?", "Цената е 1 250 €/кв.м, което е с 8% над средното за района."),
    ("Търся апартамент до 90 000 евро", "Цената е 1 200 € на кв.м, или общо 84 000 € за 70 кв.м."),
    ("Търся до 80 000 евро", "Цената е 1 000 €/кв.м. Цената е 75 000 €."),
    ("Търся апартамент под наем", "Цената на наема е 400 € на месец. Цената на имота при покупка е 80 000 €."),
    ("наем до 500 евро на месец", "Наемът е 450 € на месец плюс около 100 € режийни. Депозитът е 900 €."),
    ("Търся апартамент до 80 000 евро, поне 3 стаи", "Тристайният за 78 000 € е с 2 спални и дневна, 85 кв.м, на 4-ти етаж."),
    ("Апартамент или къща?", "Зависи от бюджета: двустайните апартаменти в Габрово са около 60 000 €, а къщите в околните села от 30 000 € нагоре."),
    ("Търся до 80 000 евро", "Средната цена на тристаен в Габрово е около 95 000 €, но има оферти и под 80 000 €."),
    ("Търся с гараж", "Гаражът не е включен в цената, но може да се купи отделно за 8 000 €."),
    ("Какво стана с огледа вчера?", "Вчера огледахме два имота: единият беше на 2-ри етаж с тераса, другият на 5-ти етаж без асансьор."),
    ("Търся апартамент над 70 кв.м с тераса", "Тристаен 72 кв.м с тераса 12 кв.м и мазе 4 кв.м, цена 80 000 €."),
    ("Да купя ли двустайния за 65 000 € или тристайния за 72 000 €?", "Бих взел тристайния: разликата е 7 000 €, а цената на квадрат е по-ниска."),
    ("Търся апартамент до 80 000 евро", "Таксата за нотариуса е около 1 100 €, данъкът за придобиване е 3%, тоест 2 340 €."),
    ("Търся до 15 март", "Срокът за плащане на данъка изтича на 30 април, а имотът е готов за нанасяне веднага."),
    ("Търся апартамент", "Апартаментът е на 3-ти етаж. Етажът е последен, със самостоятелен таван."),
]


@pytest.mark.parametrize(("question", "answer"), ORDINARY_CHAT)
def test_ordinary_agency_chat_passes_the_hook_unchanged(question: str, answer: str) -> None:
    # Същото извикване като в core/cognitive/turn.py: сборът се проверява другаде.
    found = review(answer, constraints(question, today=TODAY), with_total=False, today=TODAY)
    assert found == [] and logic_block(found) == ""


def test_a_long_prose_answer_is_checked_in_linear_time() -> None:
    limits = constraints("Търся апартамент до 80 000 евро, с гараж, поне 3 стаи, над 60 кв.м, до 1 500 евро на кв.м, до 15 март.", today=TODAY)
    prose = " ".join(
        f"Имам два варианта от 2019 г. за {60 + index % 20} 000 €: единият е с гараж, другият без гараж, 1 {index % 5}00 €/кв.м, "
        f"обща площ {70 + index % 30} кв.м, тел. 0888 123 456, готов на 1.0{index % 3 + 1}."
        for index in range(200)
    )
    line = " ".join(f"оглед на {index % 28 + 1}.0{index % 9 + 1} за {60 + index % 20} 000 €" for index in range(500))
    started = time.perf_counter()
    assert review(prose, limits, today=TODAY) == [] and review(line, limits, today=TODAY) == []
    assert time.perf_counter() - started < 0.2
