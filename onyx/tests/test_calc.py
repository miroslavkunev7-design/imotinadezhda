"""The computational engine: exact arithmetic, the agency's formulas, the inputs still missing, and the chat trigger."""

import asyncio
import time
from decimal import Decimal

import pytest
from test_stage15_chat import Script, ask, new_agent, web  # noqa: F401 - web е fixture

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
from core.domain.calc_intent import MAX_CHARS, ask_block, calc_request, ready_block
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


def test_purchase_question_is_read_whole() -> None:
    asked = calc_request("Колко ще ми струва общо апартамент за 78 000 евро с 3% комисиона, 3% данък и 1 100 нотариус?")
    assert asked.operation == "purchase_costs" and asked.missing == []
    assert asked.arguments == {"price": "78000", "commission_percent": "3", "tax_percent": "3", "notary_fee": "1100", "unit": "€"}


@pytest.mark.parametrize(
    ("message", "operation", "expected"),
    [
        ("Каква е вноската за кредит 26 000 евро при 12% за 36 месеца?", "loan_payment", {"principal": "26000", "annual_rate": "12", "months": "36"}),
        ("Каква ще е вноската за 100 000 лв за 20 години без лихва?", "loan_payment", {"principal": "100000", "annual_rate": "0", "months": "240", "unit": "лв."}),
        ("Колко лихва ще платя общо за кредит 26 000 при 12% за 3 години?", "total_interest", {"principal": "26000", "months": "36"}),
        ("Колко е 15% от 78 000?", "percent_of", {"percent": "15", "amount": "78000"}),
        ("Каква е комисионата 3% при цена 78 000 евро?", "commission", {"price": "78000", "commission_percent": "3"}),
        ("Колко излиза на кв.м апартамент за 78 000 евро с площ 65 кв.м?", "price_per_sqm", {"price": "78000", "area": "65"}),
        ("Каква е доходността на апартамент за 78 000 евро при наем 400 евро?", "rent_yield", {"price": "78000", "monthly_rent": "400"}),
        ("Колко е без ДДС 1 200 евро с ДДС?", "net_from_gross", {"gross": "1200"}),
        ("Колко става с ДДС 1 000 евро?", "gross_from_net", {"net": "1000"}),
        ("Колко става с ДДС 1 000 евро без ДДС?", "gross_from_net", {"net": "1000"}),
        ("Цената е 1 000 евро без ДДС, колко е с ДДС?", "gross_from_net", {"net": "1000"}),
        ("Колко прави 3 х 4?", "expression", {"expression": "3 х 4"}),
        ("Колко е 15% от 500?", "percent_of", {"percent": "15", "amount": "500"}),
        ("Каква е вноската за ипотека 150 000 евро с 20% самоучастие при 3,5% за 30 години?", "loan_payment", {"principal": "150000", "annual_rate": "3.5", "months": "360"}),
        ("Каква е вноската за кредит 100 000 евро при 4% и 1% такса за 20 години?", "loan_payment", {"principal": "100000", "annual_rate": "4", "months": "240"}),
        ("Колко е 12 500 * 3 + 1 200?", "expression", {"expression": "12 500 * 3 + 1 200"}),
        ("Какъв е данъкът при покупка за 120 000 евро при 2,5% данък, 2,5% комисиона и 900 евро нотариус?", "purchase_costs", {"price": "120000", "tax_percent": "2.5", "commission_percent": "2.5", "notary_fee": "900"}),
        # Единична цена по площ е общата цена, не дял от нея.
        ("Колко е 2 500 евро на кв.м за 65 кв.м?", "area_price", {"sqm_price": "2500", "area": "65"}),
        ("Колко струват 50 кв.м при 1 200 евро на кв.м?", "area_price", {"sqm_price": "1200", "area": "50"}),
        ("Колко е 50 кв.м по 1 200 евро?", "area_price", {"sqm_price": "1200", "area": "50"}),
        ("Колко ще ми струва общо ремонтът на апартамент 65 кв.м при 300 евро на кв.м?", "area_price", {"sqm_price": "300", "area": "65"}),
        # Пита се самият ДДС, остатъкът след комисиона или процентът ДДС от сума.
        ("Колко е ДДС върху 1 000 евро?", "vat_amount", {"amount": "1000"}),
        ("Колко е ДДС-то върху комисиона 2 340 евро?", "vat_amount", {"amount": "2340"}),
        ("Колко е 20% ДДС от 1 000 евро?", "vat_amount", {"amount": "1000", "vat_percent": "20"}),
        ("Продавам апартамент за 78 000 евро, колко ще получа след 3% комисиона?", "after_commission", {"price": "78000", "commission_percent": "3"}),
        # Изрази: степен с „**“, проценти, число с „к“ за хиляди, цена със запетая след нея.
        ("Колко е 2 ** 100?", "expression", {"expression": "2 ** 100"}),
        ("Колко е 3,5% + 1,2%?", "expression", {"expression": "3,5% + 1,2%"}),
        ("Колко е 3% от 26к евро?", "percent_of", {"percent": "3", "amount": "26000"}),
        ("Колко е 3% от 26k?", "percent_of", {"percent": "3", "amount": "26000"}),
        ("Колко е цената на кв.м при цена 78 000, площ 65 кв.м?", "price_per_sqm", {"price": "78000", "area": "65"}),
    ],
)
def test_calculation_questions_are_understood(message, operation, expected) -> None:
    asked = calc_request(message)
    assert asked is not None and asked.operation == operation and asked.missing == []
    assert {key: asked.arguments[key] for key in expected} == expected


