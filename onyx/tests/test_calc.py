"""The computational engine: exact arithmetic, the agency's formulas, the gate, the code that checks the model's reading, and the chat."""

import asyncio
import time
from decimal import Decimal

import pytest
from test_stage15_chat import Script, ask, events, new_agent, web  # noqa: F401 - web е fixture

from core.calc import (
    CalcError,
    after_commission,
    area_price,
    commission,
    compute,
    format_number,
    gross_from_net,
    loan_payment,
    missing,
    net_from_gross,
    parse_amount,
    percent_of,
    price_per_sqm,
    purchase_costs,
    rent_yield,
    run_calculation,
    total_interest,
    vat_amount,
)
from core.domain.calc_intent import CALC_PROMPT, MAX_CHARS, OPERATIONS, ask_block, calc_gate, calc_request, read_calc_request, ready_block
from core.domain.import_intent import import_arguments
from core.permissions import PRESETS, TOOL_META
from core.tools.registry import TOOL_SCHEMAS, ToolRegistry

# ----------------------------------------------------------------- numbers and expressions


@pytest.mark.parametrize(
    ("text", "value"),
    [
        ("78 000", "78000"),
        ("1 234,50", "1234.50"),
        ("1.234,50", "1234.50"),
        ("1,234.50", "1234.50"),
        ("18.500", "18500"),
        ("12,5", "12.5"),
        ("0.75", "0.75"),
        ("3%", "3"),
        ("78\u00a0000", "78000"),
        (26000, "26000"),
        (863.57, "863.57"),
    ],
)
def test_bulgarian_number_formats(text, value) -> None:
    assert parse_amount(text) == Decimal(value)


@pytest.mark.parametrize("text", ["", "много", "2 3", "1 23", "1,2,3", None, True, float("inf")])
def test_not_a_number(text) -> None:
    assert parse_amount(text) is None


@pytest.mark.parametrize(
    ("expression", "value"),
    [
        ("2 + 3 * 4", "14"),
        ("(2 + 3) * 4", "20"),
        ("7 / 2", "3.5"),
        ("2 ** 10", "1024"),
        ("10 % 3", "1"),
        ("-5 + 3", "-2"),
        ("0,1 + 0,2", "0.3"),
        ("78 000 * 3%", "2340"),
        ("3% * 78 000", "2340"),
        ("78 000 + 3%", "80340"),
        ("78 000 - 3%", "75660"),
        ("1 234,50 * 2", "2469"),
        ("1.234,50 + 0,5", "1235"),
        ("12 500 × 3 + 1 200", "38700"),
        ("100 : 4", "25"),
        ("2 ^ 3", "8"),
        ("3%", "0.03"),
        ("3 х 4", "12"),
        ("3х4", "12"),
    ],
)
def test_compute(expression, value) -> None:
    assert compute(expression) == Decimal(value)


def test_compute_is_exact_decimal() -> None:
    assert compute("0.1 + 0.2") == Decimal("0.3") and compute("1.10 * 3") == Decimal("3.30")


@pytest.mark.parametrize(
    ("expression", "reason"),
    [
        ("__import__('os').system('ls')", "само числа"),
        ("abs(1)", "само числа"),
        ("a + 1", "само числа"),
        ("x.y", "само числа"),
        ("[1, 2]", "неясно число|не разчитам"),
        ("1 if 1 else 2", "не разчитам"),
        ("2 ** 9999", "степента"),
        ("9 ** 64 ** 64", "степента"),
        ("1 / 0", "нула"),
        ("5 % 0", "нула"),
        ("(1 + 2", "не разчитам"),
        ("2 3", "неясно число"),
        ("", "няма израз"),
        ("1+" * 120 + "1", "твърде дълъг"),
        ("1" * 50 + " + 1", "твърде дълго"),
        ("1_000", "не разчитам израза"),
        ("0x10", "не разчитам израза"),
        ("1_000 + 1", "не разчитам израза"),
        ("10**33", "твърде голямо"),
    ],
)
def test_compute_refuses(expression, reason) -> None:
    with pytest.raises(CalcError, match=reason):
        compute(expression)


def test_format_number() -> None:
    assert format_number(Decimal("83780"), 2, "€") == "83 780,00 €"
    assert format_number(Decimal("2.5"), 1, "%") == "2,5%"
    assert format_number(Decimal("863.565"), 2) == "863,57"


# ----------------------------------------------------------------- formulas


def test_loan_annuity_by_hand() -> None:
    loan = loan_payment(26000, 12, 36)
    assert loan.total == Decimal("863.57")
    assert "Месечна вноска: 863,57 €" in loan.lines and "Платена лихва за срока: 5 088,52 €" in loan.lines
    assert total_interest(26000, 12, 36).total == Decimal("5088.52")


def test_loan_without_interest_is_the_principal_over_the_months() -> None:
    free = loan_payment(1200, 0, 12)
    assert free.total == Decimal(100) and "Платена лихва за срока: 0,00 €" in free.lines
    assert total_interest(1200, 0, 12).total == 0


def test_purchase_costs_by_hand() -> None:
    bill = purchase_costs("78 000", 3, 3, "1 100")
    assert bill.total == Decimal(83780)
    assert bill.lines == [
        "Цена на имота: 78 000,00 €",
        "Комисиона 3%: 2 340,00 €",
        "Местен данък 3%: 2 340,00 €",
        "Нотариус и вписване: 1 100,00 €",
        "Общо: 83 780,00 €",
    ]
    assert purchase_costs(120000, 2.5, 2.5, 900).total == Decimal(126900)


