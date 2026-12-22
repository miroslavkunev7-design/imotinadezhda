"""The integration rows behave the same in memory and in a real Postgres (when ONYX_TEST_DATABASE_URL points to one)."""

from __future__ import annotations

import os
from urllib.parse import urlparse
from uuid import uuid4

import pytest

from core.config import Settings
from core.db import Database
from core.integration_rows import IntegrationRows

URL = os.environ.get("ONYX_TEST_DATABASE_URL", "")


@pytest.fixture(params=["memory", "postgres"])
def rows(request, tmp_path):
    if request.param == "memory":
        yield IntegrationRows(), str(uuid4()), str(uuid4())
        return
    if not URL:
        pytest.skip("няма тестов Postgres")
    where = urlparse(URL)
    db = Database(
        Settings(
            postgres_host=where.hostname, postgres_port=where.port, postgres_user=where.username,
            postgres_password=where.password or "x", postgres_db=where.path[1:], onyx_workspace_dir=tmp_path,
        )
    )
    db.open()
    db.apply_migrations()
    db.apply_migrations()  # всеки старт на сървъра ги пуска наново
    made = [db.create_agent(_agent(f"Проба {uuid4().hex[:8]}")) for _ in range(2)]
    yield IntegrationRows(db), str(made[0]["id"]), str(made[1]["id"])
    for agent in made:
        db.delete_agent(str(agent["id"]))
    db.close()


def _agent(name: str) -> dict:
    return {
        "name": name, "slug": name, "icon": "agent", "role": "custom", "system_prompt": "x", "default_mode": "ops",
        "default_depth": "auto", "allowed_tools": [], "memory_scope": "shared", "is_default": False,
    }


def test_each_agent_has_its_own_connection_and_a_second_save_replaces_it(rows) -> None:
    store, anna, boris = rows
    values = {"provider": "github", "auth_type": "pat", "status": "connected", "secret_ciphertext": "x"}
    store.put("agent_connectors", anna, **values, account_label="Анна")
    store.put("agent_connectors", boris, **values, account_label="Борис")
    store.put("agent_connectors", anna, **values, account_label="Анна 2")
    assert [row["account_label"] for row in store.find("agent_connectors", anna)] == ["Анна 2"]
    assert store.drop("agent_connectors", boris, provider="github") == 1
    assert store.one("agent_connectors", boris, provider="github") is None
    assert store.one("agent_connectors", anna, provider="github")["account_label"] == "Анна 2"


def test_mail_and_calendar_are_accepted_providers(rows) -> None:
    store, anna, _boris = rows
    for provider, auth in (("mail", "password"), ("calendar", "ics")):
        store.put("agent_connectors", anna, provider=provider, auth_type=auth, status="connected", secret_ciphertext="x")
    assert {row["provider"] for row in store.find("agent_connectors", anna)} == {"mail", "calendar"}


def test_record_takes_its_links_and_conflicts_with_it(rows) -> None:
    store, anna, _boris = rows
    record = store.add("agent_sync_records", anna, title="Оглед", content_hash="1", share_with=["github"], meta={"start": "10:00"})
    assert record["share_with"] == ["github"] and record["meta"] == {"start": "10:00"} and record["deleted_at"] is None
    link = {"provider": "github", "record_id": record["id"], "remote_id": "7", "content_hash": "1"}
    store.put("agent_sync_links", anna, **link)
    store.put("agent_sync_links", anna, **{**link, "content_hash": "2"})
    assert [row["content_hash"] for row in store.find("agent_sync_links", anna, order="id")] == ["2"]
    store.add("agent_sync_conflicts", anna, provider="github", record_id=record["id"], remote_id="7", local_json={"a": 1}, remote_json={})
    changed = store.change("agent_sync_records", anna, {"id": record["id"]}, previous=[{"body": "старо"}])
    assert changed[0]["previous"] == [{"body": "старо"}]
    store.drop("agent_sync_records", anna, id=record["id"])
    assert not store.find("agent_sync_links", anna, order="id") and not store.find("agent_sync_conflicts", anna)


def test_a_sign_in_state_works_once(rows) -> None:
    store, anna, _boris = rows
    state = uuid4().hex
    store.add("agent_oauth_states", anna, state=state, provider="gmail", secret_ciphertext="x")
    assert store.take_state(state)["agent_id"] == anna
    assert store.take_state(state) is None


def test_newest_first_and_limit(rows) -> None:
    store, anna, boris = rows
    for name in ("първо", "второ", "трето"):
        store.add("safety_events", anna, direction="input", category="fraud", excerpt=name)
    store.add("safety_events", boris, direction="input", category="fraud", excerpt="чуждо")
    assert [row["excerpt"] for row in store.find("safety_events", anna, limit=2)] == ["трето", "второ"]
