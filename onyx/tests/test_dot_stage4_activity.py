"""Stage 4 DOT backend: activity feed, unread state, and native proactivity gates."""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

from core.dot_activity import can_emit_proactive_alert, in_quiet_hours
from tests.integration_fakes import FakeWeb

HEADERS = {"Authorization": "Bearer test-token"}
SOFIA = ZoneInfo("Europe/Sofia")
GITHUB = {"provider": "github", "auth_type": "pat", "token": "good", "credentials": {"repo": "ana/imoti"}}


def _agent(client: TestClient, name: str) -> str:
    created = client.post("/api/agents", headers=HEADERS, json={"name": name, "memory_scope": "isolated"})
    assert created.status_code == 200, created.text
    return created.json()["agent"]["id"]


def _feed(client: TestClient, dot: str, **params) -> dict:
    response = client.get(f"/api/dot/{dot}/activity", headers=HEADERS, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_quiet_hours_wrap_midnight_in_sofia() -> None:
    assert in_quiet_hours(datetime(2026, 12, 28, 22, 0, tzinfo=SOFIA), "22:00", "08:00", "Europe/Sofia")
    assert in_quiet_hours(datetime(2026, 12, 28, 23, 30, tzinfo=SOFIA), "22:00", "08:00", "Europe/Sofia")
    assert in_quiet_hours(datetime(2026, 12, 29, 7, 59, tzinfo=SOFIA), "22:00", "08:00", "Europe/Sofia")
    assert not in_quiet_hours(datetime(2026, 12, 29, 8, 0, tzinfo=SOFIA), "22:00", "08:00", "Europe/Sofia")
    assert not in_quiet_hours(datetime(2026, 12, 28, 15, 0, tzinfo=SOFIA), "22:00", "08:00", "Europe/Sofia")
    utc_night = datetime(2026, 12, 28, 21, 0, tzinfo=ZoneInfo("UTC"))  # 23:00 Europe/Sofia
    assert in_quiet_hours(utc_night, "22:00", "08:00", "Europe/Sofia")


def test_task_run_handoff_and_proactive_check_write_activity(client: TestClient) -> None:
    ana = _agent(client, "Ана")
    boris = _agent(client, "Борис")
    task = client.post(
        f"/api/dot/{ana}/tasks",
        headers=HEADERS,
        json={
            "title": "Сутрешни обяви",
            "criteria": "провери новите обяви в Лозенец",
            "schedule_type": "daily",
            "schedule_expr": "09:00",
        },
    )
    assert task.status_code == 200, task.text
    ran = client.post(f"/api/dot/{ana}/tasks/{task.json()['task']['id']}/run", headers=HEADERS)
    assert ran.status_code == 200, ran.text

    handed = client.post(
        f"/api/agents/{boris}/message",
        headers=HEADERS,
        json={"from_dot_id": ana, "content": "Клиентът Иван иска оглед в събота.", "share_facts": True},
    )
    assert handed.status_code == 200, handed.text

    listing = client.post(f"/api/dot/{ana}/lists", headers=HEADERS, json={"title": "Огледи"})
    assert listing.status_code == 200, listing.text
    item = client.post(
        f"/api/dot/{ana}/lists/{listing.json()['list']['id']}/items",
        headers=HEADERS,
        json={"text": "обади се на Иван"},
    )
    assert item.status_code == 200, item.text

    checked = client.post(f"/api/dot/{ana}/proactivity/check", headers=HEADERS, json={"emit": True})
    assert checked.status_code == 200, checked.text
    body = checked.json()
    assert body["digest"]["unchecked_items"]
    if body["allowed"]:
        assert body["emitted"]["event_type"] == "proactive_alert"
        assert "Иван" in (body["emitted"]["summary"] or "") or body["digest"]["recent_runs"]

    feed = _feed(client, ana)
    types = {row["event_type"] for row in feed["events"]}
    assert "task_run" in types
    assert "handoff_out" in types
    if body["allowed"]:
        assert "proactive_alert" in types
    assert feed["unread_count"] >= 2
    assert all(row["dot_id"] == ana for row in feed["events"])

    incoming = _feed(client, boris)
    assert any(row["event_type"] == "handoff_in" for row in incoming["events"])
    assert all(row["dot_id"] == boris for row in incoming["events"])


def test_plugin_connect_and_disconnect_are_logged(client: TestClient) -> None:
    client.app.state.connectors.transport = FakeWeb()
    dot = _agent(client, "Вера")
    connected = client.post("/api/dot/plugins/github/connect", headers=HEADERS, json={**GITHUB, "agent_id": dot})
    assert connected.status_code == 200, connected.text
    gone = client.post("/api/dot/plugins/github/disconnect", headers=HEADERS, params={"agent_id": dot})
    assert gone.status_code == 200, gone.text
    events = [row for row in _feed(client, dot)["events"] if row["event_type"] == "plugin_event"]
    actions = {row["metadata_json"].get("action") for row in events}
    assert "connect" in actions
    assert "disconnect" in actions


def test_unread_counts_and_mark_read_single_and_bulk(client: TestClient) -> None:
    dot = _agent(client, "Георги")
    store = client.app.state.dot_activity
    first = store.record("default", dot, "system", "info", "едно", "първо")
    second = store.record("default", dot, "system", "info", "две", "второ")
    third = store.record("default", dot, "system", "warning", "три", "трето")
    feed = _feed(client, dot)
    assert feed["unread_count"] == 3
    unread = _feed(client, dot, unread_only=True)
    assert len(unread["events"]) == 3

    one = client.post(
        f"/api/dot/{dot}/activity/mark-read",
        headers=HEADERS,
        json={"event_ids": [first["id"]]},
    )
    assert one.status_code == 200, one.text
    assert one.json()["unread_count"] == 2
    leftover = _feed(client, dot, unread_only=True)
    ids = {row["id"] for row in leftover["events"]}
    assert first["id"] not in ids
    assert {second["id"], third["id"]} <= ids

    bulk = client.post(f"/api/dot/{dot}/activity/mark-read", headers=HEADERS, json={})
    assert bulk.status_code == 200, bulk.text
    assert bulk.json()["unread_count"] == 0
    assert _feed(client, dot)["unread_count"] == 0
    assert _feed(client, dot, unread_only=True)["events"] == []


def test_unified_feed_is_cross_dot_and_tenant_isolated(client: TestClient) -> None:
    ana = _agent(client, "Дария")
    boris = _agent(client, "Емил")
    store = client.app.state.dot_activity
    store.record("default", ana, "system", "info", "Ана събитие", "за Ана")
    store.record("default", boris, "system", "info", "Емил събитие", "за Емил")
    store.record("other-tenant", ana, "system", "error", "чужд tenant", "не трябва да се вижда")

    unified = client.get("/api/dot/activity/all", headers=HEADERS, params={"limit": 50})
    assert unified.status_code == 200, unified.text
    payload = unified.json()
    titles = {row["title"] for row in payload["events"]}
    dots = {row["dot_id"] for row in payload["events"]}
    assert "Ана събитие" in titles and "Емил събитие" in titles
    assert ana in dots and boris in dots
    assert "чужд tenant" not in titles
    assert payload["unread_count"] >= 2

    other = client.get(
        "/api/dot/activity/all",
        headers={**HEADERS, "X-Onyx-Tenant": "other-tenant"},
    )
    assert other.status_code == 200, other.text
    other_titles = {row["title"] for row in other.json()["events"]}
    assert "чужд tenant" in other_titles
    assert "Ана събитие" not in other_titles
    assert "Емил събитие" not in other_titles

    hidden = client.get(
        f"/api/dot/{ana}/activity",
        headers={**HEADERS, "X-Onyx-Tenant": "other-tenant"},
    )
    assert hidden.status_code == 200
    assert all(row["title"] != "Ана събитие" for row in hidden.json()["events"])
    stolen = client.post(
        f"/api/dot/{boris}/activity/mark-read",
        headers={**HEADERS, "X-Onyx-Tenant": "other-tenant"},
        json={},
    )
    assert stolen.status_code == 200
    still = _feed(client, boris)
    assert still["unread_count"] >= 1


def test_proactivity_defaults_and_update(client: TestClient) -> None:
    dot = _agent(client, "Живко")
    defaults = client.get(f"/api/dot/{dot}/proactivity", headers=HEADERS)
    assert defaults.status_code == 200, defaults.text
    prefs = defaults.json()["prefs"]
    assert prefs["proactivity_level"] == "balanced"
    assert prefs["quiet_hours_start"] == "22:00"
    assert prefs["quiet_hours_end"] == "08:00"
    assert prefs["timezone"] == "Europe/Sofia"
    assert prefs["daily_cap"] == 10
    assert prefs["allow_task_alerts"] is True

    updated = client.put(
        f"/api/dot/{dot}/proactivity",
        headers=HEADERS,
        json={
            "proactivity_level": "high",
            "quiet_hours_start": "23:00",
            "quiet_hours_end": "07:00",
            "timezone": "Europe/Sofia",
            "allow_task_alerts": False,
            "allow_handoff_alerts": True,
            "allow_suggestions": True,
            "daily_cap": 3,
        },
    )
    assert updated.status_code == 200, updated.text
    prefs = updated.json()["prefs"]
    assert prefs["proactivity_level"] == "high"
    assert prefs["quiet_hours_start"] == "23:00"
    assert prefs["daily_cap"] == 3
    assert prefs["allow_task_alerts"] is False
    again = client.get(f"/api/dot/{dot}/proactivity", headers=HEADERS).json()["prefs"]
    assert again["proactivity_level"] == "high"


def test_proactivity_off_quiet_hours_and_daily_cap(client: TestClient) -> None:
    dot = _agent(client, "Захари")
    store = client.app.state.dot_activity

    off = client.put(
        f"/api/dot/{dot}/proactivity",
        headers=HEADERS,
        json={"proactivity_level": "off"},
    )
    assert off.status_code == 200, off.text
    blocked = client.post(f"/api/dot/{dot}/proactivity/check", headers=HEADERS, json={"emit": True})
    assert blocked.status_code == 200, blocked.text
    assert blocked.json()["allowed"] is False
    assert blocked.json()["emitted"] is None
    assert "изключена" in blocked.json()["reason"]
    assert can_emit_proactive_alert("default", dot, datetime(2026, 12, 28, 15, 0, tzinfo=SOFIA)) is False

    client.put(
        f"/api/dot/{dot}/proactivity",
        headers=HEADERS,
        json={
            "proactivity_level": "balanced",
            "quiet_hours_start": "22:00",
            "quiet_hours_end": "08:00",
            "timezone": "Europe/Sofia",
            "daily_cap": 10,
            "allow_suggestions": True,
        },
    )
    night = datetime(2026, 12, 28, 23, 15, tzinfo=SOFIA)
    morning = datetime(2026, 12, 29, 7, 30, tzinfo=SOFIA)
    noon = datetime(2026, 12, 28, 12, 0, tzinfo=SOFIA)
    assert store.can_emit("default", dot, night)["allowed"] is False
    assert store.can_emit("default", dot, night)["reason"] == "тихи часове"
    assert store.can_emit("default", dot, morning)["allowed"] is False
    assert can_emit_proactive_alert("default", dot, noon) is True
    night_check = store.check_proactivity(dot, emit=True, now=night)
    assert night_check["allowed"] is False
    assert night_check["emitted"] is None

    client.put(f"/api/dot/{dot}/proactivity", headers=HEADERS, json={"daily_cap": 1, "proactivity_level": "high"})
    first = store.check_proactivity(dot, emit=True, now=noon)
    assert first["allowed"] is True
    assert first["emitted"]["event_type"] == "proactive_alert"
    second = store.check_proactivity(dot, emit=True, now=noon)
    assert second["allowed"] is False
    assert second["reason"] == "достигнат дневен лимит"
    assert second["emitted"] is None
    assert can_emit_proactive_alert("default", dot, noon) is False


def test_stage4_routes_require_auth_and_keep_prior_stages(client: TestClient) -> None:
    denied = client.get("/api/dot/activity/all")
    assert denied.status_code == 401
    missing = client.get("/api/dot/00000000-0000-0000-0000-000000000001/activity", headers=HEADERS)
    assert missing.status_code == 404
    plugins = client.get("/api/dot/plugins", headers=HEADERS)
    assert plugins.status_code == 200
    dot = _agent(client, "Ивайло")
    assert client.get(f"/api/dot/{dot}/history", headers=HEADERS).status_code == 200
    assert client.get(f"/api/dot/{dot}/tasks", headers=HEADERS).status_code == 200
    assert client.get(f"/api/dot/{dot}/activity", headers=HEADERS).status_code == 200
