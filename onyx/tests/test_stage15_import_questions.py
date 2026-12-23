"""Questions about importing a car: what is counted, what is left alone, and what the advert already says."""

import asyncio
from datetime import datetime, timezone

import pytest

from core.car_import import calculate_turnkey_import
from core.domain.auto_import import analyze_listing, merge_computer_listing
from core.domain.fx import SNAPSHOT, to_decimal
from core.domain.import_intent import import_arguments, listing_facts
from core.domain.property_auctions import auction_status, extract_auction
from core.tools.registry import ToolRegistry


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("Внос на кола от Copart за 12,500.00 USD", {"origin": "usa", "price": 12500.0, "currency": "USD", "platform": "copart"}),
        ("Внос на кола от Германия за 12.500,00 евро", {"origin": "germany", "price": 12500.0, "currency": "EUR"}),
        ("Искам да внеса кола от Швейцария за 20 000 CHF", {"origin": "ch", "price": 20000.0, "currency": "CHF"}),
        ("Внос на BMW с щети за 5000 долара от Copart, корабът е 1500 долара", {"price": 5000.0, "shipping": 1500.0, "cost_currencies": {"shipping": "USD"}}),
        ("Колко ще ми излезе катастрофирала кола с щети от САЩ за 5000 долара", {"origin": "usa", "price": 5000.0}),
        ("Сметни внос на Голф от Германия за 10 000 евро, ремонтът ще е 2 хиляди евро", {"price": 10000.0, "repair": 2000.0}),
        ("Внос на Голф от Германия за 10 000 евро, ремонт 3 000 лева", {"repair": 3000.0, "cost_currencies": {"repair": "BGN"}}),
        ("Внос на Голф от Германия за 10 000 евро и 3000 евро за ремонт", {"price": 10000.0, "repair": 3000.0}),
        ("Колко ще ми излезе нова BMW X5 от Германия за 80 000 евро", {"new_vehicle": True}),
        ("Внос на кола от Германия за 30 000 евро. Не е нова кола, на 3 години е", {"new_vehicle": False, "vehicle_age_years": 3}),
        ("Внос на кола от Белгия за 9500 евро през Нова година", {"origin": "eu", "new_vehicle": False}),
        ("Внос на кола от Германия за 20 000 евро на фирма", {"buyer": "company"}),
        ("Внос на кола от Германия за 20 000 евро, купувам я от фирма", {"buyer": "private"}),
        ("Внос на кола от Германия за 20 000 евро, не съм фирма", {"buyer": "private"}),
        ("Фирмата ми внася кола от Германия за 20 000 евро по режим на маржа, сметни крайната цена", {"buyer": "company", "margin_scheme": True}),
        ("Колко ще излезе американска кола от Германия за 20 000 евро", {"origin": "germany"}),
        ("Колко ще излезе кола от Канада, Copart, за 20 000 канадски долара", {"origin": "canada", "currency": "CAD"}),
        ("Колко ще ми струва кола от Германия за 20 000 евро?", {"origin": "germany", "price": 20000.0}),
        ("Колко мито и ДДС ще платя за кола от Швейцария за 20 000 франка?", {"origin": "ch", "currency": "CHF"}),
        ("Колко ще ми излезе Форд Мустанг от САЩ за 12 000 щатски долара", {"currency": "USD", "price": 12000.0}),
        ("Колко ще ми излезе BMW 320d евро 6 от Германия за 18 000 евро", {"price": 18000.0}),
        ("Колко ще струва Рено Меган от Франция за 5000 евро", {"origin": "eu", "price": 5000.0}),
        ("Колко ще ми излезе Тойота от Япония за 1,5 милиона йени", {"origin": "japan", "price": 1500000.0, "currency": "JPY"}),
        ("Колко ще ми излезе Kia от Корея с кораб за 15 000 долара, дизел, 85 000 км", {"price": 15000.0, "fuel": "diesel", "mileage_km": 85000.0}),
        ("Имам 30 000 лв. Колко ще ми излезе кола от САЩ за 12 000 $?", {"price": 12000.0, "currency": "USD"}),
    ],
)
def test_what_the_person_said_reaches_the_calculator(message, expected):
    arguments = import_arguments(message)
    assert arguments is not None
    assert {key: arguments.get(key) for key in expected} == expected