def test_percent_commission_vat_sqm_and_yield() -> None:
    assert percent_of(15, 78000).total == Decimal(11700)
    assert commission(78000, 3).total == Decimal(2340) and commission(78000, 3).lines[1] == "Комисиона 3%: 2 340,00 €"
    assert net_from_gross(1200).total == Decimal(1000) and "ДДС 20%: 200,00 €" in net_from_gross(1200).lines
    assert net_from_gross(1090, 9).total == Decimal(1000)
    assert gross_from_net(1000).total == Decimal(1200)
    assert price_per_sqm(78000, 65).total == Decimal(1200) and price_per_sqm(78000, 65).unit == "€/кв.м"
    assert rent_yield(78000, 400).total == Decimal("6.15") and rent_yield(78000, 400).unit == "%"
    assert price_per_sqm(78000, 65, unit="лв.").lines[0] == "Цена: 78 000,00 лв."
    assert area_price(2500, 65).total == Decimal(162500) and area_price(2500, 65).lines[-1] == "Обща цена: 162 500,00 €"
    assert vat_amount(1000).total == Decimal(200) and vat_amount(2340).lines == ["Сума без ДДС: 2 340,00 €", "ДДС 20%: 468,00 €", "С ДДС: 2 808,00 €"]
    assert after_commission(78000, 3).total == Decimal(75660) and after_commission(78000, 3).lines[-1] == "Остава: 75 660,00 €"


@pytest.mark.parametrize(
    ("call", "reason"),
    [
        (lambda: loan_payment(26000, 12, 0), "цяло число"),
        (lambda: loan_payment(26000, 12, 36.5), "цяло число"),
        (lambda: loan_payment("много", 12, 36), "число"),
        (lambda: purchase_costs(-1, 3, 3, 0), "отрицателно"),
        (lambda: price_per_sqm(78000, 0), "нула"),
        (lambda: rent_yield(0, 400), "нула"),
        (lambda: percent_of(3, 1e14), "твърде голямо"),
    ],
)
def test_bad_inputs_are_refused_in_bulgarian(call, reason) -> None:
    with pytest.raises(CalcError, match=reason):
        call()


def test_missing_names_the_inputs_in_bulgarian() -> None:
    assert missing({"price": 78000}, ("price", "commission_percent", "tax_percent", "notary_fee")) == [
        "процентът комисиона",
        "местният данък в проценти",
        "нотариалната такса (нотариус и вписване)",
    ]
    assert missing({"principal": "26 000", "annual_rate": "", "months": None}, ("principal", "annual_rate", "months")) == [
        "годишната лихва в проценти",
        "срокът в месеци",
    ]
    assert missing({"gross": 1200}, ("gross",)) == []


# ----------------------------------------------------------------- the tool


def run_tool(settings, **arguments):
    return asyncio.run(ToolRegistry(settings).run("calculate", arguments))


def test_tool_is_registered_and_allowed_by_default() -> None:
    assert TOOL_SCHEMAS["calculate"]["parameters"]["required"] == ["operation"]
    assert TOOL_META["calculate"]["risk"] == "low"
    assert all(PRESETS[preset]["calculate"] == "always_allow" for preset in ("safe", "free", "strict"))
    assert "calculate(" in ToolRegistry.tools_prompt(ToolRegistry.__new__(ToolRegistry), None)


def test_tool_runs_the_formulas_through_the_registry(settings) -> None:
    bill = run_tool(settings, operation="purchase_costs", price="78 000", commission_percent=3, tax_percent="3%", notary_fee=1100)
    assert bill["ok"] and bill["result"]["total"] == 83780.0 and bill["result"]["total_text"] == "83 780,00 €"
    assert bill["result"]["table"].startswith("- Цена на имота: 78 000,00 €\n")
    loan = run_tool(settings, operation="loan_payment", principal=26000, annual_rate=12, months=36)
    assert loan["result"]["total"] == 863.57
    assert run_tool(settings, operation="expression", expression="78 000 + 3%")["result"]["lines"] == ["78 000 + 3% = 80 340"]
    assert run_tool(settings, operation="net_from_gross", gross=1200)["result"]["total"] == 1000.0
    assert run_tool(settings, operation="rent_yield", price=78000, monthly_rent=400)["result"]["total_text"] == "6,15%"
    assert run_tool(settings, operation="percent_of", percent=3, amount=78000)["result"]["total"] == 2340.0
    assert run_tool(settings, operation="commission", price=78000, percent=3)["result"]["total"] == 2340.0
    assert run_tool(settings, operation="area_price", sqm_price=2500, area=65)["result"]["total_text"] == "162 500,00 €"
    assert run_tool(settings, operation="vat_amount", amount=1000)["result"]["total_text"] == "200,00 €"
    assert run_tool(settings, operation="after_commission", price=78000, commission_percent=3)["result"]["total_text"] == "75 660,00 €"
    # Процент плюс процент е процент, не дроб.
    assert run_tool(settings, operation="expression", expression="3,5% + 1,2%")["result"]["lines"] == ["3,5% + 1,2% = 4,7%"]
    for operation in ("area_price", "vat_amount", "after_commission"):
        assert operation in TOOL_SCHEMAS["calculate"]["parameters"]["properties"]["operation"]["enum"]


def test_tool_says_what_is_missing_or_wrong(settings) -> None:
    short = run_tool(settings, operation="loan_payment", principal=26000)
    assert not short["ok"] and short["error"] == "за сметката липсва: годишната лихва в проценти, срокът в месеци"
    unknown = run_tool(settings, operation="magic")
    assert not unknown["ok"] and "непозната сметка" in unknown["error"]
    # Към модела и през API излизат българските имена на сметките, не вътрешните ключове.
    assert "процент от сума" in unknown["error"] and "месечна вноска по кредит" in unknown["error"]
    for internal in ("percent_of", "net_from_gross", "purchase_costs", "loan_payment", "expression"):
        assert internal not in unknown["error"]
    unsafe = run_tool(settings, operation="expression", expression="__import__('os')")
    assert not unsafe["ok"] and "само числа" in unsafe["error"]
    assert run_calculation("gross_from_net", {"net": 1000})["total"] == 1200.0


