"""Context resolution: a short follow-up keeps the question it hangs on, for the web check, the memory and the sums."""

import pytest
from test_stage15_chat import Script, ask, web  # noqa: F401 - web е fixture
from test_stage22_calls import extra_calls

from core.cognitive.followups import continued, continued_query, continues, subject_of
from core.domain.calc_intent import calc_gate, next_sum, plain_request
from core.params import merge
from core.plain_params import plain_reading


def searched(web) -> list[str]:
    return list(dict.fromkeys(query for kind, query, _ in web if kind == "search"))


@pytest.mark.parametrize(
    ("said", "message", "whole"),
    [
        (["Колко жители има Плевен?"], "А Габрово?", "Колко жители има Габрово?"),
        (["Колко жители има Плевен?", "А Габрово?"], "А Севлиево?", "Колко жители има Севлиево?"),
        (["Колко жители има Плевен?", "А Габрово?"], "А кой е кмет там?", "кой е кмет в Габрово?"),
        (["Колко е данъкът при продажба на имот?", "А ако е наследствен?"], "А за фирма?", "Колко е данъкът при продажба на имот за фирма?"),
        (["Колко е данъкът при продажба на имот?", "Благодаря!"], "ами за гараж", "Колко е данъкът при продажба на имот за гараж"),
        # Свой въпрос, дума към Onyx и съобщение без нищо преди него остават каквито са.
        (["Колко жители има Плевен?"], "А какво мислиш?", "А какво мислиш?"),
        (["Колко жители има Плевен?"], "А ти?", "А ти?"),
        (["Колко жители има Плевен?"], "А кой е кмет на Русе?", "А кой е кмет на Русе?"),
        (["От София до Плевен колко е?"], "А как е там?", "А как е там?"),
        ([], "А за фирма?", "А за фирма?"),
    ],
)
def test_a_follow_up_becomes_a_question_of_its_own(said, message, whole) -> None:
    assert continued(message, subject_of(said)) == whole


def test_the_words_of_the_follow_up_are_never_cut_from_the_search() -> None:
    long = "Какъв е срокът за регистрация на употребявана кола от Германия в КАТ Габрово за частно лице без фактура?"
    query = continued_query("А за мотор?", long)
    assert query.endswith("за мотор") and query.startswith("Какъв е срокът") and len(query.split()) == 14
    assert continues("А за мотор?") and not continues("Мотор за 3 000 лв.") and not continues("А напиши обява за мотор")


def test_the_follow_up_is_checked_with_the_question_before_it(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, *["Ще ти кажа след проверка."] * 6)
    session = ask(client, auth_header, "Колко е данъкът при продажба на имот?")["session_id"]
    for message in ("А за фирма?", "Благодаря!", "А за гараж?"):
        ask(client, auth_header, message, session_id=session)
    assert searched(web) == [
        "Колко е данъкът при продажба на имот",
        "Колко е данъкът при продажба на имот за фирма",
        "Колко е данъкът при продажба на имот за гараж",
    ]
    assert extra_calls(script)[0] == 0


def test_a_follow_up_of_advice_or_of_a_text_starts_no_search(client, auth_header, web, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, *["Разбира се."] * 8)
    for first, *rest in (("Как да отговоря на клиент, който казва, че е скъпо?", "А за наема?"), ("Напиши ми обява за апартамент в Габрово", "А ако е с гараж?", "А цената?")):
        session = ask(client, auth_header, first)["session_id"]
        for message in rest:
            ask(client, auth_header, message, session_id=session)
    assert not web


def test_the_loan_follows_every_change_said_in_passing(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, *["Ето вноската."] * 4)
    session = ask(client, auth_header, "Каква е вноската за 80 хиляди евро кредит за 25 години на 3 процента")["session_id"]
    for message in ("ами ако са 30 години", "а ако взема 100 хиляди"):
        ask(client, auth_header, message, session_id=session)
    blocks = "\n".join(item["content"] for item in script.prompts[-1])
    assert "Месечна вноска: 421,60 €" in blocks and "размер 100 000 евро, срок 360 месеца, лихва 3 %" in blocks
    assert extra_calls(script)[0] == 0 and not web


COMMISSION = {"operation": "commission", "arguments": {"price": "85000", "commission_percent": "3", "unit": "€"}}


@pytest.mark.parametrize(
    ("message", "changed"),
    [
        ("А при 2%?", {"commission_percent": "2"}),
        ("а 2%", {"commission_percent": "2"}),
        ("А за 120 000?", {"price": "120000"}),
        ("а за 100 хиляди лева", {"price": "100000", "unit": "лв."}),
        ("А с ДДС?", {"vat_percent": "20"}),
        ("А за 2 години?", None),
        ("А 2026?", None),
        ("А струва ли си за 90 000?", None),
        ("А при 2% и 90 000?", None),
        ("Благодаря!", None),
    ],
)
def test_the_next_sum_changes_one_thing(message, changed) -> None:
    request = next_sum(COMMISSION, message)
    assert (request and request.arguments) == (changed and {**COMMISSION["arguments"], **changed})


def test_the_next_sum_of_a_loan_and_of_vat() -> None:
    loan = {"operation": "loan_payment", "arguments": {"principal": "80000", "annual_rate": "3", "months": "300", "unit": "€"}}
    assert next_sum(loan, "ами ако са 30 години").arguments["months"] == "360" and next_sum(loan, "а ако взема 100 хиляди").arguments["principal"] == "100000"
    assert next_sum(loan, "А на 90 години?") is None
    vat = {"operation": "gross_from_net", "arguments": {"net": "1200", "unit": ""}}
    assert (turned := next_sum(vat, "а без ддс")).operation == "net_from_gross" and turned.arguments["gross"] == "1200"
    assert next_sum(vat, "а с ддс") is None and next_sum({}, "А при 2%?") is None and next_sum({"operation": "expression", "arguments": {}}, "а 2%") is None


