"""Parameters with units: read from Bulgarian text, kept per conversation, changed one at a time, fed to the calculator."""

import time
from datetime import date
from pathlib import Path
from uuid import uuid4

import pytest

from core.domain.import_intent import buyer_facts, import_arguments
from core.params import (
    IMPORT_TRIGGERS,
    bg_day,
    extract,
    format_number,
    import_fields,
    import_request,
    merge,
    params_prompt,
    remember_import,
    track,
)
from tests.test_stage15_chat import Script, ask

TODAY = date(2026, 12, 22)


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("Колко ще ми излезе BMW X5 от САЩ за 12 000 $?", {"price": 12000.0, "currency": "USD", "origin": "usa"}),
        ("а ако е 37 200?", {"price": 37200.0}),
        ("а ако колата е 15 000 евро?", {"price": 15000.0, "currency": "EUR"}),
        ("Хонда за 37к евро", {"price": 37000.0, "currency": "EUR"}),
        ("Тойота за 1,5 милиона йени от Япония", {"price": 1500000.0, "currency": "JPY", "origin": "japan"}),
        ("за 24 месеца", {"months": 24}),
        ("на 60 вноски", {"months": 60}),
        ("кредит за 5 години при 4,5% лихва", {"years": 5, "interest_rate": 4.5}),
        ("ипотека на 20 години", {"years": 20}),
        ("депозитът е 10% от цената", {"percent": 10.0}),
        ("Апартамент 80 кв.м, тристаен, на 4-ти етаж в София за 120 000 евро", {"area_sqm": 80.0, "rooms": 3, "floor": 4, "city": "София", "price": 120000.0, "currency": "EUR"}),
        ("двустаен на партер във Велико Търново", {"rooms": 2, "floor": 0, "city": "Велико Търново"}),
        ("Голф от 2018 г., 150 000 км, 1998 куб.см, 110 kW", {"year": 2018, "mileage_km": 150000.0, "engine_cc": 1998.0, "power_kw": 110.0}),
        ("кола на 3 години с 85 хил. км", {"age_years": 3, "mileage_km": 85000.0}),
        ("Колата е 150 к.с., от Германия", {"power_hp": 150.0, "origin": "germany"}),
        ("срок до 15.03.2027", {"deadline": "2027-03-15"}),
        ("до 15 март трябва да платя", {"deadline": "2027-03-15"}),
        ("огледът е на 5 януари 2027", {"date": "2027-01-05"}),
        ("а в долари?", {"currency": "USD"}),
        ("Внос на Голф от Германия за 10 000 евро, ремонт 3 000 лева", {"price": 10000.0, "currency": "EUR", "origin": "germany", "repair": 3000.0, "repair_currency": "BGN"}),
        # Възраст и срок в едно изречение: и двете остават.
        ("Колата е на 3 години, кредит за 5 години", {"age_years": 3, "years": 5}),
        ("Имам кредит; колата е на 3 години", {"age_years": 3}),
        # Годината в дата не е година на производство.
        ("Трябва ми до 15 март 2027 г.", {"deadline": "2027-03-15"}),
        ("а ако е 2018?", {"year": 2018}),
        ("а ако е 2500?", {"price": 2500.0}),
        # Голата цена и казаната валута се записват заедно.
        ("а в долари 20 000?", {"price": 20000.0, "currency": "USD"}),
        ("Пощенски код 5300 Габрово", {"city": "Габрово"}),
        # „от 2000 евро“ са пари, не година на производство.
        ("Търся кола от 2000 евро до 5000", {"price": 2000.0, "currency": "EUR"}),
        ("апартаменти от 2000 евро на кв.м", {}),
        # Разход без валута е разходът, който назовава, не цена на колата.
        ("а с ремонт 3000?", {"repair": 3000.0}),
        ("ремонтът ще е около 2 000 лева", {"repair": 2000.0, "repair_currency": "BGN"}),
        ("транспорт 1500", {"shipping": 1500.0}),
        ("а ако платя в евро?", {"currency": "EUR"}),
        ("а в лева?", {"currency": "BGN"}),
        ("а ако е от 2015 г.?", {"year": 2015}),
        ("Колата е от 2015 г., 180 000 км, дизел.", {"year": 2015, "mileage_km": 180000.0}),
        # Две стойности за едно и също са две четения: нито една не се записва.
        ("Апартамент 80 кв.м и къща 150 кв.м, кое да покажа?", {}),
        ("Между 24 и 36 месеца, зависи от банката.", {}),
        ("Паркомясто 12 000 евро, мазе 3 000 евро.", {}),
        ("Клиентът избира между Германия или Швейцария.", {}),
        ("Клиент търси до 100 000 евро в Пловдив или Варна.", {"price": 100000.0, "currency": "EUR"}),
    ],
)
def test_bulgarian_phrasings_are_read(message, expected) -> None:
    assert extract(message, TODAY) == expected