# ----------------------------------------------------------------- reading the question

# ----------------------------------------------------------------- the gate

# Обикновени съобщения в агенцията: нито едно не минава портата, затова моделът не се пита и чатът е същият като преди.
QUIET = [
    # Поздрави, съвети, избор.
    "Здравей, как си?",
    "Здравейте! Как сте днес?",
    "Добро утро, днес имам 3 огледа и 2 срещи.",
    "Какво ще ме посъветваш за апартамент за 78 000 евро?",
    "Мислиш ли, че 85 000 евро е добра цена за 65 кв.м в Лозенец?",
    "Да приема ли 78 000 евро или да изчакам за 80 000?",
    "Какво мислиш за оферта 78 000 евро за този апартамент?",
    "Какво да правя с 20 000 евро спестявания?",
    "Напиши обява за апартамент 78 000 евро с 3% комисиона",
    # Описания на обяви с чиста и обща площ, няколко оферти в едно изречение.
    "Апартаментът е 65 кв.м чиста площ, 78 кв.м с общите части, на 3 етаж, цена 85 000 евро.",
    "Двустаен, 62 кв.м, тухла, 2010 г., 4 етаж от 6, 1 350 евро/кв.м, с паркомясто 10 000 евро.",
    "Имам три оферти: 78 000 евро, 80 000 евро и 85 000 евро за същия имот.",
    "Продава се апартамент 65 кв.м на 1 200 евро/кв.м в Люлин.",
    "Къщата е 180 кв.м застроена площ на парцел 600 кв.м, цена 250 000 евро.",
    "Наемът е 400 евро на месец, депозит 800 евро, договорът е за 12 месеца.",
    "Апартаментът струва 78 000 евро за 65 кв.м, 1 200 на кв.м.",
    "Паркомястото струва 10 000 евро, 12 кв.м е, 833 на кв.м.",
    "Апартаментът е 78 000 евро.",
    # Банки и ипотеки.
    "Банката ми предлага ипотека при 3,2% за 25 години, а другата при 3,5%.",
    "Кредит 100 000 евро при 4% за 20 години излиза около 606 евро на месец според банката.",
    "Одобриха ме за кредит 120 000 евро с 20% самоучастие.",
    "Какви документи трябват за ипотека 100 000 евро?",
    "Коя банка дава ипотека за 100 000 евро на 20 години?",
    # Телефони, ЕГН, номера на обяви, адреси.
    "Телефонът ми е 0888 123 456",
    "Обади се на 0888 123 456 или на +359 2 987 6543 за оглед.",
    "ЕГН на купувача е 8001011234, да го впиша ли в договора?",
    "Обява 12345 е за апартамент за 78 000 евро.",
    "Имотът на ул. Витоша 15, ет. 3, ап. 12 е 78 000 евро.",
    # Коли, дати, часове.
    "Клиентът кара BMW 320d, Euro 5, от 2015 г.",
    "Огледът е на 19.12.2026 в 14:30.",
    "Срещата с нотариуса е в 10:00, таксата беше 1 100 евро.",
    "Часът на огледа 14:30 удобен ли е?",
    # Проценти и цени на кв.м в разговор.
    "Цената падна с 5% от 80 000 на 76 000 евро.",
    "Купувачът иска отстъпка 3% от 78 000 евро, ще му я дам.",
    "Цената е 1 500 евро на кв.м в Младост според колегите.",
    # Минали събития и вече готови сметки.
    "Миналата година продадохме 12 апартамента за общо 950 000 евро.",
    "Купих на 78 000 евро и продадох на 85 000 евро преди 2 години.",
    "Ето сметката: цена 78 000 евро, комисиона 3% = 2 340 евро, общо 80 340 евро.",
    "Комисионата ни беше 3% и излезе 2 340 евро, вече е платена.",
    "Вноската излезе 430 евро при кредит 90 000 евро за 25 години.",
    "Миналата година излезе 2 340 евро комисиона при 3% и цена 78 000 евро.",
    # Отговори на Onyx, каквито ги има в разговора.
    "Апартаментът на бул. Витоша 15 е 78 000 евро за 65 кв.м, тоест 1 200 евро на кв.м.",
    "Месечната вноска по кредит 100 000 евро при 4% за 20 години е 605,98 евро.",
    "При комисиона 3% от 78 000 евро агенцията получава 2 340 евро.",
]

# Въпроси, които минават портата, но не са сметка: моделът казва „none“ и чатът отговаря както преди.
NONE = '{"operation": "none", "parameters": {}, "asked": null}'
NOT_A_SUM = [
    "Кое е по-изгодно: 3% комисиона или фиксирани 2 000 евро?",
    "Колко често се сменя лихвата по кредит за 100 000 евро?",
    "Колко време отнема кредит за 100 000 евро?",
    "Колко са офертите за имот 12345 над 70 000 евро?",
    "Колко струва огледът на апартамент №4521 за 78 000 евро?",
    "Колко време отнема прехвърляне на имот за 78 000 евро?",
    "Какво мислиш за цена 1 500 евро на кв.м в Младост?",
    "Колко е цената на кв.м в София през 2026?",
    "Купувачът иска отстъпка 3% от 78 000 евро, какво мислиш?",
    "Колко е ДДС при продажба на нов апартамент за 120 000 евро с ДДС?",
    "Апартаментът е 78 000 евро с 3% комисиона?",
    "Цената 78 000 евро с ДДС ли е?",
    "Каква е комисионата ви за имот за 78 000 евро?",
    "Колко общо продадохме миналата година, 12 имота за 950 000 евро?",
    "Колко е средно на апартамент при 12 апартамента за 950 000 евро общо?",
    "Трябва ли ми ДДС регистрация при оборот 50 000 лв?",
    "Каква е лихвата за кредит 100 000 евро?",
]


