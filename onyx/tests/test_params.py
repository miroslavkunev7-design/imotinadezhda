"""Parameters with units: read from Bulgarian text, kept per conversation, changed one at a time, fed to the calculator."""

from datetime import date
from pathlib import Path
from uuid import uuid4

import pytest

from core.params import bg_day, extract, format_number, import_fields, import_request, merge, params_prompt, remember_import, track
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
    ],
)
def test_bulgarian_phrasings_are_read(message, expected) -> None:
    assert extract(message, TODAY) == expected


@pytest.mark.parametrize(
    "message",
    ["жена ми е на 35 години", "0888 123 456 е телефонът ми", "Тел. 0888 123456", "Здрасти, как си?", "виж стр. 12 и чл. 45", "BMW X5"],
)
def test_numbers_that_are_no_parameter_are_left_alone(message) -> None:
    assert extract(message, TODAY) == {}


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


def test_a_follow_up_recomputes_the_import_with_the_rest_remembered() -> None:
    state = track(None, "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?")
    first = import_request("Колко ще ми излезе BMW X5 от САЩ за 12 000 $?", state)
    assert first and (first["origin"], first["price"], first["currency"]) == ("usa", 12000.0, "USD")
    remember_import(state, first)

    state = track(state, "а ако колата е 15 000 евро?")
    again = import_request("а ако колата е 15 000 евро?", state, TODAY)
    assert again and (again["origin"], again["price"], again["currency"]) == ("usa", 15000.0, "EUR")

    state = track(state, "а от Германия?")
    moved = import_request("а от Германия?", state, TODAY)
    assert moved and moved["origin"] == "germany" and moved["price"] == 15000.0 and "platform" not in moved

    state = track(state, "ако я купя на фирма?")
    company = import_request("ако я купя на фирма?", state, TODAY)
    assert company and company["buyer"] == "company" and company["origin"] == "germany"

    assert import_request("Благодаря!", track(state, "Благодаря!"), TODAY) is None
    assert import_request("А апартамент в София за 90 000 евро?", track(state, "А апартамент в София за 90 000 евро?"), TODAY) is None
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


def test_plain_talk_in_the_same_conversation_keeps_the_values(client, auth_header, fake_db, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Добре.", "Разбрах.")
    session = ask(client, auth_header, "Търся апартамент в Габрово до 90 000 евро за 24 месеца")["session_id"]
    body = ask(client, auth_header, "Благодаря, ще помисля.", session_id=session)
    assert body["tools_used"] == []
    prompt = "\n".join(item["content"] for item in script.prompts[-1])
    assert "Параметри от разговора: цена 90 000 евро, срок 24 месеца, град Габрово." in prompt
    assert fake_db.get_session_params(uuid4()) == {}


def test_migration_adds_the_column_once() -> None:
    sql = (Path(__file__).resolve().parents[1] / "core" / "migrations" / "011_session_params.sql").read_text(encoding="utf-8")
    assert "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS params JSONB" in sql