@pytest.mark.parametrize(
    "message",
    [
        "жена ми е на 35 години",
        "0888 123 456 е телефонът ми",
        "Тел. 0888 123456",
        "Телефонът ми е +359 888 123 456, звънни ми",
        "ЕГН 8501011234",
        "телефон: 2 888 123",
        "IBAN: BG80BNBG96611020345678",
        "Здрасти, как си?",
        "виж стр. 12 и чл. 45",
        "BMW X5",
        # „Евро 5“ е екологична категория, не валута.
        "Дизелът е на Евро 5, това влияе ли?",
        "Колата е на евро 6",
        # Голи числа от всекидневния разговор.
        "1000 благодарности",
        "Виж обява 2345678",
        "а ако е 320d?",
        "Да, 1000 пъти да",
        "Сметката е 450 лева",
        "Населението е 350 000 души",
        "Имаме 350 клиенти в базата и 120 активни обяви.",
        "В 2024 продадохме 40 имота, в 2025 - 55.",
        # Етажи на сградата и няколко оферти в едно изречение.
        "Къщата е на 2 етажа",
        "2-етажна къща",
        "Имаме 3 оферти: двустаен в Люлин, тристаен в Младост",
        "във Франкфурт",
        "Фирмата е от 2015 г.",
    ],
)
def test_numbers_that_are_no_parameter_are_left_alone(message) -> None:
    assert extract(message, TODAY) == {}


def test_bank_and_income_talk_names_no_price() -> None:
    assert extract("Банката иска 20% самоучастие и доход над 2500 лв.", TODAY) == {"percent": 20.0}
    assert extract("Доходът ми е 3 500 лв., жена ми взима 2 800 лв.", TODAY) == {}
    assert extract("Кредитът е 150 000 евро за 30 години.", TODAY) == {"years": 30}
    assert extract("Наемът е 650 евро на месец плюс консумативи.", TODAY) == {}
    assert extract("Цените в района са 1 800 евро на кв.м, миналата година бяха 1 650.", TODAY) == {}
    # Срок на изплащане след цената не я прави наем: така се казва и колата на кредит.
    assert extract("Кола от Германия за 30 000 евро за 36 месеца", TODAY) == {"price": 30000.0, "currency": "EUR", "origin": "germany", "months": 36}


def test_a_pasted_price_list_is_read_in_linear_time() -> None:
    started = time.perf_counter()
    assert extract("123 456 " * 1500, TODAY) == {}, "над 40 числа е таблица, не параметри"
    assert time.perf_counter() - started < 0.2
    # И без този праг четенето е линейно: 2000 знака с групирани числа.
    text = ("Колата е 12 345 евро, " * 39 + "х" * 2000)[:2200]
    started = time.perf_counter()
    assert extract(text, TODAY)["price"] == 12345.0
    assert time.perf_counter() - started < 0.2
    assert extract("а ако е 37 200?" + " бла" * 1000, TODAY) == {"price": 37200.0}, "параметрите в първите редове се четат"


def test_a_long_follow_up_in_a_car_conversation_is_read_in_linear_time() -> None:
    question = "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?"
    state = track(None, question)
    remember_import(state, import_request(question, state))
    pasted = "Тойота " + "123 456 " * 6000
    started = time.perf_counter()
    assert import_request(pasted, state, TODAY) is None
    assert time.perf_counter() - started < 0.2
    # Прекият път с дума за кола и въпрос, както и фактите за купувача, също не четат всяко число до края.
    asked = "Колко ще ми излезе кола от САЩ за " + "123 456 " * 6000
    started = time.perf_counter()
    import_arguments(asked)
    buyer_facts(asked)
    assert time.perf_counter() - started < 0.2
    assert import_request("Тойота 2015 г. " + "х" * 3000 + " а ако е 37 200?", state, TODAY) is None, "четат се първите редове"