def test_the_gate_stays_shut_for_everyday_agency_talk() -> None:
    assert len(QUIET) >= 40
    for message in QUIET:
        assert calc_gate(message) == "", message


@pytest.mark.parametrize(
    "message",
    [
        "Колко ще ми струва общо апартамент за 78 000 евро с 3% комисиона, 3% данък и 1 100 нотариус?",
        "Каква е вноската за кредит 26 000 евро при 12% за 36 месеца?",
        "Сметни ми 3% от 78 000",
        "Изчисли 12 500 * 3 + 1 200",
        "Колко е 1 000 евро с ДДС?",
        "Колко излиза на кв.м апартамент за 78 000 евро с площ 65 кв.м?",
        "Каква е доходността на имот за 78 000 евро при наем 400 евро?",
    ],
)
def test_the_gate_opens_for_a_question_about_a_sum(message) -> None:
    assert calc_gate(message) == " ".join(message.split())


def test_the_gate_needs_a_digit_a_sum_word_and_a_question_or_an_order() -> None:
    assert calc_gate("Колко е комисионата?") == ""  # без число
    assert calc_gate("Защо 78 000 евро?") == ""  # без дума за сметка
    assert calc_gate("Комисионата е 3% от 78 000 евро.") == ""  # без въпрос и без заповед
    assert calc_gate("") == "" and calc_gate("   ") == ""


def test_a_long_pasted_message_passes_the_gate_code_fast() -> None:
    """50 KB пастнат текст: портата чете само началото и решава под 0,2 s, каквото и да има вътре."""
    pasted = ("цена 1 000 евро и комисиона 3%, колко струва общо? " * 1000)[:50_000]
    assert len(pasted) == 50_000
    started = time.perf_counter()
    head = calc_gate(pasted)
    assert time.perf_counter() - started < 0.2 and head and len(head) <= MAX_CHARS
    quiet = ("апартамент 3 стаи, 65 кв.м, тухла, 2010 г. " * 2000)[:50_000] + " колко общо?"
    started = time.perf_counter()
    assert calc_gate(quiet) == "" and time.perf_counter() - started < 0.2
    # И проверката на числата върху същия материал е бърза.
    started = time.perf_counter()
    asked = calc_request({"operation": "percent_of", "parameters": {"percent": 3, "amount": 1000}}, head)
    assert asked is not None and time.perf_counter() - started < 0.2


# ----------------------------------------------------------------- the code checks the model's JSON

PURCHASE = "Колко ще ми струва общо апартамент за 78 000 евро с 3% комисиона, 3% данък и 1 100 нотариус?"


def test_a_good_json_becomes_a_request_and_the_code_does_the_sum() -> None:
    asked = calc_request(
        {"operation": "purchase_costs", "parameters": {"price": "78 000", "commission_percent": 3, "tax_percent": 3.0, "notary_fee": "1100", "currency": "EUR"}, "asked": "общо"},
        PURCHASE,
    )
    assert asked.operation == "purchase_costs" and asked.missing == [] and asked.asked == "общо"
    assert asked.arguments == {"price": "78000", "commission_percent": "3", "tax_percent": "3", "notary_fee": "1100", "unit": "€"}
    assert run_calculation(asked.operation, asked.arguments)["total_text"] == "83 780,00 €"


@pytest.mark.parametrize(
    ("text", "values"),
    [
        ("Колко е 3% от 80 000 евро?", {"percent": 3, "amount": 80000}),
        ("Колко е 3% от 80000 евро?", {"percent": 3, "amount": "80 000"}),
        ("Колко е 3% от 80.000 евро?", {"percent": "3", "amount": 80000}),
        ("Колко е 3% от 80 хил. евро?", {"percent": 3, "amount": 80000}),
        ("Колко е 3% от 26к евро?", {"percent": 3, "amount": 26000}),
        ("Колко е 3,5% от 1 234,50 лв?", {"percent": 3.5, "amount": 1234.5}),
    ],
)
def test_numbers_are_grounded_in_all_bulgarian_forms(text, values) -> None:
    asked = calc_request({"operation": "percent_of", "parameters": values}, text)
    assert asked is not None and asked.missing == [], text
    assert Decimal(asked.arguments["amount"]) == Decimal(str(values["amount"]).replace(" ", "")) and Decimal(asked.arguments["percent"]) == Decimal(str(values["percent"]))


def test_an_invented_number_drops_the_whole_request() -> None:
    """Число, което го няма в текста, е халюцинация: нищо не се смята и чатът не пита за него."""
    assert calc_request({"operation": "percent_of", "parameters": {"percent": 15, "amount": 87000}}, "Колко е 15% от 78 000 евро?") is None
    assert calc_request({"operation": "loan_payment", "parameters": {"principal": 100000, "annual_rate": 4, "months": 240}}, "Каква е вноската за 100 000 евро при 4% за 20 години?") is None
    # Измислен ред до годините, които са в текста: редът пада, годините стигат.
    asked = calc_request({"operation": "loan_payment", "parameters": {"principal": 100000, "annual_rate": 4, "years": 20, "months": 240}}, "Каква е вноската за 100 000 евро при 4% за 20 години?")
    assert asked.missing == [] and asked.arguments["months"] == "240"