def test_a_chain_of_sums_costs_no_model_call_and_keeps_the_newest_values(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, *["Ето сметката."] * 8)
    session, totals = None, []
    for message in ("Сметни ми 3% комисиона от 85 000 евро", "А за 120 000?", "А при 2%?", "А с ДДС?", "Благодаря!", "А при 5%?"):
        body = ask(client, auth_header, message, **({"session_id": session} if session else {}))
        session = body["session_id"]
        ready = next((item["content"] for item in script.prompts[-1] if "Готова сметка" in item["content"]), "")
        totals.append(ready.partition("накрая резултата: ")[2].partition(".\n")[0].partition(": ")[2])
    # След „Благодаря!“ „А при 5%?“ вече не е ясно на какво е.
    assert totals == ["2 550,00 €", "3 600,00 €", "2 400,00 €", "2 880,00 €", "", ""] and extra_calls(script)[0] == 0 and not web


@pytest.mark.parametrize(
    ("message", "operation", "arguments"),
    [
        ("12000*1.2", "expression", {"expression": "12000*1.2"}),
        ("78 000 + 1 100 =", "expression", {"expression": "78 000 + 1 100"}),
        ("Раздели 1 200 евро на 4 души", "expression", {"expression": "1 200 / 4"}),
        ("Извади 1 100 от 80 000 евро", "expression", {"expression": "80 000 - 1 100"}),
        ("Събери 1200 и 3400 и 500", "expression", {"expression": "1200 + 3400 + 500"}),
        ("колко прави 78 000 евро + 3% комисиона", "expression", {"expression": "78 000 + 3%"}),
        ("Цената е 100 000 евро, капарото 10%, колко остава?", "expression", {"expression": "100 000 - 10%"}),
        ("Колко остава след 3% комисиона от 78 000 евро?", "expression", {"expression": "78 000 - 3%"}),
        ("колко е ддс върху 1200", "gross_from_net", {"net": "1200", "unit": ""}),
        ("Каква е вноската за 80 хиляди евро кредит за 25 години на 3 процента", "loan_payment", {"principal": "80000", "annual_rate": "3", "months": "300", "unit": "€"}),
        ("Каква комисиона плащам за 95 000 евро при 3 процента?", "commission", {"price": "95000", "commission_percent": "3", "unit": "€"}),
        ("Колко са 15% отстъпка от 85 000 евро?", "percent_of", {"percent": "15", "amount": "85000", "unit": "€"}),
    ],
)
def test_a_sum_said_the_everyday_way_is_read_without_the_model(message, operation, arguments) -> None:
    request = plain_request(message)
    assert (request.operation, request.arguments) == (operation, arguments)


def test_numbers_that_are_no_sum_open_nothing() -> None:
    for message in ("2018 - 2020", "12/14", "10-12", "0888-123-456", "14:30", "12.12.2026", "Раздели се с жена си", "Каква е комисионата при вас?", "Колко остава до края на месеца?", "Колко е 1 000 евро + 500 лв?"):
        assert calc_gate(message) == "" and plain_request(message) is None, message


def test_a_term_or_a_percent_without_a_loan_is_not_a_loan() -> None:
    for message in ("А ако го притежавам от 2 години?", "А при 2%?", "Имам 5 години опит, какво да пиша?"):
        assert not plain_reading(message, {})["topics"], message
    assert plain_reading("А за 25 години?", {"values": {"loan": {"interest_rate": 3}}, "about": "loan"})["topics"] == {"loan": {"years": 25}}


def test_rooms_said_later_keep_the_area_and_another_count_of_rooms_drops_it() -> None:
    state = {"values": {"property": {"price": 180000.0, "area_sqm": 120.0, "area_sqm_bound": "над"}}, "about": "property"}
    state = merge(state, plain_reading("Поне 4 стаи", state)["topics"], about="property")
    assert state["values"]["property"]["area_sqm"] == 120.0 and state["values"]["property"]["rooms"] == 4, "добавеното условие не маха предишното"
    state = merge(state, plain_reading("Всъщност тристаен", state)["topics"], about="property")
    assert "area_sqm" not in state["values"]["property"] and state["values"]["property"]["rooms"] == 3


def test_the_stated_price_takes_the_place_of_the_limit() -> None:
    state = {"values": {"property": {"price": 80000.0, "price_bound": "до", "currency": "EUR"}}, "about": "property"}
    now = merge(state, plain_reading("Цената е 100 000 евро, капарото 10%, колко остава?", state)["topics"], about="property")["values"]["property"]
    assert now["price"] == 100000.0 and "price_bound" not in now
    assert not plain_reading("А капарото 5 000 евро?", state)["topics"]


def test_a_new_limit_replaces_the_old_one_without_a_currency_word() -> None:
    state = {"values": {"property": {"price": 70000.0, "price_bound": "до", "currency": "EUR", "rooms": 2}}, "about": "property"}
    for message in ("До 60 хиляди", "Нека е до 60 000", "под 60 000 евро"):
        now = merge(state, plain_reading(message, state)["topics"], about="property")["values"]["property"]
        assert (now["price"], now["price_bound"], now["rooms"]) == (60000.0, "до", 2), message
    for message, key, value in (("нека е в Севлиево", "city", "Севлиево"), ("Всъщност тристаен", "rooms", 3), ("по-добре в Русе", "city", "Русе")):
        assert plain_reading(message, state)["topics"] == {"property": {key: value}}, message
    for message in ("Нека се видим в Плевен", "По-добре да отидем в Пловдив", "До 3 дни", "до 20 януари", "До 10 000 посетители"):
        assert not plain_reading(message, state)["topics"], message