def test_a_later_message_changes_only_what_it_states() -> None:
    first = track(None, "Кола от Германия за 30 000 евро на кредит за 36 месеца")
    assert first["values"] == {"price": 30000.0, "currency": "EUR", "origin": "germany", "months": 36}
    assert sorted(first["changed"]) == ["currency", "months", "origin", "price"]

    second = track(first, "а ако е 37 200?")
    assert second["values"] == {"price": 37200.0, "currency": "EUR", "origin": "germany", "months": 36}
    assert second["changed"] == ["price"]
    assert second["history"][-1] == {"key": "price", "from": 30000.0, "to": 37200.0}

    third = track(second, "за 24 месеца")
    assert third["values"]["months"] == 24 and third["values"]["price"] == 37200.0
    assert third["changed"] == ["months"]

    same = track(third, "пак за 24 месеца")
    assert same["changed"] == [] and len(same["history"]) == len(third["history"])

    assert merge(None, {})["values"] == {} and params_prompt(merge(None, {})) == ""


def test_the_prompt_names_the_current_values_and_what_changed() -> None:
    state = track(track(None, "Кола от Германия за 30 000 евро за 36 месеца"), "а ако е 37 200?")
    block = params_prompt(state)
    assert block.startswith("Параметри от разговора: цена 37 200 евро, срок 36 месеца, от Германия (променено сега: цена).")
    assert "преизчисли с нея" in block
    assert format_number(1500000) == "1 500 000" and format_number(4.5) == "4,5" and bg_day("2027-03-15") == "15.03.2027 г."
    assert "срок до 15.03.2027 г." in params_prompt(track(None, "срок до 15.03.2027"))
    # Повредена стойност в базата не събаря хода.
    assert format_number("abc") == "abc" and format_number(None) == "None"
    assert "цена abc" in params_prompt({"values": {"price": "abc", "currency": "EUR"}})


def test_a_follow_up_recomputes_the_import_with_the_rest_remembered() -> None:
    state = track(None, "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?")
    first = import_request("Колко ще ми излезе BMW X5 от САЩ за 12 000 $?", state)
    assert first and (first["origin"], first["price"], first["currency"]) == ("usa", 12000.0, "USD")
    remember_import(state, first)

    state = track(state, "а ако колата е 15 000 евро?")
    again = import_request("а ако колата е 15 000 евро?", state, TODAY)
    assert again and (again["origin"], again["price"], again["currency"]) == ("usa", 15000.0, "EUR")
    remember_import(state, again)

    state = track(state, "а от Германия?")
    moved = import_request("а от Германия?", state, TODAY)
    assert moved and moved["origin"] == "germany" and moved["price"] == 15000.0 and "platform" not in moved
    remember_import(state, moved)

    state = track(state, "ако я купя на фирма?")
    company = import_request("ако я купя на фирма?", state, TODAY)
    assert company and company["buyer"] == "company" and company["origin"] == "germany"

    state = track(state, "а ако е 2018?")
    older = import_request("а ако е 2018?", state, TODAY)
    assert older and older["vehicle_age_years"] == 8 and older["price"] == 15000.0, "гола година е година на производство, не цена"
    remember_import(state, older)

    # Разход без валута е разходът, който назовава: цената на колата не се сменя с него.
    repaired = import_request("а с ремонт 3000?", track(state, "а с ремонт 3000?"), TODAY)
    assert repaired and (repaired["price"], repaired["currency"], repaired["repair"]) == (15000.0, "EUR", 3000.0)
    assert "cost_currencies" not in repaired
    said = import_request("ремонтът ще е около 2 000 лева", track(state, "ремонтът ще е около 2 000 лева"), TODAY)
    assert said and (said["price"], said["repair"], said["cost_currencies"]) == (15000.0, 2000.0, {"repair": "BGN"})
    shipped = import_request("транспорт 1500", track(state, "транспорт 1500"), TODAY)
    assert shipped and (shipped["price"], shipped["shipping"]) == (15000.0, 1500.0) and "repair" not in shipped

    # „Евро 5“ е екологична категория, не смяна на валутата; горивото само по себе си не пуска сметката наново.
    assert import_request("Дизелът е на Евро 5, това влияе ли?", track(state, "Дизелът е на Евро 5, това влияе ли?"), TODAY) is None
    assert import_request("Колата е на евро 6", track(state, "Колата е на евро 6"), TODAY) is None
    paid = import_request("а ако платя в евро?", track(state, "а ако платя в евро?"), TODAY)
    assert paid is None, "валутата вече е евро"
    dollars = import_request("а в долари?", track(state, "а в долари?"), TODAY)
    assert dollars and (dollars["price"], dollars["currency"]) == (15000.0, "USD")

    # Голи числа от всекидневния разговор не са цена на колата.
    for message in ("1000 благодарности", "Виж обява 2345678", "а ако е 320d?", "Да, 1000 пъти да", "Сметката е 450 лева", "Населението е 350 000 души"):
        assert import_request(message, track(state, message), TODAY) is None, message
    assert import_request("Банката иска 20% самоучастие и доход над 2500 лв.", track(state, "Банката иска 20% самоучастие и доход над 2500 лв."), TODAY) is None

    assert import_request("Благодаря!", track(state, "Благодаря!"), TODAY) is None
    assert import_request("А апартамент в София за 90 000 евро?", track(state, "А апартамент в София за 90 000 евро?"), TODAY) is None
    assert import_request("Трябва ми до 15 март 2027 г.", track(state, "Трябва ми до 15 март 2027 г."), TODAY) is None, "срок не е промяна по колата"