def test_null_means_ask_not_guess() -> None:
    asked = calc_request({"operation": "loan_payment", "parameters": {"principal": 26000, "annual_rate": None, "years": None, "months": None}}, "Каква е вноската за кредит 26 000 евро?")
    assert asked.operation == "loan_payment" and asked.missing == ["годишната лихва в проценти", "срокът в месеци"]
    block = ask_block(asked)
    assert "липсва: годишната лихва в проценти, срокът в месеци" in block and "26 000" in block and "не давай ориентировъчно" in block


@pytest.mark.parametrize(
    "parsed",
    [
        None,
        "не е JSON",
        {},
        {"operation": "none", "parameters": {}},
        {"operation": "vat_amount", "parameters": {"amount": 1000}},
        {"operation": 42, "parameters": {}},
        {"operation": "percent_of"},
        {"operation": "percent_of", "parameters": [15, 78000]},
        {"operation": "percent_of", "parameters": {"percent": {"value": 15}, "amount": [78000]}},
        {"operation": "percent_of", "parameters": {"percent": True, "amount": 78000}},
        {"operation": "expression", "parameters": {"expression": 78000}},
        {"operation": "expression", "parameters": {"expression": "__import__('os')"}},
        {"operation": "expression", "parameters": {"expression": "78 000"}},
        {"operation": "expression", "parameters": {"expression": "78 000 * 3"}},
        {"operation": "expression", "parameters": {"expression": "14:30 + 1:30"}},
        {"operation": "expression", "parameters": {"expression": "19/12/2026"}},
    ],
)
def test_invalid_or_empty_json_changes_nothing(parsed) -> None:
    assert calc_request(parsed, "Колко е 15% от 78 000 евро? Срещата е в 14:30 на 19/12/2026, 1:30 след това.") is None


def test_expression_is_taken_only_as_the_person_wrote_it() -> None:
    text = "Колко е 12 500 * 3 + 1 200?"
    asked = calc_request({"operation": "expression", "parameters": {"expression": "12 500 * 3 + 1 200"}}, text)
    assert asked.operation == "expression" and asked.missing == [] and run_calculation("expression", asked.arguments)["total_text"] == "38 700"
    # Преписан с други числа или със степен, която я няма в текста: нищо.
    assert calc_request({"operation": "expression", "parameters": {"expression": "12500 * 3 + 1200 + 7"}}, text) is None
    assert calc_request({"operation": "expression", "parameters": {"expression": "3 х 4"}}, "Колко прави 3 х 4?").arguments == {"expression": "3 х 4"}


def test_years_become_months_in_code() -> None:
    asked = calc_request({"operation": "total_interest", "parameters": {"principal": 26000, "annual_rate": 12, "years": 3}}, "Колко лихва ще платя общо за кредит 26 000 при 12% за 3 години?")
    assert asked.arguments["months"] == "36" and run_calculation(asked.operation, asked.arguments)["total_text"] == "5 088,52 €"


def test_unit_comes_from_the_text_not_from_the_model_alone() -> None:
    euro = "Колко е 15% от 78 000 евро, в лева?"
    assert calc_request({"operation": "percent_of", "parameters": {"percent": 15, "amount": 78000, "currency": "EUR"}}, euro).arguments["unit"] == "€"
    assert calc_request({"operation": "percent_of", "parameters": {"percent": 15, "amount": 78000}}, euro).arguments["unit"] == "€"
    assert calc_request({"operation": "percent_of", "parameters": {"percent": 15, "amount": 78000, "currency": "USD"}}, euro).arguments["unit"] == "€"
    leva = "Каква ще е вноската за 100 000 лв за 20 години без лихва?"
    assert calc_request({"operation": "loan_payment", "parameters": {"principal": 100000, "annual_rate": 0, "years": 20}}, leva).arguments["unit"] == "лв."
    assert calc_request({"operation": "percent_of", "parameters": {"percent": 3, "amount": 12000, "currency": "BGN"}}, "Колко е 3% от 12 000 евро или 23 000 лв?").arguments["unit"] == "лв."


def test_only_known_parameters_reach_the_formula() -> None:
    asked = calc_request({"operation": "commission", "parameters": {"price": 78000, "commission_percent": 3, "unit": "ignored", "extra": 9, "operation": "x"}}, "Каква е комисионата 3% при цена 78 000 евро?")
    assert asked.arguments == {"price": "78000", "commission_percent": "3", "unit": "€"}
    assert run_calculation(asked.operation, asked.arguments)["total_text"] == "2 340,00 €"


def test_the_material_is_small_and_the_prompt_asks_for_json_only() -> None:
    assert CALC_PROMPT.startswith("Ти разчиташ въпрос за сметка в агенция за имоти и отговаряш само с JSON.")
    assert len(CALC_PROMPT) < 1000 and "null" in CALC_PROMPT and "none" in CALC_PROMPT and "Не предполагай" in CALC_PROMPT
    for operation in OPERATIONS:
        assert operation in CALC_PROMPT


def test_ready_block_tells_the_model_not_to_redo_the_sum() -> None:
    block = ready_block(run_calculation("purchase_costs", {"price": 78000, "commission_percent": 3, "tax_percent": 3, "notary_fee": 1100}))
    assert block.startswith("Готова сметка") and "не я преизчислявай" in block and "- Общо: 83 780,00 €" in block


def test_import_questions_keep_their_own_calculator() -> None:
    message = "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?"
    assert import_arguments(message)
    assert import_arguments(PURCHASE) is None


def test_reading_never_raises(monkeypatch) -> None:
    class Broken:
        async def chat(self, messages, model=None, stream=False):
            raise RuntimeError("Ollama е спрян")

    assert asyncio.run(read_calc_request(Broken(), PURCHASE)) is None
    assert asyncio.run(read_calc_request(Broken(), "Здравей, как си?")) is None

    class Slow:
        async def chat(self, messages, model=None, stream=False):
            await asyncio.sleep(5)
            return NONE

    monkeypatch.setattr("core.domain.calc_intent.READ_SECONDS", 0.01)
    assert asyncio.run(read_calc_request(Slow(), PURCHASE)) is None