def test_missing_inputs_are_asked_for_not_guessed() -> None:
    asked = calc_request("Каква е вноската за кредит 26 000 евро?")
    assert asked.operation == "loan_payment" and asked.missing == ["годишната лихва в проценти", "срокът в месеци"]
    block = ask_block(asked)
    assert "липсва: годишната лихва в проценти, срокът в месеци" in block and "26 000" in block and "не давай ориентировъчно" in block
    whole = calc_request("Колко ще ми струва общо апартамент за 78 000 евро?")
    assert whole.operation == "purchase_costs" and len(whole.missing) == 3


def test_unit_price_is_the_whole_price_not_a_share() -> None:
    """„2 500 евро на кв.м за 65 кв.м“ е 162 500 €, не 38,46 €/кв.м; „50 кв.м при 1 200 евро на кв.м“ е 60 000 €, не 24,00 €/кв.м."""
    expected = {
        "Колко е 2 500 евро на кв.м за 65 кв.м?": "162 500,00 €",
        "Колко струват 50 кв.м при 1 200 евро на кв.м?": "60 000,00 €",
        "Колко е 50 кв.м по 1 200 евро?": "60 000,00 €",
        "Колко ще ми струва общо ремонтът на апартамент 65 кв.м при 300 евро на кв.м?": "19 500,00 €",
    }
    for message, total in expected.items():
        asked = calc_request(message)
        assert asked.operation == "area_price" and asked.missing == [], message
        result = run_calculation(asked.operation, asked.arguments)
        assert result["total_text"] == total and "38,46" not in result["table"] and "24,00" not in result["table"]
    # „на кв.м по 78 000 евро“: „по“ казва цената на имота, не единичната; нищо не се предполага.
    assert calc_request("Колко излиза на кв.м по 78 000 евро за 65 кв.м?") is None
    # Само „65 кв.м“ описва имота: без фразата „на кв.м“ няма таблица с €/кв.м.
    assert calc_request("Колко струва апартамент 65 кв.м за 78 000 евро?") is None


def test_the_figure_asked_for_is_the_total() -> None:
    """„ДДС върху 1 000 евро“ е 200, „ще получа след 3% комисиона“ е 75 660, „20% ДДС от 1 000 евро“ е 200."""
    expected = {
        "Колко е ДДС върху 1 000 евро?": ("200,00 €", "ДДС 20%: 200,00 €"),
        "Колко е ДДС-то върху комисиона 2 340 евро?": ("468,00 €", "ДДС 20%: 468,00 €"),
        "Продавам апартамент за 78 000 евро, колко ще получа след 3% комисиона?": ("75 660,00 €", "Остава: 75 660,00 €"),
        "Колко е 20% ДДС от 1 000 евро?": ("200,00 €", "ДДС 20%: 200,00 €"),
        "Колко е 3,5% + 1,2%?": ("4,7%", "3,5% + 1,2% = 4,7%"),
    }
    for message, (total, line) in expected.items():
        asked = calc_request(message)
        assert asked is not None and asked.missing == [], message
        result = run_calculation(asked.operation, asked.arguments)
        assert result["total_text"] == total and line in result["table"], message
    # „2 ** 100“ се разпознава като израз; степента е твърде голяма за инструмента, затова той отказва, не лъже.
    assert calc_request("Колко е 2 ** 100?").operation == "expression"
    with pytest.raises(CalcError, match="степента"):
        run_calculation("expression", {"expression": "2 ** 100"})
    assert compute("2 ** 10") == Decimal(1024)


