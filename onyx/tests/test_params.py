"""Parameters of a conversation: a regex gate, one model reading as JSON, strict checks in code, the import recomputed."""

import asyncio
import json
import time
from datetime import date
from pathlib import Path
from uuid import UUID, uuid4

import pytest

from core.params import (
    MATERIAL_LIMIT,
    PARAMS_PROMPT,
    bg_day,
    direct_import,
    format_number,
    gate,
    grounded_numbers,
    import_fields,
    import_request,
    material,
    merge,
    params_prompt,
    read_parameters,
    remember_import,
    validate,
)
from tests.test_stage15_chat import Script, ask

TODAY = date(2026, 12, 22)
QUESTION = "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?"
NOTHING = '{"about":"other","changed":{},"not_a_parameter":[]}'
FIRST_LINE = "Ти четеш параметри от едно съобщение в разговор за имоти, коли и кредити."


def car_state() -> dict:
    """A conversation in which the import of the BMW was already computed."""
    state = merge(None, {})
    remember_import(state, direct_import(QUESTION))
    return state


def car(**changed) -> str:
    return json.dumps({"about": "car", "changed": changed, "not_a_parameter": []}, ensure_ascii=False)


def runs(fake_db) -> list[tuple]:
    return [(row["arguments"]["origin"], row["arguments"]["price"], row["arguments"]["currency"]) for row in fake_db.tool_audit if row["tool_name"] == "calculate_car_import"]


def last_prompt(script: Script) -> str:
    return "\n".join(item["content"] for item in script.prompts[-1])


# ------------------------------------------------------------------ the gate

# Обикновен разговор в агенцията: поздрави, съвети, обяви с чиста и обща площ, няколко оферти в едно изречение, банка
# и ипотека, телефони, ЕГН, номера на обяви, модели коли, Евро 5, дати, часове, проценти, цени на квадрат, минали
# сделки, избори с „или“, минали разходи. Нито едно от тях не променя параметрите и не пуска калкулатора.
EVERYDAY_CHAT = (
    "Здравей! Как мога да помогна днес?",
    "Добро утро, имаш ли време за оглед утре в 10:30?",
    "Съветвам те да изчакаш до пролетта, пазарът ще се успокои.",
    "Ето какво предлагам: оглед в сряда от 17:00, после кафе да обсъдим.",
    "Препоръчвам ти да заложиш 10% буфер за нотариус и такси.",
    "Разбира се! Ще ти пратя 3 оферти до 18:00.",
    "Апартаментът е 85 кв.м чиста площ, 98 кв.м обща, на 3-ти етаж.",
    "Двустаен 64 кв.м, 5-ти етаж от 6, с асансьор.",
    "Тристаен в Люлин за 120 000 евро, двустаен в Младост за 95 000 евро и гарсониера в Дружба за 60 000.",
    "Паркомясто 12 000 евро, мазе 3 000 евро.",
    "Банката дава до 80% финансиране при 2,9% лихва за 25 години.",
    "Банката иска 20% самоучастие и доход над 2500 лв.",
    "Кредит 100 000 евро за 20 години при 3,2% лихва, вноска 565 евро на месец.",
    "Кредитът е 150 000 евро за 30 години.",
    "Обади се на 0888 123 456 или на 02 987 6543.",
    "Пиши му на viber 0899 55 66 77 или на имейл.",
    "ЕГН 7503124567, тел. 0877123456",
    "Виж обява №2345678 и оферта 554433.",
    "Обявата с номер 1234567 е свалена вчера.",
    "Караше BMW 320d, преди това Mercedes E220 и Audi A180.",
    "Колата е Euro 5, дизел, 2.0 TDI.",
    "Дизелът е на Евро 5, това влияе ли?",
    "Колата е на евро 6",
    "Срещата е на 15.01.2027 в 14:00 ч.",
    "Да уговорим огледа за 16:30 в петък, 20.02.2026.",
    "Огледът е утре в 10:30 или в 15:00.",
    "Офертата е валидна до 31.12.2026 г.",
    "Пазарът падна с 5% през март, после се вдигна с 3%.",
    "Нотариусът взима 1,5% такса, агенцията 3% комисион.",
    "Цените в района са 1 800 евро на кв.м, миналата година бяха 1 650.",
    "Съседът продаде на 2 300 евро/кв.м.",
    "Миналата седмица подписахме за 240 000 евро, сега чакаме банката.",
    "Купихме я за 8 500 евро от Италия миналата година.",
    "Продадохме 25 имота през 2025 г.",
    "В 2024 продадохме 40 имота, в 2025 - 55.",
    "Той е роден през 1985 г. в Русе.",
    "Сградата е от 1998 г., санирана през 2015 г.",
    "Фирмата е от 2015 г.",
    "Клиентът избира между Германия или Швейцария.",
    "Купувачът е от Варна, продавачът живее в Германия.",
    "Тристаен или четиристаен, не е решил още.",
    "До 15 март или до края на април?",
    "Между 24 и 36 месеца, зависи от банката.",
    "Офисът е на ул. Раковски 120, вх. Б, ет. 3, ап. 12.",
    "Имаме 350 клиенти в базата и 120 активни обяви.",
    "Да, 350 000 души живеят там, пазарът е активен.",
    "Мерси, 1000 поздрави!",
    "Капарото е 5 000 евро, остатъкът при нотариуса.",
    "Наемът е 650 евро на месец плюс консумативи.",
    "Доходът ми е 3 500 лв., жена ми взима 2 800 лв.",
    "Платих 3000 лв. капаро, остават 57 000.",
    "жена ми е на 35 години",
    "Готово, записах 14:30 в сряда.",
    "Къщата е на 2 етажа, 2-етажна е и съседната.",
    "Имаме 3 оферти: двустаен в Люлин, тристаен в Младост",
    "Благодаря, ще помисля.",
)