def test_previous_message_gives_the_values_for_a_follow_up() -> None:
    class Reader:
        def __init__(self) -> None:
            self.seen: list[str] = []

        async def chat(self, messages, model=None, stream=False):
            self.seen.append("\n".join(item["content"] for item in messages))
            return '{"operation": "loan_payment", "parameters": {"principal": 100000, "annual_rate": 3.5, "years": 20}}'

    reader = Reader()
    asked = asyncio.run(read_calc_request(reader, "А при 3,5%?", previous="Каква е вноската за кредит 100 000 евро при 4% за 20 години?"))
    assert asked.missing == [] and asked.arguments["annual_rate"] == "3.5" and asked.arguments["months"] == "240"
    assert "Предишно съобщение:" in reader.seen[0] and "Сегашно съобщение: А при 3,5%?" in reader.seen[0]
    assert len(reader.seen[0]) < len(CALC_PROMPT) + 400


# ----------------------------------------------------------------- through the chat


def blob(messages) -> str:
    return "\n".join(item["content"] for item in messages)


def test_purchase_question_runs_the_tool_and_the_prompt_holds_the_lines(client, auth_header, monkeypatch) -> None:
    script = Script(
        client.app.state.llm,
        monkeypatch,
        '{"operation": "purchase_costs", "parameters": {"price": "78 000", "commission_percent": 3, "tax_percent": 3, "notary_fee": 1100, "currency": "EUR"}, "asked": "общо при покупка"}',
        "Ето сметката, ред по ред.",
    )
    body = ask(client, auth_header, PURCHASE)
    assert body["tools_used"] == ["calculate"] and body["reply"] == "Ето сметката, ред по ред."
    assert len(script.prompts) == 2, "една допълнителна заявка към модела: четенето на числата"
    reading, answer = blob(script.prompts[0]), blob(script.prompts[1])
    # Четенето получава само указанието и съобщението: без системния промпт, инструментите и спомените.
    assert reading.startswith("Ти разчиташ въпрос за сметка") and PURCHASE in reading
    assert "TOOL_CALL" not in reading and "Вътрешни инструменти" not in reading and len(reading) < len(CALC_PROMPT) + len(PURCHASE) + 50
    assert "Готова сметка" in answer and "не я преизчислявай" in answer
    for line in ("Цена на имота: 78 000,00 €", "Комисиона 3%: 2 340,00 €", "Местен данък 3%: 2 340,00 €", "Нотариус и вписване: 1 100,00 €", "Общо: 83 780,00 €"):
        assert line in answer


def test_loan_question_without_the_rate_makes_the_model_ask(client, auth_header, monkeypatch) -> None:
    script = Script(
        client.app.state.llm,
        monkeypatch,
        '{"operation": "loan_payment", "parameters": {"principal": 26000, "annual_rate": null, "years": null, "months": null}, "asked": "вноската"}',
        "Каква е годишната лихва и за колко месеца е кредитът?",
    )
    body = ask(client, auth_header, "Каква е вноската за кредит 26 000 евро?")
    assert body["tools_used"] == [] and body["reply"].startswith("Каква е годишната лихва")
    prompt = blob(script.prompts[1])
    assert "липсва: годишната лихва в проценти, срокът в месеци" in prompt and "Не смятай с предположени стойности" in prompt


def test_open_calculation_does_not_stop_the_research(client, auth_header, web, monkeypatch) -> None:
    """„при лихвата в момента“: моделът пита за лихвата, но проверката за сегашната лихва все пак тръгва."""
    script = Script(
        client.app.state.llm,
        monkeypatch,
        '{"operation": "loan_payment", "parameters": {"principal": 26000, "annual_rate": null, "months": null}}',
        "Каква е лихвата и срокът на кредита?",
    )
    body = ask(client, auth_header, "Каква е вноската за кредит 26 000 евро при лихвата в момента?")
    assert body["tools_used"] == [] and body["reply"].startswith("Каква е лихвата")
    assert any(kind == "search" for kind, _query, _agent in web), "проучването не бива да се пропуска заради отворената сметка"
    assert "липсва: годишната лихва в проценти, срокът в месеци" in blob(script.prompts[-1])


@pytest.mark.parametrize(
    ("message", "json_answer", "lines"),
    [
        ("Колко е 2 500 евро на кв.м за 65 кв.м?", '{"operation": "area_price", "parameters": {"sqm_price": 2500, "area": 65}}', ["Обща цена: 162 500,00 €"]),
        ("Колко е 1 000 евро с ДДС?", '{"operation": "gross_from_net", "parameters": {"net": 1000, "vat_percent": null}}', ["Без ДДС: 1 000,00 €", "С ДДС: 1 200,00 €"]),
        ("Колко е 1 200 евро без ДДС?", '{"operation": "net_from_gross", "parameters": {"gross": 1200}}', ["Без ДДС: 1 000,00 €"]),
        ("Колко е 12 500 * 3 + 1 200?", '{"operation": "expression", "parameters": {"expression": "12 500 * 3 + 1 200"}}', ["12 500 * 3 + 1 200 = 38 700"]),
        ("Колко лихва ще платя общо за кредит 26 000 при 12% за 3 години?", '{"operation": "total_interest", "parameters": {"principal": 26000, "annual_rate": 12, "years": 3}}', ["Платена лихва за срока: 5 088,52 €"]),
        ("Каква е доходността на имот за 78 000 евро при наем 400 евро?", '{"operation": "rent_yield", "parameters": {"price": 78000, "monthly_rent": 400}}', ["6,15%"]),
    ],
)
def test_the_ready_lines_reach_the_model(client, auth_header, monkeypatch, message, json_answer, lines) -> None:
    script = Script(client.app.state.llm, monkeypatch, json_answer, "Ето.")
    body = ask(client, auth_header, message)
    assert body["tools_used"] == ["calculate"] and body["reply"] == "Ето." and len(script.prompts) == 2
    prompt = blob(script.prompts[1])
    assert "Готова сметка" in prompt
    for line in lines:
        assert line in prompt, message


