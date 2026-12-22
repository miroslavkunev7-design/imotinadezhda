"""#69: whoever approves sees what exactly will happen, in Bulgarian, and after that what came of it."""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from test_stage15_chat import new_agent

from core.approvals import readable
from core.when import SOFIA, settled
from tests.integration_fakes import FakeWeb, LocalRunner

DAV = {"url": "https://dav.example.com/", "email": "ana@example.com", "password": "app-pass"}


@pytest.fixture
def anna(client, auth_header) -> str:
    client.app.state.connectors.transport, client.app.state.plugins.runner = FakeWeb(), LocalRunner()
    return new_agent(client, auth_header, "Анна")


def connect(client, headers, agent: str, provider: str, **body) -> None:
    assert client.post("/api/connectors/connect", headers=headers, json={"provider": provider, "agent_id": agent, **body}).status_code == 200


def act(client, headers, agent: str, provider: str, action: str, **arguments):
    return client.post(f"/api/connectors/{provider}/action", headers=headers, json={"action": action, "arguments": arguments, "agent_id": agent})


def waiting(client, headers, agent: str) -> dict:
    return client.get("/api/approvals", headers=headers, params={"agent_id": agent, "status": "pending"}).json()["approvals"][0]


def approve(client, headers, agent: str, card: dict) -> dict:
    return client.post(f"/api/approvals/{card['id']}/approve", headers=headers, params={"agent_id": agent}).json()


def test_a_meeting_is_shown_with_its_day_and_hour_and_no_inner_names(client, auth_header, anna) -> None:
    connect(client, auth_header, anna, "calendar", auth_type="password", credentials=DAV)
    act(client, auth_header, anna, "calendar", "create", title="Оглед", start="утре в 10", location="ул. Крива 1")
    card = waiting(client, auth_header, anna)
    tomorrow = datetime.now(SOFIA) + timedelta(days=1)
    said = {row["label"]: row["text"] for row in card["details"]}
    assert card["title"] == "Календар: създаване"
    assert said == {"Заглавие": "Оглед", "Начало": f"{tomorrow:%d.%m.%Y}, 10:00", "Място": "ул. Крива 1"}


def test_tomorrow_stays_the_same_day_when_the_approval_comes_after_midnight() -> None:
    late = datetime(2027, 1, 4, 23, 50, tzinfo=SOFIA)
    call = settled({"provider": "calendar", "arguments": {"title": "Оглед", "start": "утре в 10", "end": "11:30"}}, late)
    assert call["arguments"] == {"title": "Оглед", "start": "2027-01-05T10:00:00+02:00", "end": "2027-01-05T11:30:00+02:00"}
    assert settled({"start": "някой ден"}, late) == {"start": "някой ден"}, "неразбраното се пита после"


def test_what_will_be_deleted_is_named_to_the_person_and_not_to_the_model(client, auth_header, anna) -> None:
    connect(client, auth_header, anna, "google_calendar", token="good")
    web = client.app.state.connectors.transport
    event = web.calendar.add("Нотариус с Иванови", "2027-01-05T10:00:00+02:00", "2027-01-05T11:00:00+02:00")
    answer = act(client, auth_header, anna, "google_calendar", "delete", id=event)
    assert answer.status_code == 202 and "Иванови" not in answer.json()["detail"], "чужд текст не отива в отговора към модела"
    card = waiting(client, auth_header, anna)
    assert "Нотариус с Иванови, 05.01.2027, 10:00" in card["reason"] and event not in str(card["details"])
    assert event in web.calendar.events and approve(client, auth_header, anna, card)["result"]["ok"] and web.calendar.events[event].get("status") == "cancelled"


def test_a_call_that_needs_no_approval_asks_the_service_nothing_more(client, auth_header, anna) -> None:
    connect(client, auth_header, anna, "google_calendar", token="good")
    web = client.app.state.connectors.transport
    event = web.calendar.add("Оглед", "2027-01-05T10:00:00+02:00", "2027-01-05T11:00:00+02:00")
    client.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "connector_action", "policy": "blocked", "agent_id": anna})
    before = len(web.calls)
    assert act(client, auth_header, anna, "google_calendar", "delete", id=event).status_code == 403 and len(web.calls) == before


def test_a_plugin_waits_under_its_own_name_and_its_answer_is_told(client, auth_header, anna) -> None:
    client.post("/api/plugins/install", headers=auth_header, json={"plugin_id": "property-costs", "agent_id": anna})
    call = lambda: client.post("/api/plugins/property-costs/call", headers=auth_header, json={"tool": "purchase_costs", "arguments": {"price_eur": "100000", "local_tax_percent": "3"}, "agent_id": anna})  # noqa: E731
    assert "Общо в евро: 3 665,49" in call().json()["text"]
    client.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "plugin:property-costs:purchase_costs", "policy": "needs_approval", "agent_id": anna})
    assert call().status_code == 202
    card = waiting(client, auth_header, anna)
    assert card["title"] == "Разходи при покупка на имот: разходи при покупка" and card["reason"] == "настроено е да пита всеки път"
    assert card["details"][0] == {"label": "Цена на имота в евро", "text": "100000"}
    assert "purchase_costs" not in card["title"] + str(card["details"])
    assert "Общо в евро: 3 665,49" in approve(client, auth_header, anna, card)["text"]


def test_a_list_that_was_approved_is_really_shown(client, auth_header, anna) -> None:
    connect(client, auth_header, anna, "github", token="good", credentials={"repo": "ana/imoti"})
    client.app.state.connectors.transport.github.add("Обади се на Иван", "за двустайния")
    client.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "connector_action", "policy": "needs_approval", "agent_id": anna})
    act(client, auth_header, anna, "github", "list")
    text = approve(client, auth_header, anna, waiting(client, auth_header, anna))["text"]
    assert text.startswith("GitHub:") and "Обади се на Иван" in text and "за двустайния" in text


def test_any_answer_is_readable() -> None:
    value = {"valid": True, "rows": [{"Вид": "Тристаен", "Цена": 185000}], "note": "", "total_eur": 3665.5}
    assert readable(value).splitlines() == ["Вярно: да", "Редове:", "  • Вид: Тристаен", "    Цена: 185 000", "Бележка: няма", "Общо в евро: 3 665,50"]