def test_the_apartment_price_is_not_billed_as_the_car() -> None:
    question = "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?"
    state = track(None, question)
    first = import_request(question, state)
    remember_import(state, first)

    state = track(state, "А апартамент в София за 90 000 евро?")
    assert import_request("А апартамент в София за 90 000 евро?", state, TODAY) is None
    assert state["values"]["price"] == 90000.0

    state = track(state, "а ако колата е от Германия?")
    moved = import_request("а ако колата е от Германия?", state, TODAY)
    assert moved and (moved["origin"], moved["price"], moved["currency"]) == ("germany", 12000.0, "USD")
    remember_import(state, moved)
    # Подсказката казва това, което смята калкулаторът, не цената на апартамента.
    assert params_prompt(state).startswith("Параметри от разговора: цена 12 000 долара, от Германия, град София")
    assert state["values"]["price"] == 12000.0 and {"key": "price", "from": 90000.0, "to": 12000.0} in state["history"]

    # Валутата от апартамента не се пренася, когато човекът я каже отново за колата.
    state = track(state, "а ако колата е 15 000 евро?")
    again = import_request("а ако колата е 15 000 евро?", state, TODAY)
    assert again and (again["price"], again["currency"]) == (15000.0, "EUR")

    # Телефон след сметката не пуска калкулатора.
    phone = "Телефонът ми е +359 888 123 456, звънни ми"
    assert import_request(phone, track(state, phone), TODAY) is None
    assert import_request("а ако е 15 000 евро?", track(None, "а ако е 15 000 евро?"), TODAY) is None, "без предишна сметка няма какво да се преизчисли"
    assert import_fields({"year": 2020, "repair": 1000.0, "repair_currency": "BGN"}, TODAY) == {
        "vehicle_age_years": 6, "repair": 1000.0, "cost_currencies": {"repair": "BGN"}
    }