@pytest.mark.parametrize("message", NOT_A_SUM)
def test_questions_that_are_not_a_sum_are_answered_as_before(client, auth_header, monkeypatch, message) -> None:
    script = Script(client.app.state.llm, monkeypatch, NONE, "Добре.")
    body = ask(client, auth_header, message)
    assert body["tools_used"] == [] and body["reply"] == "Добре."
    assert len(script.prompts) == 2, "портата се отваря, моделът казва „none“"
    prompt = blob(script.prompts[1])
    assert "Готова сметка (" not in prompt and "иска сметка" not in prompt


@pytest.mark.parametrize("message", QUIET[::6])
def test_everyday_talk_reaches_the_model_untouched_without_an_extra_call(client, auth_header, monkeypatch, message) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Добре.")
    body = ask(client, auth_header, message)
    assert body["tools_used"] == [] and body["reply"] == "Добре."
    assert len(script.prompts) == 1, "затворена порта: нито една допълнителна заявка към модела"
    prompt = blob(script.prompts[0])
    assert "Готова сметка (" not in prompt and "иска сметка" not in prompt and "Ти разчиташ въпрос за сметка" not in prompt


@pytest.mark.parametrize(
    "json_answer",
    [
        "Не разбирам въпроса.",
        '{"operation": "percent_of", "parameters": {"percent": 15, "amount": 87000}}',
        '{"operation": "percent_of", "parameters": [15, 78000]}',
        '{"operation": ["percent_of"], "parameters": {"percent": 15, "amount": 78000}}',
        '{"operation": "expression", "parameters": {"expression": "__import__(\'os\').system(\'ls\')"}}',
        "",
        "{",
    ],
)
def test_a_bad_reading_changes_nothing_and_no_error_reaches_the_person(client, auth_header, monkeypatch, json_answer) -> None:
    script = Script(client.app.state.llm, monkeypatch, json_answer, "Петнайсет процента от 78 000 са 11 700 евро.")
    body = ask(client, auth_header, "Колко е 15% от 78 000 евро?")
    assert body["tools_used"] == [] and body["reply"] == "Петнайсет процента от 78 000 са 11 700 евро."
    assert "error" not in body
    prompt = blob(script.prompts[-1])
    assert "Готова сметка" not in prompt and "иска сметка" not in prompt


def test_silent_answer_falls_back_to_the_table(client, auth_header, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, '{"operation": "loan_payment", "parameters": {"principal": 26000, "annual_rate": 12, "months": 36}}', "")
    body = ask(client, auth_header, "Каква е вноската за кредит 26 000 евро при 12% за 36 месеца?")
    assert body["tools_used"] == ["calculate"] and "- Месечна вноска: 863,57 €" in body["reply"]


def test_agent_without_the_tool_gets_no_ready_sum_and_no_extra_call(client, auth_header, monkeypatch) -> None:
    agent = new_agent(client, auth_header, "Тих", allowed_tools=["translate_text"])
    script = Script(client.app.state.llm, monkeypatch, "Нямам как да сметна точно.")
    body = ask(client, auth_header, "Колко е 15% от 78 000?", agent_id=agent)
    assert body["tools_used"] == [] and len(script.prompts) == 1
    assert "Готова сметка" not in blob(script.prompts[0])


def test_the_status_says_it_counts_only_when_there_is_a_sum(client, auth_header, monkeypatch) -> None:
    """„Смятам“ се показва едва след готова сметка; отказ на инструмента („2 ** 100“) не го показва."""
    Script(client.app.state.llm, monkeypatch, '{"operation": "expression", "parameters": {"expression": "2 ** 100"}}', "Това е много голямо число.")
    rows = events(client, auth_header, "Колко е 2 ** 100?")
    assert {"status": "Смятам"} not in rows and not any(row.get("error") for row in rows)
    Script(client.app.state.llm, monkeypatch, '{"operation": "percent_of", "parameters": {"percent": 15, "amount": 78000}}', "11 700 евро.")
    rows = events(client, auth_header, "Колко е 15% от 78 000?")
    assert {"status": "Смятам"} in rows and any("calculate" in str(row.get("tools_used")) for row in rows)


# ----------------------------------------------------------------- the last review, finding by finding


def test_vat_direction_comes_from_the_reading_and_the_code_only_computes(client, auth_header, monkeypatch) -> None:
    """„Колко е 1 000 евро с ДДС?“ даваше 833,33 € (обърната формула). Сега посоката е прочетена, кодът само смята."""
    for message, json_answer, total in (
        ("Колко е 1 000 евро с ДДС?", '{"operation": "gross_from_net", "parameters": {"net": 1000}}', "С ДДС: 1 200,00 €"),
        ("Колко е 1 200 евро без ДДС?", '{"operation": "net_from_gross", "parameters": {"gross": 1200}}', "Без ДДС: 1 000,00 €"),
        ("Колко става 1 000 евро с ДДС?", '{"operation": "gross_from_net", "parameters": {"net": 1000}}', "С ДДС: 1 200,00 €"),
        ("Колко става с ДДС 1 000 евро?", '{"operation": "gross_from_net", "parameters": {"net": 1000}}', "С ДДС: 1 200,00 €"),
    ):
        script = Script(client.app.state.llm, monkeypatch, json_answer, "Ето.")
        body = ask(client, auth_header, message)
        assert body["tools_used"] == ["calculate"], message
        prompt = blob(script.prompts[1])
        assert total in prompt and "833,33" not in prompt and "1 440,00" not in prompt, message


