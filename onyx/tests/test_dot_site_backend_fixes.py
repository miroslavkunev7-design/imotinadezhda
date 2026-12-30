"""Site-key activity feed, Dot sections, opt-in teammates, and no tool-name leaks."""

from __future__ import annotations

import json

from fastapi.testclient import TestClient

from core.site_chat import polish_site_answer
from core.site_dot_agents import get_store, reset_stores

HEADERS = {"Authorization": "Bearer test-token"}
SITE = {"Authorization": "Bearer site-only"}


def test_activity_all_accepts_site_key_and_stays_scoped(client: TestClient, settings) -> None:
    settings.onyx_site_token = "site-only"
    reset_stores()
    store = get_store(settings)
    ana = store.create_agent({"name": "Ана сайт"})
    studio = client.post("/api/agents", headers=HEADERS, json={"name": "Студио агент", "memory_scope": "isolated"})
    assert studio.status_code == 200, studio.text
    studio_id = studio.json()["agent"]["id"]
    events = client.app.state.dot_activity
    events.record("default", ana["id"], "system", "info", "Сайт събитие", "за сайта")
    events.record("default", studio_id, "system", "info", "Студио събитие", "не за сайта")

    denied = client.get("/api/dot/activity/all")
    assert denied.status_code == 401

    site = client.get("/api/dot/activity/all", headers=SITE, params={"limit": 50})
    assert site.status_code == 200, site.text
    titles = {row["title"] for row in site.json()["events"]}
    assert "Сайт събитие" in titles
    assert "Студио събитие" not in titles

    studio_feed = client.get("/api/dot/activity/all", headers=HEADERS, params={"limit": 50})
    assert studio_feed.status_code == 200, studio_feed.text
    studio_titles = {row["title"] for row in studio_feed.json()["events"]}
    assert "Сайт събитие" in studio_titles and "Студио събитие" in studio_titles


def test_dot_sections_crud_and_unassign_on_delete(client: TestClient, settings) -> None:
    settings.onyx_site_token = "site-only"
    reset_stores()
    created = client.post("/api/dot/sections", headers=SITE, json={"name": "Брокери", "order": 2})
    assert created.status_code == 200, created.text
    section_id = created.json()["section"]["id"]

    listed = client.get("/api/dot/sections", headers=SITE)
    assert listed.status_code == 200, listed.text
    assert any(row["id"] == section_id and row["name"] == "Брокери" for row in listed.json()["sections"])

    patched = client.patch(f"/api/dot/sections/{section_id}", headers=SITE, json={"name": "Огледи", "order": 1})
    assert patched.status_code == 200, patched.text
    assert patched.json()["section"]["name"] == "Огледи"

    agent = client.post(
        "/api/site-chat/agents/create",
        headers=SITE,
        json={"name": "Вера", "section_id": section_id},
    )
    assert agent.status_code == 200, agent.text
    assert agent.json()["agent"]["section_id"] == section_id
    assert agent.json()["agent"]["teammate_ids"] == []

    gone = client.delete(f"/api/dot/sections/{section_id}", headers=SITE)
    assert gone.status_code == 200, gone.text
    leftover = client.get("/api/site-chat/agents", headers=SITE).json()["agents"]
    vera = next(row for row in leftover if row["name"] == "Вера")
    assert vera["section_id"] in (None, "")
    assert client.get("/api/dot/sections", headers=SITE).json()["sections"] == []


def test_new_dots_start_unlinked_and_all_is_migrated(client: TestClient, settings) -> None:
    settings.onyx_site_token = "site-only"
    reset_stores()
    created = client.post("/api/site-chat/agents/create", headers=SITE, json={"name": "Борис"})
    assert created.status_code == 200, created.text
    agent = created.json()["agent"]
    assert agent["teammate_ids"] == []
    assert agent["linked_ids"] == []
    assert agent["link_all"] is False

    store = get_store(settings)
    path = store.path
    data = json.loads(path.read_text(encoding="utf-8"))
    for row in data["agents"]:
        if row["id"] == agent["id"]:
            row["teammate_ids"] = "all"
            row["linked_ids"] = "all"
            row["link_all"] = True
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    reset_stores()
    migrated = get_store(settings).get_agent(agent["id"])
    assert migrated is not None
    assert migrated["teammate_ids"] == []
    assert migrated["link_all"] is False

    other = client.post("/api/site-chat/agents/create", headers=SITE, json={"name": "Дария"}).json()["agent"]
    blocked = client.post(
        "/api/site-chat/agents/message",
        headers=SITE,
        json={"from_id": agent["id"], "to_id": other["id"], "text": "Провери огледа."},
    )
    assert blocked.status_code == 403

    linked = client.post(
        "/api/site-chat/agents/update",
        headers=SITE,
        json={"id": agent["id"], "teammate_ids": [other["id"]]},
    )
    assert linked.status_code == 200, linked.text
    assert linked.json()["agent"]["teammate_ids"] == [other["id"]]
    sent = client.post(
        "/api/site-chat/agents/message",
        headers=SITE,
        json={"from_id": agent["id"], "to_id": other["id"], "text": "Провери огледа."},
    )
    assert sent.status_code == 200, sent.text
    assert "прие задачата" in sent.json()["reply"]


def test_seeded_dot_can_be_deleted_and_stays_gone(client: TestClient, settings) -> None:
    settings.onyx_site_token = "site-only"
    reset_stores()
    listed = client.get("/api/site-chat/agents", headers=SITE)
    assert listed.status_code == 200, listed.text
    seeded = next(row for row in listed.json()["agents"] if row.get("seeded") or row["id"] == "dot")
    gone = client.post("/api/site-chat/agents/delete", headers=SITE, json={"id": seeded["id"]})
    assert gone.status_code == 200, gone.text
    assert gone.json()["deleted"] == seeded["id"]

    reset_stores()
    again = get_store(settings)
    again.seed_agents()
    ids = {row["id"] for row in again.list_agents()}
    assert seeded["id"] not in ids
    listed_again = client.get("/api/site-chat/agents", headers=SITE).json()["agents"]
    assert all(row["id"] != seeded["id"] for row in listed_again)


def test_tool_names_and_empty_failures_never_reach_the_user() -> None:
    leaked = {"role": "assistant", "content": "documents.translate"}
    polish_site_answer(leaked, [])
    assert "documents.translate" not in (leaked["content"] or "")
    assert "documents.find" not in (leaked["content"] or "")
    assert leaked["content"]

    mixed = {"role": "assistant", "content": "Преводът е готов. documents.find"}
    polish_site_answer(mixed, [])
    assert "documents.find" not in mixed["content"]
    assert "Преводът е готов" in mixed["content"]

    empty = {"role": "assistant", "content": "неуспешно"}
    polish_site_answer(empty, [])
    assert empty["content"]
    assert empty["content"].strip().lower() != "неуспешно"

    unread = {"role": "assistant", "content": "documents.translate failed: unreadable file"}
    polish_site_answer(unread, [])
    assert "documents.translate" not in unread["content"]
    assert "прочете" in unread["content"]