def test_two_turns_in_one_conversation_recompute_the_import(client, auth_header, fake_db, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Ето сметката.", "Ето новата сметка.")
    first = ask(client, auth_header, "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?")
    assert first["tools_used"] == ["calculate_car_import"]
    session = first["session_id"]

    second = ask(client, auth_header, "а ако колата е 15 000 евро?", session_id=session)
    assert second["tools_used"] == ["calculate_car_import"] and second["reply"] == "Ето новата сметка."
    runs = [row["arguments"] for row in fake_db.tool_audit if row["tool_name"] == "calculate_car_import"]
    assert [(run["origin"], run["price"], run["currency"]) for run in runs] == [("usa", 12000.0, "USD"), ("usa", 15000.0, "EUR")]
    prompt = "\n".join(item["content"] for item in script.prompts[-1])
    assert "Параметри от разговора: цена 15 000 евро, от САЩ (променено сега: цена)" in prompt
    assert "Готова сметка от калкулатора" in prompt

    from uuid import UUID

    stored = fake_db.get_session_params(UUID(session))
    assert stored["values"]["price"] == 15000.0 and stored["import"]["origin"] == "usa"
    assert [row["key"] for row in stored["history"]][-2:] == ["price", "currency"]


def test_the_prompt_after_an_apartment_names_the_cars_price(client, auth_header, fake_db, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Ето сметката.", "За апартамента…", "Ето сметката от Германия.")
    session = ask(client, auth_header, "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?")["session_id"]
    assert ask(client, auth_header, "А апартамент в София за 90 000 евро?", session_id=session)["tools_used"] == []
    body = ask(client, auth_header, "а ако колата е от Германия?", session_id=session)
    assert body["tools_used"] == ["calculate_car_import"]
    runs = [row["arguments"] for row in fake_db.tool_audit if row["tool_name"] == "calculate_car_import"]
    assert [(run["origin"], run["price"], run["currency"]) for run in runs] == [("usa", 12000.0, "USD"), ("germany", 12000.0, "USD")]
    prompt = "\n".join(item["content"] for item in script.prompts[-1])
    assert "Параметри от разговора: цена 12 000 долара, от Германия, град София" in prompt
    assert "цена 90 000 евро" not in prompt and prompt.count("Параметри от разговора:") == 1


# Обикновен разговор в агенцията: поздрави, съвети, обяви, банка, телефони, ЕГН, модели коли, дати, часове, проценти,
# цени на квадрат, минали сделки, избори с „или“. Нито едно от тях не е параметър на вноса и не пуска калкулатора.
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
    "Нотариусът е на бул. Витоша 15, ет. 2, в 11:00.",
    "Имаме 350 клиенти в базата и 120 активни обяви.",
    "Да, 350 000 души живеят там, пазарът е активен.",
    "Мерси, 1000 поздрави!",
    "Капарото е 5 000 евро, остатъкът при нотариуса.",
    "Наемът е 650 евро на месец плюс консумативи.",
    "Доходът ми е 3 500 лв., жена ми взима 2 800 лв.",
    "Платих 3000 лв. капаро, остават 57 000.",
    "Готово, записах 14:30 в сряда.",
    "Къщата е на 2 етажа, 2-етажна е и съседната.",
    "Имаме 3 оферти: двустаен в Люлин, тристаен в Младост",
)


@pytest.mark.parametrize("message", EVERYDAY_CHAT)
def test_everyday_agency_chat_changes_nothing(message) -> None:
    question = "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?"
    state = track(None, question)
    remember_import(state, import_request(question, state))
    stated = extract(message, TODAY)
    assert not (set(stated) & (IMPORT_TRIGGERS | {"age_years"})), f"{message!r} -> {stated}"
    assert import_request(message, track(state, message), TODAY) is None, message


def test_a_statement_about_another_car_is_left_to_the_model() -> None:
    """A statement names a car without asking anything: the model decides whether to call the calculator itself."""
    question = "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?"
    state = track(None, question)
    remember_import(state, import_request(question, state))
    for message in (
        "Той кара Mercedes E220 CDI от 2012 г.",
        "Голф 4, 1.9 TDI, 1999 г., 320 000 км, 1 500 евро.",
        "Колата е от 2015 г., 180 000 км, дизел.",
        "Това са 2 300 лева за 3 месеца, нали?",
        "Вчера видях една за 9 000 евро в Пловдив.",
    ):
        assert import_request(message, track(state, message), TODAY) is None, message
    # Въпрос или „а …“ по колата е последващ въпрос и се преизчислява.
    asked = import_request("Струва ли си 9 000 евро?", track(state, "Струва ли си 9 000 евро?"), TODAY)
    assert asked and (asked["price"], asked["currency"], asked["origin"]) == (9000.0, "EUR", "usa")
    moved = import_request("ами ако е от Япония?", track(state, "ами ако е от Япония?"), TODAY)
    assert moved and moved["origin"] == "japan" and moved["price"] == 12000.0


def test_plain_talk_in_the_same_conversation_keeps_the_values(client, auth_header, fake_db, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Добре.", "Разбрах.")
    saves: list[dict] = []
    real_save = fake_db.set_session_params
    monkeypatch.setattr(fake_db, "set_session_params", lambda session_id, params: (saves.append(params), real_save(session_id, params)))
    session = ask(client, auth_header, "Търся апартамент в Габрово до 90 000 евро за 24 месеца")["session_id"]
    assert len(saves) == 1
    body = ask(client, auth_header, "Благодаря, ще помисля.", session_id=session)
    assert body["tools_used"] == []
    assert len(saves) == 1, "нищо не се е променило, редът не се пише наново"
    prompt = "\n".join(item["content"] for item in script.prompts[-1])
    assert "Параметри от разговора: цена 90 000 евро, срок 24 месеца, град Габрово." in prompt
    assert fake_db.get_session_params(uuid4()) == {}


def test_migration_adds_the_column_once() -> None:
    sql = (Path(__file__).resolve().parents[1] / "core" / "migrations" / "011_session_params.sql").read_text(encoding="utf-8")
    assert "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS params JSONB" in sql