def test_a_listing_with_a_unit_price_is_not_multiplied_into_millions(client, auth_header, monkeypatch) -> None:
    """„78 000 евро за 65 кв.м, 1 200 на кв.м“ даваше 5 070 000 €. Описанието не минава портата; въпросът взима 1 200 за цената на кв.м."""
    for statement in ("Апартаментът струва 78 000 евро за 65 кв.м, 1 200 на кв.м.", "Паркомястото струва 10 000 евро, 12 кв.м е, 833 на кв.м."):
        assert calc_gate(statement) == ""
    question = "Колко струва апартаментът: 78 000 евро за 65 кв.м, 1 200 на кв.м?"
    script = Script(client.app.state.llm, monkeypatch, '{"operation": "area_price", "parameters": {"sqm_price": 1200, "area": 65}}', "Ето.")
    body = ask(client, auth_header, question)
    assert body["tools_used"] == ["calculate"]
    prompt = blob(script.prompts[1])
    assert "Обща цена: 78 000,00 €" in prompt and "5 070 000" not in prompt


def test_statements_in_the_past_tense_do_not_fire_the_gate() -> None:
    """„струва“, „излиза“ и „излезе“ отваряха сметка за обикновен доклад; без „?“ портата остава затворена."""
    for statement in (
        "Комисионата ни беше 3% и излезе 2 340 евро, вече е платена.",
        "Вноската излезе 430 евро при кредит 90 000 евро за 25 години.",
        "Миналата година излезе 2 340 евро комисиона при 3% и цена 78 000 евро.",
    ):
        assert calc_gate(statement) == "", statement


def test_counting_properties_is_not_a_purchase_bill(client, auth_header, monkeypatch) -> None:
    """„Колко общо продадохме миналата година, 12 имота за 950 000 евро?“ караше модела да пита за комисиона, данък и нотариус."""
    for message in (
        "Колко общо продадохме миналата година, 12 имота за 950 000 евро?",
        "Колко е средно на апартамент при 12 апартамента за 950 000 евро общо?",
        "Колко общо струват 3 апартамента за 78 000 евро?",
    ):
        script = Script(client.app.state.llm, monkeypatch, NONE, "Добре.")
        body = ask(client, auth_header, message)
        assert body["tools_used"] == [] and "иска сметка" not in blob(script.prompts[1]), message


def test_an_alternative_with_or_is_asked_about_not_resolved_silently() -> None:
    """„за 20 или 25 години“: null за срока, чатът пита кой от двата; нищо не се избира тихо."""
    asked = calc_request(
        {"operation": "loan_payment", "parameters": {"principal": 100000, "annual_rate": 3.5, "years": None}},
        "Колко е вноската за 100 000 евро при 3,5% за 20 или 25 години?",
    )
    assert asked.missing == ["срокът в месеци"] and "500,62" not in ask_block(asked)
    asked = calc_request({"operation": "percent_of", "parameters": {"percent": 15, "amount": None}}, "Колко е 15% от 78 000 евро или от 85 000?")
    assert asked.missing == ["сумата"]
    asked = calc_request({"operation": "rent_yield", "parameters": {"price": 78000, "monthly_rent": None}}, "Каква е доходността на имот за 78 000 евро при наем 400 евро или 450 евро?")
    assert asked.missing == ["месечният наем"] and "цената" not in asked.missing


def test_a_clock_time_is_never_divided() -> None:
    """„14:30 + 1:30“ даваше 0,5, „10:00 - 8:30“ – делене на нула. Час в израза го спира в кода."""
    for message, expression in (("Колко е 14:30 + 1:30?", "14:30 + 1:30"), ("Колко е 10:00 - 8:30?", "10:00 - 8:30")):
        assert calc_request({"operation": "expression", "parameters": {"expression": expression}}, message) is None, message
    # „3:2“ и „100:4“ остават делене.
    assert calc_request({"operation": "expression", "parameters": {"expression": "100:4"}}, "Колко е 100:4?").arguments["expression"] == "100:4"


def test_the_unit_is_the_one_of_the_amount_taken() -> None:
    """„15% от 78 000 евро, в лева?“ показваше 11 700,00 лв.: валутата идва от текста до сумата, не от коя да е дума."""
    asked = calc_request({"operation": "percent_of", "parameters": {"percent": 15, "amount": 78000, "currency": "EUR"}}, "Колко е 15% от 78 000 евро, в лева?")
    assert run_calculation(asked.operation, asked.arguments)["total_text"] == "11 700,00 €"
    asked = calc_request({"operation": "percent_of", "parameters": {"percent": 3, "amount": 12000, "currency": "EUR"}}, "Колко е 3% от 12 000 евро или 23 000 лв?")
    assert "12 000,00 €" in run_calculation(asked.operation, asked.arguments)["table"]


def test_a_result_too_long_for_the_context_is_a_bulgarian_refusal() -> None:
    """10**33 изхвърляше сурова decimal.InvalidOperation при закръглянето; сега е CalcError с причина."""
    for expression in ("10**33", "10**64", "10**15 * 10**20", "10**28"):
        with pytest.raises(CalcError, match="твърде голямо"):
            run_calculation("expression", {"expression": expression})
    assert run_calculation("expression", {"expression": "10**27"})["total_text"] == "1 000 000 000 000 000 000 000 000 000"
