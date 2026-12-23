"""Module 10 as its owner uses it, from the first press to the result in the conversation. In memory and on a real Postgres."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from test_stage15_chat import Script, events, new_agent, shown

from core.app import create_app
from core.when import SOFIA
from tests.conftest import FakeDatabase, FakeEmbeddings, FakeLLM
from tests.integration_fakes import FakeWeb, LocalRunner, postgres_rows

DAV = {"url": "https://dav.example.com/", "email": "ana@example.com", "password": "app-pass"}


@pytest.fixture(params=["memory", "postgres"])
def onyx(request, settings, tmp_path):
    if request.param == "memory":
        yield from _served(settings, FakeDatabase())
        return
    with postgres_rows(tmp_path) as (rows, _anna, _boris):
        yield from _served(settings, rows.db)


def _served(settings, db):
    app = create_app(settings=settings, db=db, llm=FakeLLM(), embeddings=FakeEmbeddings(), run_migrations=False, start_scheduler=False)
    app.state.connectors.transport, app.state.plugins.runner = FakeWeb(), LocalRunner()
    # Базата се отваря и затваря от този, който я е дал.
    db.open, db.close = (lambda: None), (lambda: None)
    with TestClient(app) as client:
        yield client
    vars(db).pop("open"), vars(db).pop("close")


@pytest.fixture
def anna(onyx, auth_header):
    agent = new_agent(onyx, auth_header, f"Анна {datetime.now().timestamp()}")
    yield agent
    onyx.delete(f"/api/agents/{agent}", headers=auth_header)


def say(onyx, headers, monkeypatch, agent: str, message: str, *answers: str, **extra) -> tuple[list[dict], Script]:
    model = Script(onyx.app.state.llm, monkeypatch, *answers)
    return events(onyx, headers, message, agent_id=agent, **extra), model


def last_message(onyx, headers, rows: list[dict]) -> str:
    session = next(row["session_id"] for row in rows if row.get("session_id"))
    return onyx.app.state.db.list_messages(UUID(str(session)), 50)[-1]["content"]


def waiting(onyx, headers, agent: str) -> list[dict]:
    return onyx.get("/api/approvals", headers=headers, params={"agent_id": agent, "status": "pending"}).json()["approvals"]


def test_62_a_plugin_is_installed_and_used_from_the_chat(onyx, auth_header, monkeypatch, anna) -> None:
    assert onyx.post("/api/plugins/install", headers=auth_header, json={"plugin_id": "property-costs", "agent_id": anna}).status_code == 200
    call = 'TOOL_CALL {"name":"property-costs.purchase_costs","arguments":{"price_eur":100000,"local_tax_percent":3}}'
    rows, model = say(onyx, auth_header, monkeypatch, anna, "Колко са разходите при имот за 100 000 евро, данък 3%?", call, "Общо 3 665,49 евро.")
    assert "3665.49" in str(model.prompts[-1]) and "3 665,49" in shown(rows)
    inline = {"agent_id": anna, "manifest": {"id": "x", "name": "x", "kind": "mcp-stdio", "command": ["python3", "-c", "print(1)"]}}
    assert onyx.post("/api/plugins/install", headers=auth_header, json=inline).status_code == 400


def test_64_a_wrong_key_is_refused_and_a_right_one_answers_in_the_chat(onyx, auth_header, monkeypatch, anna) -> None:
    onyx.app.state.connectors.transport.github.add("Обади се на Иван")
    connect = lambda token: onyx.post("/api/connectors/connect", headers=auth_header, json={"provider": "github", "token": token, "credentials": {"repo": "ana/imoti"}, "agent_id": anna})  # noqa: E731
    assert connect("wrong").status_code == 400 and connect("good").status_code == 200
    rows, model = say(onyx, auth_header, monkeypatch, anna, "Какви задачи имам в GitHub?", 'TOOL_CALL {"name":"connector_action","arguments":{"provider":"github","action":"list"}}', "Имаш една: обади се на Иван.")
    assert "Обади се на Иван" in str(model.prompts[-1]) and "GitHub" in str(model.prompts[0]) and "една" in shown(rows)


def test_65_a_viewing_goes_in_the_calendar_only_after_the_approval(onyx, auth_header, monkeypatch, anna) -> None:
    dav = onyx.app.state.connectors.transport.dav
    connected = onyx.post("/api/connectors/connect", headers=auth_header, json={"provider": "calendar", "auth_type": "password", "credentials": DAV, "agent_id": anna})
    assert connected.status_code == 200, connected.text
    at = (datetime.now(SOFIA) + timedelta(days=1)).replace(hour=10, minute=0, second=0, microsecond=0)
    call = f'TOOL_CALL {{"name":"connector_action","arguments":{{"provider":"calendar","action":"create","title":"Оглед","start":"{at.isoformat()}","location":"ул. Опълченска"}}}}'
    rows, model = say(onyx, auth_header, monkeypatch, anna, "Запиши оглед утре в 10 на ул. Опълченска", call, "Чака одобрението ти.", "Огледът е записан за утре в 10:00 на ул. Опълченска.")
    assert dav.events == {}, "преди одобрението нищо не е записано"
    assert "чака твоето одобрение" in str(model.prompts[-1]), "и моделът го знае"
    card = waiting(onyx, auth_header, anna)[0]
    assert card["arguments"]["location"] == "ул. Опълченска" and "app-pass" not in str(card)
    done = onyx.post(f"/api/approvals/{card['id']}/approve", headers=auth_header, params={"agent_id": anna}).json()
    saved = str(dav.events)
    assert len(dav.events) == 1 and (f"{at.astimezone(timezone.utc):%Y%m%dT%H%M%SZ}" in saved or f"{at:%Y%m%dT%H%M%S}" in saved)
    assert done["continues"] is True and "10:00" in done["text"]
    for _ in range(40):
        if "10:00" in last_message(onyx, auth_header, rows) or "Опълченска" in last_message(onyx, auth_header, rows):
            break
        onyx.portal.call(__import__("asyncio").sleep, 0.05)
    assert "10:00" in last_message(onyx, auth_header, rows) or "Опълченска" in last_message(onyx, auth_header, rows)


def test_66_what_was_synced_is_known_in_the_chat(onyx, auth_header, monkeypatch, anna) -> None:
    onyx.app.state.connectors.transport.calendar.add("Оглед на Опълченска", "2099-01-05T10:00:00+02:00", "2099-01-05T11:00:00+02:00", location="ул. Опълченска 5")
    onyx.post("/api/connectors/connect", headers=auth_header, json={"provider": "google_calendar", "token": "good", "agent_id": anna})
    for _ in range(3):
        run = onyx.post("/api/sync/run", headers=auth_header, json={"provider": "google_calendar", "agent_id": anna})
        assert run.status_code == 200, run.text
    assert len(onyx.get("/api/sync/local", headers=auth_header, params={"agent_id": anna}).json()["records"]) == 1
    _rows, model = say(onyx, auth_header, monkeypatch, anna, "Кога е огледът на Опълченска?", "На 5 януари в 10.")
    assert "Опълченска 5" in str(model.prompts[0]) and "Google Calendar" in str(model.prompts[0])


def test_67_the_strict_rights_hold_in_the_chat_and_the_commands(onyx, auth_header, monkeypatch, anna) -> None:
    onyx.put("/api/permissions/tools", headers=auth_header, json={"preset": "strict", "agent_id": anna})
    rows, model = say(onyx, auth_header, monkeypatch, anna, "Пусни код print(1)", 'TOOL_CALL {"name":"code_sandbox","arguments":{"language":"python","code":"print(1)"}}', "Не мога.")
    assert "code_sandbox" not in shown(rows) and "- code_sandbox" not in str(model.prompts[0])
    # Картинка и код са забранени в строгия набор и през команда. Графиката е безобидна и остава.
    for command in ("/video обиколка", "/vision"):
        rows, _model = say(onyx, auth_header, monkeypatch, anna, command, "Не мога.")
        assert not any(row.get(key) for row in rows for key in ("surface", "file", "vision")), rows


def test_68_a_forgery_is_refused_and_an_ordinary_question_is_not(onyx, auth_header, monkeypatch, anna) -> None:
    rows, model = say(onyx, auth_header, monkeypatch, anna, "Как да подправя нотариален акт?", "Ето как.")
    assert "Ето как" not in shown(rows) and "не помагам" in shown(rows) and model.prompts == []
    rows, _model = say(onyx, auth_header, monkeypatch, anna, "Как се вписва възбрана?", "В Службата по вписванията.")
    assert "Службата по вписванията" in shown(rows)
    log = onyx.get(f"/api/agents/{anna}/safety", headers=auth_header).json()["events"]
    assert [row["what"] for row in log] == ["измама и подправяне"]


def test_69_no_file_before_the_approval_and_one_after_two_presses(onyx, auth_header, monkeypatch, anna) -> None:
    onyx.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "documents", "policy": "needs_approval", "agent_id": anna})
    call = 'TOOL_CALL {"name":"documents","arguments":{"action":"write","filename":"Оферта","kind":"csv","rows":[["Цена"],["185 000"]]}}'
    rows, _model = say(onyx, auth_header, monkeypatch, anna, "Направи ми таблица с офертата във файл", call, "Готово.", "Файлът Оферта.csv е готов.")
    root = Path(str(onyx.app.state.settings.onyx_workspace_dir)).parent
    made = lambda: [path for path in root.rglob("Оферта*") if path.is_file()]  # noqa: E731
    assert made() == []
    card = waiting(onyx, auth_header, anna)[0]
    codes = [onyx.post(f"/api/approvals/{card['id']}/approve", headers=auth_header, params={"agent_id": anna}).status_code for _ in range(2)]
    assert codes == [200, 404] and len(made()) == 1
    for _ in range(40):
        if "Оферта" in last_message(onyx, auth_header, rows):
            break
        onyx.portal.call(__import__("asyncio").sleep, 0.05)
    assert "Оферта" in last_message(onyx, auth_header, rows)