# Без сметнат внос портата се отваря само за цифра с мерна единица или валута.
NO_GATE_WITHOUT_IMPORT = {
    "Здравей! Как мога да помогна днес?", "Добро утро, имаш ли време за оглед утре в 10:30?",
    "Съветвам те да изчакаш до пролетта, пазарът ще се успокои.", "Ето какво предлагам: оглед в сряда от 17:00, после кафе да обсъдим.",
    "Разбира се! Ще ти пратя 3 оферти до 18:00.", "Обади се на 0888 123 456 или на 02 987 6543.", "Пиши му на viber 0899 55 66 77 или на имейл.",
    "ЕГН 7503124567, тел. 0877123456", "Виж обява №2345678 и оферта 554433.", "Обявата с номер 1234567 е свалена вчера.",
    "Караше BMW 320d, преди това Mercedes E220 и Audi A180.", "Колата е Euro 5, дизел, 2.0 TDI.", "Срещата е на 15.01.2027 в 14:00 ч.",
    "Да уговорим огледа за 16:30 в петък, 20.02.2026.", "Огледът е утре в 10:30 или в 15:00.", "В 2024 продадохме 40 имота, в 2025 - 55.",
    "Клиентът избира между Германия или Швейцария.", "Купувачът е от Варна, продавачът живее в Германия.", "Тристаен или четиристаен, не е решил още.",
    "До 15 март или до края на април?", "Офисът е на ул. Раковски 120, вх. Б, ет. 3, ап. 12.", "Имаме 350 клиенти в базата и 120 активни обяви.",
    "Да, 350 000 души живеят там, пазарът е активен.", "Мерси, 1000 поздрави!", "Готово, записах 14:30 в сряда.",
    "Благодаря, ще помисля.",
}


def test_the_battery_is_wide_enough() -> None:
    assert len(EVERYDAY_CHAT) >= 40 and NO_GATE_WITHOUT_IMPORT <= set(EVERYDAY_CHAT)


@pytest.mark.parametrize("message", EVERYDAY_CHAT)
def test_everyday_agency_chat_changes_nothing(message) -> None:
    """Either the gate stays shut, or the model says „nothing“ and the code leaves everything as it was."""
    assert gate(message, {}) == (message not in NO_GATE_WITHOUT_IMPORT), message
    for state in ({}, car_state()):
        before = json.dumps(state, sort_keys=True)
        if gate(message, state):
            reading = validate(json.loads(NOTHING), material(message), TODAY)
            assert reading == {"about": "other", "changed": {}, "not_a_parameter": []}
        else:
            reading = None
        merged = merge(state, (reading or {}).get("changed") or {})
        assert merged["values"] == (state.get("values") or {}) and merged["changed"] == []
        assert import_request(message, state, reading, TODAY) is None, message
        assert json.dumps(state, sort_keys=True) == before


def test_the_gate_needs_a_digit_with_a_unit_or_a_computed_import() -> None:
    assert gate("а ако е 37 200?", {}) is False and gate("а ако е 37 200?", car_state()) is True
    assert gate("Търся апартамент в Габрово до 90 000 евро за 24 месеца", {}) is True
    assert gate("кредит за 5 години при 4,5% лихва", {}) is True
    assert gate("Голф от 2018 г., 150 000 км", {}) is True
    # Без цифра портата се отваря само при сметнат внос и дума за държава, валута или купувач.
    for message in ("а от Германия?", "а в долари?", "ако я купя на фирма?", "ами ако е от Япония?"):
        assert gate(message, {}) is False and gate(message, car_state()) is True, message
    assert gate("Благодаря!", car_state()) is False and gate("", car_state()) is False and gate("", None) is False
    # Адресът не е цифра: връзката се чете по друг път.
    assert gate("Виж https://example.com/obiava/123456", {}) is False
    assert gate("Виж https://example.com/obiava/123456 за 15 000 евро", {}) is True