@pytest.mark.parametrize(
    "message",
    [
        "Продавам BMW 320d, внос от Германия, за 15 900 евро. Напиши ми обява за mobile.bg.",
        "Излизам с колата за Германия и имам 500 евро, стигат ли за бензин?",
        "Колко излиза смяната на двигателя на БМВ-то, което внесох от Германия? Искат 1500 евро.",
        "Наеха ме в Германия за 3000 евро заплата, ще карам бус",
        "Карам Голф от Германия, който купих за 5000 евро. Какво масло да сложа?",
        "Излизаме с колата до Италия, имаме 800 евро бюджет. Какво да видим?",
        "Застраховката на колата ми излезе 300 евро в Австрия, нормално ли е?",
        "Как се внася кола от Германия?",
        "Имам 10 000 евро, каква кола мога да внеса от Германия?",
    ],
)
def test_other_car_talk_is_left_to_the_answer(message):
    assert import_arguments(message) is None


@pytest.mark.parametrize("proof", ["без декларация за произход", "нямам декларация за произход", "нямам EUR.1", "без EUR.1"])
def test_missing_proof_of_origin_never_removes_the_duty(proof):
    arguments = import_arguments(f"Внос на Hyundai от Корея за 15 000 долара, {proof}")
    assert "fta" not in arguments and "eur1" not in arguments
    assert import_arguments("Внос на Hyundai от Корея за 15 000 долара с декларация за произход")["fta"] is True


def run_calculator(settings, **arguments):
    return asyncio.run(ToolRegistry(settings).run("calculate_car_import", arguments))


def test_calculator_reads_text_values_and_foreign_costs(settings):
    used = run_calculator(settings, origin="germany", price="20 000", new_vehicle="false")
    assert used["ok"] and used["result"]["new_vehicle"] is False and used["result"]["vat"] == 0.0
    assert run_calculator(settings, origin="korea", price=15000, fta="false")["result"]["duty"] > 0
    levs = run_calculator(settings, origin="germany", price=10000, repair=1955.83, cost_currencies={"repair": "BGN"})
    assert levs["result"]["repair"] == 1000.0
    for price in ("много", 1e26, -5):
        failed = run_calculator(settings, origin="germany", price=price)
        assert not failed["ok"] and "число" in failed["error"]
    with pytest.raises(ValueError, match="твърде голяма"):
        to_decimal(1e26)


ADVERT = {
    "ok": True, "url": "https://suchen.mobile.de/fahrzeuge/details.html?id=1234567", "source": "mobile.de", "price": 49900.0,
    "currency": "EUR", "country": "DE", "origin": "eu", "condition": "Neufahrzeug", "mileage": 10,
}


def test_bulgarian_vat_is_charged_on_the_net_price():
    shown = merge_computer_listing({**ADVERT, "price_net": 41933.0}, rates=SNAPSHOT)["turnkey"]
    assert (shown["price"], shown["vat"]) == (41933.0, 8386.6)
    assert "нетната цена от обявата" in shown["warnings"][0]
    derived = merge_computer_listing({**ADVERT, "vat_note": "MwSt. ausweisbar"}, rates=SNAPSHOT)["turnkey"]
    assert derived["price"] == 41932.77 and "трябва да се потвърди" in derived["warnings"][0]
    unknown = merge_computer_listing(ADVERT, rates=SNAPSHOT)["turnkey"]
    assert unknown["price"] == 49900.0 and "сметнат два пъти" in unknown["warnings"][0]
    used = {**ADVERT, "condition": "Gebrauchtfahrzeug", "mileage": 60000, "first_registration": "2021-05", "price_net": 41933.0}
    assert merge_computer_listing(used, rates=SNAPSHOT)["turnkey"]["price"] == 49900.0


def test_a_link_keeps_what_the_person_said_about_the_purchase():
    facts = listing_facts("Купувам на фирма, ремонтът ще е 1955,83 лв. Колко ще ми излезе https://suchen.mobile.de/x?id=1234567")
    assert facts == {"buyer": "company", "costs": {"repair": (1955.83, "BGN")}}
    html = (
        "<html><head><title>BMW X3</title></head><body><h1>BMW X3 xDrive 20d</h1><div>49.900 € (Brutto)</div>"
        "<div>41.933 € (Netto), 19,00 % MwSt.</div><div>Erstzulassung</div><div>05/2021</div>"
        "<div>Kilometerstand</div><div>60.000 km</div></body></html>"
    )
    row = analyze_listing(ADVERT["url"], html, rates=SNAPSHOT, stated=facts)
    assert (row["price"], row["price_net"], row["buyer"]) == (49900.0, 41933.0, "company")
    assert (row["turnkey"]["vat"], row["turnkey"]["repair"]) == (8386.6, 1000.0)
    assert listing_facts("Виж https://suchen.mobile.de/x?id=1234567&price=3000eur") == {}


