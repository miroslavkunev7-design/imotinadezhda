"""The computational engine: exact arithmetic, the agency's formulas, the inputs still missing, and the chat trigger."""

import asyncio
import time
from decimal import Decimal

import pytest
from test_stage15_chat import Script, ask, new_agent, web  # noqa: F401 - web е fixture

from core.calc import (
    CalcError,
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
)
from core.domain.calc_intent import ask_block, calc_request, ready_block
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


@pytest.mark.parametrize(
    "message",
    [
        "Здравей, как си?",
        "Напиши обява за апартамент 78 000 евро с 3% комисиона",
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