def test_everyday_chat_through_the_api_leaves_the_answer_unchanged(client, auth_header, fake_db, monkeypatch) -> None:
    """In a conversation with a computed import: the model is asked only through the gate, answers „nothing“, and the chat is as before."""
    script = Script(client.app.state.llm, monkeypatch, "Ето сметката.")
    session = ask(client, auth_header, QUESTION)["session_id"]
    assert script.readings == [], "пълният въпрос се чете от кода, без модела"
    stored = fake_db.get_session_params(UUID(session))
    expected_readings = 0
    for message in EVERYDAY_CHAT:
        expected_readings += gate(message, stored)
        body = ask(client, auth_header, message, session_id=session)
        assert body["tools_used"] == [] and body["reply"] == "Добре.", message
        assert len(script.readings) == expected_readings, message
        assert fake_db.get_session_params(UUID(session)) == stored, message
        assert "Параметри от разговора: цена 12 000 долара, от САЩ." in last_prompt(script)
    assert 0 < expected_readings < len(EVERYDAY_CHAT)
    assert runs(fake_db) == [("usa", 12000.0, "USD")]


# ------------------------------------------------------------------ the model reads, the code checks


def test_the_prompt_is_short_and_sends_only_the_material() -> None:
    assert PARAMS_PROMPT.splitlines()[0] == FIRST_LINE and len(PARAMS_PROMPT) < 1500
    assert "null" in PARAMS_PROMPT and "Не отгатвай" in PARAMS_PROMPT and "JSON" in PARAMS_PROMPT
    assert material("Виж https://example.com/x " + "а" * 3000) == "Виж " + "а" * (MATERIAL_LIMIT - 4)


def test_read_parameters_sends_the_message_and_the_current_values() -> None:
    seen: list[list[dict]] = []

    class LLM:
        async def chat(self, messages, model=None, stream=False, options=None):
            seen.append(messages)
            return car(price=15000, currency="EUR")

    reading = asyncio.run(read_parameters(LLM(), "а ако колата е 15 000 евро?", car_state(), "onyx:core", TODAY))
    assert reading == {"about": "car", "changed": {"price": 15000.0, "currency": "EUR"}, "not_a_parameter": []}
    assert seen[0][0]["content"] == PARAMS_PROMPT
    assert "Текущи параметри: цена 12 000 долара, от САЩ." in seen[0][1]["content"]
    assert "а ако колата е 15 000 евро?" in seen[0][1]["content"] and len(seen[0][1]["content"]) < 400
    assert asyncio.run(read_parameters(LLM(), "х 15 000 евро", {}, None, TODAY))
    assert "Текущи параметри: няма." in seen[1][1]["content"]


@pytest.mark.parametrize(
    ("message", "answer", "expected"),
    [
        ("а ако колата е 15 000 евро?", {"price": 15000, "currency": "EUR", "months": None}, {"price": 15000.0, "currency": "EUR"}),
        ("а ако е 37 200?", {"price": 37200}, {"price": 37200.0}),
        ("Хонда за 37к евро", {"price": 37000, "currency": "EUR"}, {"price": 37000.0, "currency": "EUR"}),
        ("Тойота за 1,5 милиона йени от Япония", {"price": 1500000, "currency": "JPY", "origin": "Япония"}, {"price": 1500000.0, "currency": "JPY", "origin": "japan"}),
        ("Апартамент 80.000 евро", {"price": 80000, "currency": "EUR"}, {"price": 80000.0, "currency": "EUR"}),
        ("Апартамент 80 хил. евро", {"price": "80 000", "currency": "евро"}, {"price": 80000.0, "currency": "EUR"}),
        ("кредит за 5 години при 4,5% лихва", {"years": 5, "interest_rate": 4.5}, {"years": 5, "interest_rate": 4.5}),
        ("на 60 вноски", {"months": 60}, {"months": 60}),
        ("Голф от 2018 г., 150 000 км, 1998 куб.см, 110 kW", {"year": 2018, "mileage_km": 150000, "engine_cc": 1998, "power_kw": 110}, {"year": 2018, "mileage_km": 150000.0, "engine_cc": 1998.0, "power_kw": 110.0}),
        ("кола на 3 години с 85 хил. км", {"age_years": 3, "mileage_km": 85000}, {"age_years": 3, "mileage_km": 85000.0}),
        ("Апартамент 80 кв.м, тристаен, на 4-ти етаж в София", {"area_sqm": 80, "rooms": 3, "floor": 4, "city": "София"}, {"area_sqm": 80.0, "rooms": 3, "floor": 4, "city": "София"}),
        ("двустаен на партер във Велико Търново", {"rooms": 2, "floor": 0, "city": "велико търново"}, {"rooms": 2, "floor": 0, "city": "Велико Търново"}),
        ("срок до 15.03.2027", {"deadline": "2027-03-15"}, {"deadline": "2027-03-15"}),
        ("до 15 март трябва да платя", {"deadline": "2027-03-15"}, {"deadline": "2027-03-15"}),
        ("огледът е на 5-ти януари 2027", {"date": "2027-01-05"}, {"date": "2027-01-05"}),
        ("а в долари?", {"currency": "USD"}, {"currency": "USD"}),
        ("а от Германия?", {"origin": "Германия"}, {"origin": "germany"}),
        ("немска кола", {"origin": "germany"}, {"origin": "germany"}),
        ("ремонтът ще е около 2 000 лева", {"repair": 2000, "cost_currency": "BGN"}, {"repair": 2000.0, "repair_currency": "BGN"}),
        ("транспорт 1500", {"shipping": 1500}, {"shipping": 1500.0}),
    ],
)
def test_grounded_values_are_kept(message, answer, expected) -> None:
    reading = validate({"about": "car", "changed": answer}, material(message), TODAY)
    assert reading and reading["changed"] == expected