def test_second_price_is_not_taken_as_the_price() -> None:
    """„78 000 евро … а съседният е 85 000 евро“: с две цени и без етикет не се избира нито една, чатът пита."""
    asked = calc_request("Колко излиза на кв.м апартамент за 78 000 евро с площ 65 кв.м, а съседният е 85 000 евро?")
    assert asked.operation == "price_per_sqm" and asked.arguments["price"] is None and asked.missing == ["цената"]
    assert "1 307,69" not in ask_block(asked) and "85 000" not in ask_block(asked)
    # Въпрос „ли“ не е сметка, колкото и числа да има в него.
    assert calc_request("Съседът продаде за 85 000 евро, а аз искам 78 000 евро за 65 кв.м. Реалистично ли е?") is None


def test_simple_sums_are_not_a_purchase_bill() -> None:
    """„3 апартамента по 78 000“ и „500 евро наем и 100 евро такси“ не искат комисиона, данък и нотариус: остават за модела."""
    for message in ("Колко излиза общо: 3 апартамента по 78 000 евро?", "Колко общо са 500 евро наем и 100 евро такси?"):
        assert calc_request(message) is None, message
    asked = calc_request("Колко ще ми струва общо ремонтът на апартамент 65 кв.м при 300 евро на кв.м?")
    assert asked.operation != "purchase_costs" and asked.arguments.get("price") != "300"
    # Общите разходи остават за имот с една цена или с назовани части.
    assert calc_request("Колко ще ми струва общо апартамент за 78 000 евро?").operation == "purchase_costs"
    assert calc_request("Колко ще ми струва общо апартамент за 78 000 евро и гараж за 15 000 евро?") is None


def test_expression_edge_cases_stay_quiet() -> None:
    """Дата не е делене, „100% сигурно“ не е лихва, „19/12/2026“ не е 0,000782."""
    assert calc_request("Колко е 19/12/2026?") is None
    assert calc_request("Колко е 100% сигурно, че ще взема кредит 50 000 евро?") is None
    asked = calc_request("Каква е вноската за кредит 50 000 евро при 100% за 10 години?")
    assert asked.arguments["annual_rate"] is None and asked.missing == ["годишната лихва в проценти"]