def test_guessed_insurance_marks_the_duty_as_a_guess():
    result = calculate_turnkey_import("korea", 10000, shipping=2500, port=700, broker=180, rates=SNAPSHOT)
    marks = {line["key"]: line["estimate"] for line in result["breakdown"]}
    assert marks["insurance"] and marks["cif"] and marks["duty"] and marks["vat"]
    known = calculate_turnkey_import("korea", 10000, shipping=2500, insurance=100, port=700, broker=180, rates=SNAPSHOT)
    assert not any(line["estimate"] for line in known["breakdown"] if line["key"] in {"insurance", "cif", "duty", "vat"})


@pytest.mark.parametrize(
    ("text", "deposit"),
    [
        ("Депозит за участие в размер на 10 % от началната тръжна цена. Цена на тръжната документация 50 евро.", 12000.0),
        ("Депозит 10% - стъпка на наддаване 1200 евро.", 12000.0),
        ("Депозит: 9 500 евро. Такса за оглед 20 евро", 9500.0),
        ("Депозит 10 % - 12 000 евро, внася се по сметка", 12000.0),
    ],
)
def test_deposit_is_not_taken_from_another_amount(text, deposit):
    page = f"<html><body><h1>Търг за продажба на имот</h1><p>Начална тръжна цена 120 000 евро. {text}</p></body></html>"
    row = extract_auction("https://obshtina.example.bg/targ", page)
    assert (row["start_price"], row["deposit"]) == (120000.0, deposit)


@pytest.mark.parametrize("period", ["10.01.2027-10.02.2027", "10.01.2027 г.-10.02.2027 г.", "от 10.01.2027 до 10.02.2027", "10.01.2027 – 10.02.2027"])
def test_sale_period_is_read_with_and_without_spaces(period):
    page = f"<html><body><h1>Търг за продажба на имот</h1><p>Начална цена 90 000 евро. Срок: {period}</p></body></html>"
    row = extract_auction("https://obshtina.example.bg/targ", page)
    assert (row["starts_at"], row["ends_at"]) == ("10.01.2027", "10.02.2027")


def test_a_deadline_ends_at_midnight_in_bulgaria():
    before = datetime(2027, 2, 10, 21, 59, tzinfo=timezone.utc)
    after = datetime(2027, 2, 10, 22, 1, tzinfo=timezone.utc)
    assert auction_status("10.01.2027", "10.02.2027", before) == "текуща"
    assert auction_status("10.01.2027", "10.02.2027", after) == "приключила"


@pytest.mark.parametrize(
    "message",
    [
        "Каква е вноската за кредит 100 000 евро при 4%? Колко е митото за кола от САЩ?",
        "Колко е митото за кола от САЩ? Имам кредит от 20 000 евро.",
        "Колко е митото за кола от САЩ? Апартаментът ми струва 90 000 евро.",
        "Колко е митото за кола от САЩ? Колко е 3% комисиона от 85 000 евро?",
        "Колко е митото за кола от САЩ? Колко е ДДС върху 1 200 евро?",
        "Искам да внеса кола от САЩ, наемът ми е 400 евро, колко ще излезе?",
    ],
)
def test_the_sum_of_a_loan_or_a_flat_is_never_the_price_of_the_car(message) -> None:
    assert import_arguments(message) is None


def test_a_loan_for_the_car_leaves_its_price() -> None:
    for message in ("Колко е 20% от 3 000 евро и колко излиза кола от САЩ за 12 000 $?", "Искам кредит за кола от САЩ за 12 000 $, колко ще ми излезе вносът?", "Колко ще излезе кола от САЩ за 12 000 $ с кредит от 10 000 евро?"):
        found = import_arguments(message)
        assert found and (found["price"], found["currency"]) == (12000.0, "USD"), message