@pytest.mark.parametrize(
    ("message", "answer", "expected"),
    [
        # Число, което го няма в текста, отпада; цената и валутата ѝ отпадат заедно.
        ("а ако колата е 15 000 евро?", {"price": 99000, "currency": "EUR"}, {}),
        ("а ако колата е 15 000 евро?", {"price": 15000, "currency": "USD"}, {}),
        ("а ако колата е 15 000 евро?", {"price": 15000, "currency": "EUR", "months": 36, "origin": "Германия"}, {"price": 15000.0, "currency": "EUR"}),
        # Сметка на модела: 15% от 12 000 не стои в текста.
        ("Колко е 15% от 12 000 евро?", {"price": 1800, "currency": "EUR"}, {}),
        # „Евро 5“ не е валута и за код: валута без сума до нея не е валута.
        ("Дизелът е на Евро 5, това влияе ли?", {"currency": "EUR"}, {}),
        ("Колата е на евро 6", {"currency": "EUR"}, {}),
        # Текст, който не е цитат от съобщението.
        ("Апартамент в Люлин", {"city": "София"}, {}),
        ("а от Германия?", {"origin": "Япония"}, {}),
        ("срок до 15.03.2027", {"deadline": "2027-04-15"}, {}),
        ("срок до 15.03.2027", {"deadline": "скоро"}, {}),
        # Грешни типове и непознати ключове.
        ("а ако е 37 200?", {"price": "много", "months": True, "currency": 12, "origin": ["Германия"], "city": 5, "bogus": 37200}, {}),
        ("а ако е 37 200?", {"price": [37200], "rooms": 2.5}, {}),
        # Извън разумните граници.
        ("а ако е от 1890 г.?", {"year": 1890}, {}),
        ("а ако е от 2031 г.?", {"year": 2031}, {}),
        ("на 900 вноски", {"months": 900}, {}),
    ],
)
def test_ungrounded_or_ill_typed_values_are_dropped(message, answer, expected) -> None:
    reading = validate({"about": "car", "changed": answer}, material(message), TODAY)
    assert reading and reading["changed"] == expected


def test_broken_answers_are_nothing() -> None:
    for data in (None, "не знам", [], {"about": "car"}, {"about": "car", "changed": []}, {"about": 5, "changed": {}}, {"about": "кола", "changed": {}}):
        assert validate(data, "а ако е 37 200?", TODAY) is None, data
    reading = validate({"about": "other", "changed": {}, "not_a_parameter": ["телефон", 5, "х" * 50, *["а"] * 20]}, "х", TODAY)
    assert reading["not_a_parameter"] == ["телефон", *["а"] * 11]
    assert grounded_numbers("80 000, 80000, 80.000, 80 хил., 1,5 милиона, 4,5%, 37к, 320d") >= {80000.0, 80.0, 1500000.0, 1.5, 4.5, 37000.0, 37.0, 320.0}


def test_a_failing_model_reads_nothing() -> None:
    class Broken:
        async def chat(self, messages, model=None, stream=False):
            raise RuntimeError("моделът не отговаря")

    class Chatty:
        async def chat(self, messages, model=None, stream=False):
            return "Разбира се! Параметрите са: цена 15 000 евро."

    assert asyncio.run(read_parameters(Broken(), "а ако колата е 15 000 евро?", car_state(), None, TODAY)) is None
    assert asyncio.run(read_parameters(Chatty(), "а ако колата е 15 000 евро?", car_state(), None, TODAY)) is None


# ------------------------------------------------------------------ merge, prompt block, recompute