def test_a_price_split_by_the_length_cap_is_not_read_wrong() -> None:
    """Цена, която пресича границата от 1 500 знака, не се чете наполовина („78000“ -> „7800“)."""
    for price in ("78000 евро", "78 000 евро"):
        for cut in range(MAX_CHARS - 6, MAX_CHARS + 1):
            prefix = "Колко ще ми струва общо апартамент "
            prefix += "в центъра " * (cut // 10)
            prefix = prefix[: cut - 1] + " "
            assert len(prefix) == cut
            asked = calc_request(prefix + price)
            assert asked is None or asked.arguments.get("price") in (None, "78000"), (price, cut)
    # Пример от прегледа: 1 499 знака и после „78 000 евро“.
    prefix = ("Колко ще ми струва общо апартамент " + "в центъра " * 200)[: MAX_CHARS - 2] + " "
    asked = calc_request(prefix + "78 000 евро")
    assert asked is None or asked.arguments.get("price") in (None, "78000")


@pytest.mark.parametrize(
    "message",
    [
        "Здравей, как си?",
        "Напиши обява за апартамент 78 000 евро с 3% комисиона",
        # Въпрос „да/не“, избор, банки, съвет или условията на самата агенция не са сметка.
        "Цената 78 000 евро с ДДС ли е?",
        "Каква е комисионата ви за имот за 78 000 евро?",
        "Коя банка дава ипотека за 100 000 евро на 20 години?",
        "Здравейте, искам кредит за 100 000 евро, какво ме съветвате?",
        "Какво мислиш за оферта 78 000 евро за този апартамент?",
        "Какво да правя с 20 000 евро спестявания?",
        "Кое е по-добре: 78 000 евро сега или 80 000 евро след месец?",
        "Коя оферта препоръчваш: 78 000 или 85 000 евро?",
        "Какви са вашите такси при продажба за 78 000 евро?",
        # Само „?“ не е въпрос за сметка.
        "Апартаментът е 78 000 евро с 3% комисиона?",
        "Каква е лихвата за кредит 100 000 евро?",
        "Апартаментът е 78 000 евро.",
        "Телефонът ми е 0888 123 456",
        "Имам 3 деца и 2 котки, колко общо?",
        "Какво мислиш за кредитите?",
        "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?",
        # Число без мерна единица, брой, година или адрес не е сума за смятане.
        "Кои са 3-те най-добри банки за ипотечен кредит?",
        "Какви документи трябват за кредит през 2026?",
        "Колко е цената на кв.м в София през 2026?",
        "Колко струва общо имотът на ул. Витоша 15?",
        "Каква е средната лихва по ипотеките в момента, около 3%?",
        # ДДС като правило, не като сметка.
        "Трябва ли ми ДДС регистрация при оборот 50 000 лв?",
        "Какво е ДДС номер 123456789?",
        # Час, не делене.
        "Колко е 12:30?",
    ],
)
def test_other_talk_is_not_a_calculation(message) -> None:
    assert calc_request(message) is None


def test_floor_and_room_counts_are_not_the_price() -> None:
    """„апартамент на 3 етаж“ и „с 2 стаи“ не казват цената: тя е паричната стойност."""
    whole = calc_request("Колко ще струва общо апартамент на 3 етаж за 78 000 евро с 3% комисиона, 3% данък и 1 100 нотариус?")
    assert whole.operation == "purchase_costs" and whole.missing == []
    assert whole.arguments == {"price": "78000", "commission_percent": "3", "tax_percent": "3", "notary_fee": "1100", "unit": "€"}
    assert run_calculation(whole.operation, whole.arguments)["total_text"] == "83 780,00 €"
    rent = calc_request("Каква е доходността на апартамент с 2 стаи за 78 000 евро при наем 400?")
    assert rent.operation == "rent_yield" and rent.missing == []
    assert rent.arguments["price"] == "78000" and rent.arguments["monthly_rent"] == "400"
    assert run_calculation(rent.operation, rent.arguments)["total_text"] == "6,15%"
    sqm = calc_request("Колко излиза на кв.м апартамент с 2 стаи за 78 000?")
    assert sqm.operation == "price_per_sqm" and sqm.arguments["price"] == "78000" and sqm.arguments["area"] is None
    assert sqm.missing == ["площта в кв.м"]


@pytest.mark.parametrize(
    "message",
    [
        # Поздрави и съвети.
        "Здравейте! Как сте днес?",
        "Добро утро, днес имам 3 огледа и 2 срещи.",
        "Какво ще ме посъветваш за апартамент за 78 000 евро?",
        "Мислиш ли, че 85 000 евро е добра цена за 65 кв.м в Лозенец?",
        "Да приема ли 78 000 евро или да изчакам за 80 000?",
        "Кое е по-изгодно: 3% комисиона или фиксирани 2 000 евро?",
        # Описания на обяви с чиста и обща площ, няколко оферти в едно изречение.
        "Апартаментът е 65 кв.м чиста площ, 78 кв.м с общите части, на 3 етаж, цена 85 000 евро.",
        "Двустаен, 62 кв.м, тухла, 2010 г., 4 етаж от 6, 1 350 евро/кв.м, с паркомясто 10 000 евро.",
        "Имам три оферти: 78 000 евро, 80 000 евро и 85 000 евро за същия имот.",
        "Продава се апартамент 65 кв.м на 1 200 евро/кв.м в Люлин.",
        "Къщата е 180 кв.м застроена площ на парцел 600 кв.м, цена 250 000 евро.",
        "Наемът е 400 евро на месец, депозит 800 евро, договорът е за 12 месеца.",
        # Банки и ипотеки.
        "Банката ми предлага ипотека при 3,2% за 25 години, а другата при 3,5%.",
        "Кредит 100 000 евро при 4% за 20 години излиза около 606 евро на месец според банката.",
        "Одобриха ме за кредит 120 000 евро с 20% самоучастие.",
        "Колко често се сменя лихвата по кредит за 100 000 евро?",
        "Колко време отнема кредит за 100 000 евро?",
        "Какви документи трябват за ипотека 100 000 евро?",
        # Телефони, ЕГН, номера на обяви, адреси.
        "Обади се на 0888 123 456 или на +359 2 987 6543 за оглед.",
        "ЕГН на купувача е 8001011234, да го впиша ли в договора?",
        "Обява 12345 е за апартамент за 78 000 евро.",
        "Колко са офертите за имот 12345 над 70 000 евро?",
        "Имотът на ул. Витоша 15, ет. 3, ап. 12 е 78 000 евро.",
        "Колко струва огледът на апартамент №4521 за 78 000 евро?",
        # Коли, дати, часове.
        "Клиентът кара BMW 320d, Euro 5, от 2015 г.",
        "Огледът е на 19.12.2026 в 14:30.",
        "Срещата с нотариуса е в 10:00, таксата беше 1 100 евро.",
        "Колко време отнема прехвърляне на имот за 78 000 евро?",
        # Проценти и цени на кв.м в разговор.
        "Цената падна с 5% от 80 000 на 76 000 евро.",
        "Какво мислиш за цена 1 500 евро на кв.м в Младост?",
        "Колко е цената на кв.м в София през 2026?",
        "Купувачът иска отстъпка 3% от 78 000 евро, какво мислиш?",
        # Минали събития и вече готови сметки.
        "Миналата година продадохме 12 апартамента за общо 950 000 евро.",
        "Купих на 78 000 евро и продадох на 85 000 евро преди 2 години.",
        "Ето сметката: цена 78 000 евро, комисиона 3% = 2 340 евро, общо 80 340 евро.",
        "Колко е ДДС при продажба на нов апартамент за 120 000 евро с ДДС?",
        # Отговори на Onyx, каквито ги има в разговора.
        "Апартаментът на бул. Витоша 15 е 78 000 евро за 65 кв.м, тоест 1 200 евро на кв.м.",
        "Месечната вноска по кредит 100 000 евро при 4% за 20 години е 605,98 евро.",
        "При комисиона 3% от 78 000 евро агенцията получава 2 340 евро.",
    ],
)
def test_everyday_agency_talk_is_left_alone(message) -> None:
    """Onyx предпочита мълчание пред фалшива тревога: обикновен разговор с числа не пуска сметка и не кара модела да пита."""
    assert calc_request(message) is None


def test_two_unlabelled_percents_leave_the_rate_to_ask_for() -> None:
    asked = calc_request("Каква е вноската за кредит 100 000 евро при 4% или 5% за 20 години?")
    assert asked.operation == "loan_payment" and asked.arguments["annual_rate"] is None
    assert asked.missing == ["годишната лихва в проценти"]


def test_long_message_is_read_in_linear_time() -> None:
    """Пастната обява или дълъг текст не бива да бавят отговора: само началото се чете, с един проход."""
    pasted = "апартамент 3 " * 2000 + "общо колко?"
    assert len(pasted) == 26_011
    started = time.perf_counter()
    calc_request(pasted)
    assert time.perf_counter() - started < 0.2
    dense = "цена 1 000 евро и комисиона 3% " * 1500 + "колко струва общо?"
    started = time.perf_counter()
    calc_request(dense)
    assert time.perf_counter() - started < 0.2
    # Гъсти проценти, цени на кв.м и „по“ в 100 000 знака: пак под 0,2 s.
    huge = "колко е 2 500 евро на кв.м за 65 кв.м по 1 200 евро с 20% ДДС и 3% комисиона, " * 1300
    assert len(huge) > 100_000
    started = time.perf_counter()
    calc_request(huge)
    assert time.perf_counter() - started < 0.2


def test_import_questions_keep_their_own_calculator() -> None:
    message = "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?"
    assert import_arguments(message) and calc_request(message) is None
    assert import_arguments("Колко ще ми струва общо апартамент за 78 000 евро с 3% комисиона, 3% данък и 1 100 нотариус?") is None


def test_ready_block_tells_the_model_not_to_redo_the_sum() -> None:
    block = ready_block(run_calculation("purchase_costs", {"price": 78000, "commission_percent": 3, "tax_percent": 3, "notary_fee": 1100}))
    assert block.startswith("Готова сметка") and "не я преизчислявай" in block and "- Общо: 83 780,00 €" in block


# ----------------------------------------------------------------- through the chat


def test_purchase_question_runs_the_tool_and_the_prompt_holds_the_lines(client, auth_header, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Ето сметката, ред по ред.")
    body = ask(client, auth_header, "Колко ще ми струва общо апартамент за 78 000 евро с 3% комисиона, 3% данък и 1 100 нотариус?")
    assert body["tools_used"] == ["calculate"] and body["reply"] == "Ето сметката, ред по ред."
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "Готова сметка" in prompt and "не я преизчислявай" in prompt
    for line in ("Цена на имота: 78 000,00 €", "Комисиона 3%: 2 340,00 €", "Местен данък 3%: 2 340,00 €", "Нотариус и вписване: 1 100,00 €", "Общо: 83 780,00 €"):
        assert line in prompt
    assert len(script.prompts) == 1


def test_loan_question_without_the_rate_makes_the_model_ask(client, auth_header, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Каква е годишната лихва и за колко месеца е кредитът?")
    body = ask(client, auth_header, "Каква е вноската за кредит 26 000 евро?")
    assert body["tools_used"] == [] and body["reply"].startswith("Каква е годишната лихва")
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "липсва: годишната лихва в проценти, срокът в месеци" in prompt and "Не смятай с предположени стойности" in prompt


def test_open_calculation_does_not_stop_the_research(client, auth_header, web, monkeypatch) -> None:
    """„при лихвата в момента“: моделът пита за лихвата, но проверката за сегашната лихва все пак тръгва."""
    script = Script(client.app.state.llm, monkeypatch, "Каква е лихвата и срокът на кредита?")
    body = ask(client, auth_header, "Каква е вноската за кредит 26 000 евро при лихвата в момента?")
    assert body["tools_used"] == [] and body["reply"].startswith("Каква е лихвата")
    assert any(kind == "search" for kind, _query, _agent in web), "проучването не бива да се пропуска заради отворената сметка"
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "липсва: годишната лихва в проценти, срокът в месеци" in prompt and "Не смятай с предположени стойности" in prompt


def test_unit_price_question_gets_the_whole_price_in_the_chat(client, auth_header, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Общата цена е 162 500 евро.")
    body = ask(client, auth_header, "Колко е 2 500 евро на кв.м за 65 кв.м?")
    assert body["tools_used"] == ["calculate"]
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "Готова сметка" in prompt and "Обща цена: 162 500,00 €" in prompt and "38,46" not in prompt


def test_yes_no_question_with_a_sum_is_answered_normally(client, auth_header, monkeypatch) -> None:
    """„Цената 78 000 евро с ДДС ли е?“ не получава таблица с ДДС и не кара модела да пита за нищо."""
    script = Script(client.app.state.llm, monkeypatch, "Не, цената е без ДДС.")
    body = ask(client, auth_header, "Цената 78 000 евро с ДДС ли е?")
    assert body["tools_used"] == [] and body["reply"] == "Не, цената е без ДДС."
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "Готова сметка (" not in prompt and "иска сметка" not in prompt and "Без ДДС: 65 000" not in prompt


def test_everyday_talk_reaches_the_model_untouched(client, auth_header, monkeypatch) -> None:
    for message in (
        "Каква е комисионата ви за имот за 78 000 евро?",
        "Коя банка дава ипотека за 100 000 евро на 20 години?",
        "Апартаментът е 65 кв.м чиста площ, 78 кв.м с общите части, цена 85 000 евро.",
        "Колко излиза общо: 3 апартамента по 78 000 евро?",
    ):
        script = Script(client.app.state.llm, monkeypatch, "Добре.")
        body = ask(client, auth_header, message)
        assert body["tools_used"] == [], message
        prompt = "\n".join(item["content"] for item in script.prompts[0])
        assert "Готова сметка (" not in prompt and "иска сметка" not in prompt, message


def test_silent_answer_falls_back_to_the_table(client, auth_header, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, "")
    body = ask(client, auth_header, "Каква е вноската за кредит 26 000 евро при 12% за 36 месеца?")
    assert body["tools_used"] == ["calculate"] and "- Месечна вноска: 863,57 €" in body["reply"]


def test_agent_without_the_tool_gets_no_ready_sum(client, auth_header, monkeypatch) -> None:
    agent = new_agent(client, auth_header, "Тих", allowed_tools=["translate_text"])
    script = Script(client.app.state.llm, monkeypatch, "Нямам как да сметна точно.")
    body = ask(client, auth_header, "Колко е 15% от 78 000?", agent_id=agent)
    assert body["tools_used"] == []
    assert "Готова сметка" not in "\n".join(item["content"] for item in script.prompts[0])