def test_a_later_message_changes_only_what_it_states() -> None:
    first = merge(None, {"price": 30000.0, "currency": "EUR", "origin": "germany", "months": 36})
    assert sorted(first["changed"]) == ["currency", "months", "origin", "price"]
    second = merge(first, {"price": 37200.0})
    assert second["values"] == {"price": 37200.0, "currency": "EUR", "origin": "germany", "months": 36}
    assert second["changed"] == ["price"] and second["history"][-1] == {"key": "price", "from": 30000.0, "to": 37200.0}
    third = merge(second, {"months": 24})
    assert third["values"]["months"] == 24 and third["values"]["price"] == 37200.0 and third["changed"] == ["months"]
    same = merge(third, {"months": 24})
    assert same["changed"] == [] and len(same["history"]) == len(third["history"])
    assert merge(None, {})["values"] == {} and params_prompt(merge(None, {})) == ""


def test_the_prompt_names_the_current_values_and_what_changed() -> None:
    state = merge(merge(None, {"price": 30000.0, "currency": "EUR", "origin": "germany", "months": 36}), {"price": 37200.0})
    block = params_prompt(state)
    assert block.startswith("Параметри от разговора: цена 37 200 евро, срок 36 месеца, от Германия (променено сега: цена).")
    assert "преизчисли с нея" in block
    assert format_number(1500000) == "1 500 000" and format_number(4.5) == "4,5" and bg_day("2027-03-15") == "15.03.2027 г."
    assert "срок до 15.03.2027 г." in params_prompt(merge(None, {"deadline": "2027-03-15"}))
    assert "(променено сега: валута)" in params_prompt(merge(merge(None, {"price": 100.0, "currency": "EUR"}), {"currency": "USD"}))
    # Повредена стойност в базата не събаря хода.
    assert format_number("abc") == "abc" and format_number(None) == "None" and bg_day("x") == "x"
    assert "цена abc" in params_prompt({"values": {"price": "abc", "currency": "EUR"}})
    assert "ремонт 2 000 лв." in params_prompt(merge(None, {"repair": 2000.0, "repair_currency": "BGN"}))


def test_a_follow_up_recomputes_the_import_with_the_rest_remembered() -> None:
    state = car_state()
    first = state["import"]
    assert (first["origin"], first["price"], first["currency"]) == ("usa", 12000.0, "USD")

    def recompute(message: str, answer: dict | None) -> dict | None:
        reading = validate({"about": "car", "changed": answer}, material(message), TODAY) if answer is not None else None
        return import_request(message, state, reading, TODAY)

    again = recompute("а ако колата е 15 000 евро?", {"price": 15000, "currency": "EUR"})
    assert again and (again["origin"], again["price"], again["currency"]) == ("usa", 15000.0, "EUR")
    remember_import(state, again)
    moved = recompute("а от Германия?", {"origin": "Германия"})
    assert moved and moved["origin"] == "germany" and moved["price"] == 15000.0 and "platform" not in moved
    remember_import(state, moved)
    # Купувачът и документите идват от думите на човека (детерминиран код), само когато става дума за колата.
    company = recompute("ако я купя на фирма?", {})
    assert company and company["buyer"] == "company" and company["origin"] == "germany"
    assert import_request("ако я купя на фирма?", state, {"about": "other", "changed": {}}, TODAY) is None
    older = recompute("а ако е 2018?", {"year": 2018})
    assert older and older["vehicle_age_years"] == 8 and older["price"] == 15000.0
    repaired = recompute("а с ремонт 3000?", {"repair": 3000})
    assert repaired and (repaired["price"], repaired["currency"], repaired["repair"]) == (15000.0, "EUR", 3000.0) and "cost_currencies" not in repaired
    said = recompute("ремонтът ще е около 2 000 лева", {"repair": 2000, "cost_currency": "лева"})
    assert said and (said["price"], said["repair"], said["cost_currencies"]) == (15000.0, 2000.0, {"repair": "BGN"})
    shipped = recompute("транспорт 1500", {"shipping": 1500})
    assert shipped and (shipped["price"], shipped["shipping"]) == (15000.0, 1500.0) and "repair" not in shipped
    dollars = recompute("а в долари?", {"currency": "USD"})
    assert dollars and (dollars["price"], dollars["currency"]) == (15000.0, "USD")
    # Същата стойност, „nothing“, друга тема или липсващо четене: нищо не се смята наново.
    assert recompute("а ако е 15 000 евро?", {"price": 15000, "currency": "EUR"}) is None
    assert recompute("Благодаря!", None) is None and recompute("Дизелът е на Евро 5, това влияе ли?", {"currency": "EUR"}) is None
    assert import_request("А апартамент в София за 90 000 евро?", state, {"about": "property", "changed": {"price": 90000.0, "currency": "EUR"}}, TODAY) is None
    assert import_request("а ако е 15 000 евро?", {}, {"about": "car", "changed": {"price": 15000.0}}, TODAY) is None, "без предишна сметка няма какво да се преизчисли"
    assert import_fields({"year": 2020, "repair": 1000.0, "repair_currency": "BGN"}, TODAY) == {"vehicle_age_years": 6, "repair": 1000.0, "cost_currencies": {"repair": "BGN"}}


def test_the_apartment_price_is_not_billed_as_the_car() -> None:
    state = car_state()
    flat = validate({"about": "property", "changed": {"price": 90000, "currency": "EUR", "city": "София"}}, "А апартамент в София за 90 000 евро?", TODAY)
    assert import_request("А апартамент в София за 90 000 евро?", state, flat, TODAY) is None
    state = merge(state, flat["changed"])
    assert state["values"]["price"] == 90000.0
    moved = import_request("а ако колата е от Германия?", state, validate({"about": "car", "changed": {"origin": "Германия"}}, "а ако колата е от Германия?", TODAY), TODAY)
    assert moved and (moved["origin"], moved["price"], moved["currency"]) == ("germany", 12000.0, "USD")
    remember_import(state, moved)
    # Подсказката казва това, което смята калкулаторът, не цената на апартамента.
    assert params_prompt(state).startswith("Параметри от разговора: цена 12 000 долара, от Германия, град София")
    assert state["values"]["price"] == 12000.0 and {"key": "price", "from": 90000.0, "to": 12000.0} in state["history"]


# ------------------------------------------------------------------ through the chat


def test_two_turns_in_one_conversation_recompute_the_import(client, auth_header, fake_db, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Ето сметката.", "Ето новата сметка.", "Сметката от Германия.")
    first = ask(client, auth_header, QUESTION)
    assert first["tools_used"] == ["calculate_car_import"] and script.readings == []
    session = first["session_id"]

    script.params = [car(price=15000, currency="EUR", months=None), car(origin="Германия")]
    second = ask(client, auth_header, "а ако колата е 15 000 евро?", session_id=session)
    assert second["tools_used"] == ["calculate_car_import"] and second["reply"] == "Ето новата сметка."
    assert len(script.readings) == 1 and len(script.prompts) == 2, "една допълнителна заявка към модела на ход"
    asked = "\n".join(item["content"] for item in script.readings[0])
    assert asked.startswith(FIRST_LINE) and "Текущи параметри: цена 12 000 долара, от САЩ." in asked
    assert "а ако колата е 15 000 евро?" in asked and "Готова сметка" not in asked and len(asked) < len(PARAMS_PROMPT) + 400
    assert "Параметри от разговора: цена 15 000 евро, от САЩ (променено сега: цена)" in last_prompt(script)
    assert "Готова сметка от калкулатора" in last_prompt(script)

    third = ask(client, auth_header, "а от Германия?", session_id=session)
    assert third["tools_used"] == ["calculate_car_import"] and third["reply"] == "Сметката от Германия."
    assert runs(fake_db) == [("usa", 12000.0, "USD"), ("usa", 15000.0, "EUR"), ("germany", 15000.0, "EUR")]
    assert "Параметри от разговора: цена 15 000 евро, от Германия (променено сега: държава)" in last_prompt(script)
    stored = fake_db.get_session_params(UUID(session))
    assert stored["values"]["price"] == 15000.0 and stored["import"]["origin"] == "germany"
    assert [row["key"] for row in stored["history"]][-3:] == ["price", "currency", "origin"]


def test_the_prompt_after_an_apartment_names_the_cars_price(client, auth_header, fake_db, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Ето сметката.", "За апартамента…", "Ето сметката от Германия.")
    session = ask(client, auth_header, QUESTION)["session_id"]
    script.params = [
        json.dumps({"about": "property", "changed": {"price": 90000, "currency": "EUR", "city": "София"}}, ensure_ascii=False),
        car(origin="Германия"),
    ]
    assert ask(client, auth_header, "А апартамент в София за 90 000 евро?", session_id=session)["tools_used"] == []
    assert "Параметри от разговора: цена 90 000 евро, от САЩ, град София (променено сега: цена, град)" in last_prompt(script)
    body = ask(client, auth_header, "а ако колата е от Германия?", session_id=session)
    assert body["tools_used"] == ["calculate_car_import"]
    assert runs(fake_db) == [("usa", 12000.0, "USD"), ("germany", 12000.0, "USD")]
    assert "Параметри от разговора: цена 12 000 долара, от Германия, град София" in last_prompt(script)
    assert "цена 90 000 евро" not in last_prompt(script) and last_prompt(script).count("Параметри от разговора:") == 1


def test_plain_talk_in_the_same_conversation_keeps_the_values(client, auth_header, fake_db, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Добре.", "Разбрах.")
    script.params = [json.dumps({"about": "property", "changed": {"price": 90000, "currency": "EUR", "months": 24, "city": "Габрово"}}, ensure_ascii=False)]
    saves: list[dict] = []
    real_save = fake_db.set_session_params
    monkeypatch.setattr(fake_db, "set_session_params", lambda session_id, params: (saves.append(params), real_save(session_id, params)))
    session = ask(client, auth_header, "Търся апартамент в Габрово до 90 000 евро за 24 месеца")["session_id"]
    assert len(saves) == 1 and len(script.readings) == 1
    body = ask(client, auth_header, "Благодаря, ще помисля.", session_id=session)
    assert body["tools_used"] == [] and len(script.readings) == 1, "без цифра портата е затворена"
    assert len(saves) == 1, "нищо не се е променило, редът не се пише наново"
    assert "Параметри от разговора: цена 90 000 евро, срок 24 месеца, град Габрово." in last_prompt(script)
    assert fake_db.get_session_params(uuid4()) == {}


def test_a_broken_reading_never_reaches_the_person(client, auth_header, fake_db, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Ето сметката.", "Добре.", "Добре.", "Добре.", "Добре.")
    session = ask(client, auth_header, QUESTION)["session_id"]
    stored = fake_db.get_session_params(UUID(session))
    script.params = [
        "това не е JSON",
        car(price=99000, currency="EUR"),
        '{"about": 5, "changed": ["price"]}',
        '{"about": "car", "changed": {"price": "много", "currency": 12}}',
    ]
    for message in ("а ако колата е 15 000 евро?",) * 4:
        body = ask(client, auth_header, message, session_id=session)
        assert body["tools_used"] == [] and body["reply"] == "Добре."
        assert fake_db.get_session_params(UUID(session)) == stored
    assert len(script.readings) == 4 and runs(fake_db) == [("usa", 12000.0, "USD")]

    real = script._next

    def failing(messages):
        if FIRST_LINE in "\n".join(item["content"] for item in messages):
            raise RuntimeError("моделът падна")
        return real(messages)

    monkeypatch.setattr(script, "_next", failing)
    body = ask(client, auth_header, "а ако колата е 15 000 евро?", session_id=session)
    assert body["tools_used"] == [] and body["reply"] == "Добре." and fake_db.get_session_params(UUID(session)) == stored


def test_a_routine_never_asks_the_model(client, monkeypatch) -> None:
    """A routine's prompt and its data input are never sent to the parameter reader, even with digits and units in them."""
    state = client.app.state
    script = Script(state.llm, monkeypatch, "Готово.", "Готово.")
    client.portal.call(lambda: state.engine.run_task(None, "Прегледай офертата: апартамент 85 кв.м за 120 000 евро"))
    client.portal.call(lambda: state.engine.run_task(None, "Прегледай данните", data="Голф от 2018 г., 150 000 км, 9 000 евро"))
    assert script.readings == [] and len(script.prompts) == 2


# ------------------------------------------------------------------ timing


def test_a_pasted_text_passes_the_gate_in_linear_time(client, auth_header, fake_db, monkeypatch) -> None:
    pasted = ("Апартамент 85 кв.м за 120 000 евро, тел. 0888 123 456. " * 1000)[:50_000]
    assert len(pasted) == 50_000
    started = time.perf_counter()
    assert gate(pasted, {}) is True and gate(pasted, car_state()) is True and gate(pasted.replace("кв.м", "").replace("евро", ""), {}) is False
    text = material(pasted)
    numbers = grounded_numbers(text)
    assert time.perf_counter() - started < 0.2
    assert len(text) == MATERIAL_LIMIT and 120000.0 in numbers
    # И през чата: прочита се само началото, а дълъг пълен въпрос накрая се смята от кода.
    script = Script(client.app.state.llm, monkeypatch, "Добре.", "Ето сметката.")
    body = ask(client, auth_header, pasted)
    assert body["tools_used"] == [] and len(script.readings) == 1
    assert len(script.readings[0][1]["content"]) < MATERIAL_LIMIT + 200
    assert ask(client, auth_header, "х " * 1100 + QUESTION, session_id=body["session_id"])["tools_used"] == ["calculate_car_import"]
    assert len(script.readings) == 1, "пълният въпрос се чете от кода"


# ------------------------------------------------------------------ the last review's findings

# Миналите разходи, разстоянията, сметките и курсовете, таксите и митата, наемът, изборите с „или“ и годините на
# сграда: моделът казва „нищо“, а кодът не променя нито подсказката, нито сметката.
REVIEW_SENTENCES = (
    "Платих 2 000 евро за ремонт на моята кола миналата година.",
    "Застраховката ми излезе 800 лева за годината.",
    "Мюнхен е на 1 200 км, колко ще е транспортът?",
    "Колко километра е от София до Мюнхен? 1 200 км?",
    "Разстоянието до Варна е 450 км.",
    "Колко е 20 000 евро в лева?",
    "Колко са 10 000 долара в евро?",
    "Колко е 15% от 12 000 евро?",
    "Да сваля ли цената с 5 000 евро?",
    "Колко ще ми струва регистрацията в КАТ, около 300 лева?",
    "Ще платя ли 2 000 евро мито?",
    "Гарсониера 38 кв.м на 2-ри етаж, обзаведена, 450 евро наем.",
    "Таксата за оценка е 250 лв., нотариусът около 1 200 лв.",
    "Двустаен или тристаен, за 80 000 или 100 000 евро?",
    "Къща в Бояна, 220 кв.м, гараж за 2 коли, построена 2008 г.",
    "Доходността е около 5% годишно.",
)


@pytest.mark.parametrize("message", REVIEW_SENTENCES)
def test_the_reviewers_sentences_change_nothing(message) -> None:
    state = car_state()
    assert gate(message, state) is True, "цифра с единица: моделът се пита и казва „нищо“"
    reading = validate(json.loads(NOTHING), material(message), TODAY)
    assert import_request(message, state, reading, TODAY) is None
    merged = merge(state, reading["changed"])
    assert params_prompt(merged).startswith("Параметри от разговора: цена 12 000 долара, от САЩ.")
    for word in ("пробег", "ремонт", "застраховка", "година на производство", "лихва", "цена 450", "цена 1 200", "цена 100 000"):
        assert word not in params_prompt(merged)


def test_the_reviewers_sentences_through_the_chat(client, auth_header, fake_db, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Ето сметката.")
    session = ask(client, auth_header, QUESTION)["session_id"]
    stored = fake_db.get_session_params(UUID(session))
    for message in REVIEW_SENTENCES:
        body = ask(client, auth_header, message, session_id=session)
        assert body["tools_used"] == [] and body["reply"] == "Добре.", message
        assert fake_db.get_session_params(UUID(session)) == stored, message
        assert "Параметри от разговора: цена 12 000 долара, от САЩ." in last_prompt(script) and "пробег" not in last_prompt(script)
    assert len(script.readings) == len(REVIEW_SENTENCES) and runs(fake_db) == [("usa", 12000.0, "USD")]


def test_two_prices_in_one_follow_up_take_the_one_asked_about() -> None:
    state = car_state()
    message = "Колегата внесе Audi за 9 000 евро, а ако аз взема за 11 000?"
    reading = validate({"about": "car", "changed": {"price": 11000, "currency": "EUR"}, "not_a_parameter": ["цена на колегата"]}, material(message), TODAY)
    asked = import_request(message, state, reading, TODAY)
    assert asked and (asked["price"], asked["currency"], asked["origin"]) == (11000.0, "EUR", "usa")
    # Цена на колегата, която моделът все пак е сложил, но с измислено число, не минава.
    wrong = validate({"about": "car", "changed": {"price": 10000, "currency": "EUR"}}, material(message), TODAY)
    assert import_request(message, state, wrong, TODAY) is None


def test_a_long_message_with_the_question_at_the_end_is_computed() -> None:
    long = "х " * 1100 + QUESTION
    assert gate(long, {}) is True and direct_import(long) and direct_import(long)["price"] == 12000.0
    assert import_request(long, {}, None, TODAY)["origin"] == "usa"
    assert direct_import("Виж https://copart.com/lot/1 " + QUESTION) is None, "връзката се чете по друг път"


def test_a_statement_about_another_car_is_left_to_the_model() -> None:
    """A statement names a car without asking anything: the model says what it is about, the code recomputes only for the car."""
    state = car_state()
    for message, about in (("Той кара Mercedes E220 CDI от 2012 г.", "other"), ("Вчера видях една за 9 000 евро в Пловдив.", "other"), ("Това са 2 300 лева за 3 месеца, нали?", "loan")):
        assert import_request(message, state, {"about": about, "changed": {"price": 9000.0, "currency": "EUR"}}, TODAY) is None, message
    asked = import_request("Струва ли си 9 000 евро?", state, validate({"about": "car", "changed": {"price": 9000, "currency": "EUR"}}, "Струва ли си 9 000 евро?", TODAY), TODAY)
    assert asked and (asked["price"], asked["currency"], asked["origin"]) == (9000.0, "EUR", "usa")
    moved = import_request("ами ако е от Япония?", state, validate({"about": "car", "changed": {"origin": "Япония"}}, "ами ако е от Япония?", TODAY), TODAY)
    assert moved and moved["origin"] == "japan" and moved["price"] == 12000.0


def test_migration_adds_the_column_once() -> None:
    sql = (Path(__file__).resolve().parents[1] / "core" / "migrations" / "011_session_params.sql").read_text(encoding="utf-8")
    assert "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS params JSONB" in sql
