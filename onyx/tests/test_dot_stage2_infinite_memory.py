"""Stage 2 DOT backend: infinite chat threads, rolling memory, handoff and secret redaction."""

from __future__ import annotations

from fastapi.testclient import TestClient

HEADERS = {"Authorization": "Bearer test-token"}
PASSWORD = "SuperSecret-Login-42"
OTP = "918273"


def _agent(client: TestClient, name: str, scope: str = "isolated") -> str:
    created = client.post("/api/agents", headers=HEADERS, json={"name": name, "memory_scope": scope})
    assert created.status_code == 200, created.text
    return created.json()["agent"]["id"]


def _store(client: TestClient):
    return client.app.state.dot_memory


def test_history_is_cursor_paginated_and_never_resets(client: TestClient) -> None:
    dot = _agent(client, "Ана")
    store = _store(client)
    for index in range(12):
        store.append_turn(dot, f"въпрос {index} за Лозенец", f"отговор {index} за Лозенец")
    first = client.get(f"/api/dot/{dot}/history", headers=HEADERS, params={"limit": 5})
    assert first.status_code == 200, first.text
    body = first.json()
    assert body["total_messages"] == 24
    assert len(body["messages"]) == 5
    assert body["has_more"] is True
    assert body["next_cursor"]
    seqs = [row["seq"] for row in body["messages"]]
    assert seqs == sorted(seqs)
    assert body["messages"][-1]["content"] == "отговор 11 за Лозенец"
    older = client.get(
        f"/api/dot/{dot}/history",
        headers=HEADERS,
        params={"limit": 5, "before_id": body["next_cursor"]},
    )
    assert older.status_code == 200, older.text
    page = older.json()
    assert page["messages"]
    assert page["messages"][-1]["seq"] < body["messages"][0]["seq"]
    assert [row["seq"] for row in page["messages"]] == sorted(row["seq"] for row in page["messages"])
    # A new Studio session still belongs to the same continuous Dot thread.
    chat = client.post(
        "/api/chat",
        headers=HEADERS,
        json={"message": "Продължаваме разговора за Лозенец", "agent_id": dot, "stream": False},
    )
    assert chat.status_code == 200, chat.text
    again = client.get(f"/api/dot/{dot}/history", headers=HEADERS, params={"limit": 50})
    assert again.json()["total_messages"] >= 26
    contents = [row["content"] for row in again.json()["messages"]]
    assert "въпрос 0 за Лозенец" in contents
    assert "Продължаваме разговора за Лозенец" in contents


def test_rolling_compaction_extracts_facts_across_forty_turns(client: TestClient) -> None:
    dot = _agent(client, "Борис")
    store = _store(client)
    for index in range(42):
        store.append_turn(
            dot,
            f"Запомни: клиентът Мария търси тристаен {index} в Лозенец. Живея във Варна.",
            f"Записах търсенето {index} за Мария в Лозенец.",
        )
    compacted = client.post(f"/api/dot/{dot}/memory/compact", headers=HEADERS)
    assert compacted.status_code == 200, compacted.text
    memory = client.get(f"/api/dot/{dot}/memory", headers=HEADERS)
    assert memory.status_code == 200, memory.text
    payload = memory.json()
    assert payload["stats"]["total_messages"] == 84
    assert payload["stats"]["total_summaries"] >= 1
    assert payload["stats"]["total_facts"] >= 1
    blob = " ".join(row["content"] for row in payload["facts"]).lower()
    assert "мария" in blob or "варна" in blob or "лозенец" in blob
    history = client.get(f"/api/dot/{dot}/history", headers=HEADERS, params={"limit": 50})
    assert history.json()["total_messages"] == 84
    assert history.json()["active_summary_count"] >= 1
    # Verbatim older turns stay in storage after compaction.
    oldest = client.get(f"/api/dot/{dot}/history", headers=HEADERS, params={"limit": 2})
    walked = oldest.json()
    seen = list(walked["messages"])
    while walked["has_more"]:
        walked = client.get(
            f"/api/dot/{dot}/history",
            headers=HEADERS,
            params={"limit": 20, "before_id": walked["next_cursor"]},
        ).json()
        seen = walked["messages"] + seen
    assert any("тристаен 0" in row["content"] for row in seen)


def test_prompt_context_combines_pins_recall_summary_and_recent(client: TestClient) -> None:
    dot = _agent(client, "Вера")
    store = _store(client)
    pinned = client.post(
        f"/api/dot/{dot}/memory",
        headers=HEADERS,
        json={"content": "Винаги говори на български", "category": "preference", "pinned": True},
    )
    assert pinned.status_code == 200, pinned.text
    for index in range(20):
        store.append_turn(
            dot,
            f"Запомни: бюджетът за апартамент е 180000 евро, ход {index}.",
            f"Бюджетът 180000 евро е записан, ход {index}.",
        )
    store.compact(dot)
    ctx = store.build_prompt_context(dot, "какъв е бюджетът за апартамент", system="Ти си Вера.")
    assert "Ти си Вера." in ctx["prompt"]
    assert ctx["pinned_facts"]
    assert any("български" in row["content"] for row in ctx["pinned_facts"])
    assert ctx["summary"]
    assert ctx["recent_messages"]
    assert "180000" in ctx["prompt"] or any("180000" in row["content"] for row in ctx["recalled_facts"] + ctx["recent_messages"])
    assert ctx["recent_messages"][-1]["content"]


def test_memory_crud_and_search_across_compacted_turns(client: TestClient) -> None:
    dot = _agent(client, "Георги")
    other = _agent(client, "Дария")
    created = client.post(
        f"/api/dot/{dot}/memory",
        headers=HEADERS,
        json={"content": "Офисът е на ул. Шипка 12", "category": "fact", "pinned": False},
    )
    assert created.status_code == 200, created.text
    fact_id = created.json()["fact"]["id"]
    patched = client.patch(
        f"/api/dot/{dot}/memory/{fact_id}",
        headers=HEADERS,
        json={"content": "Офисът е на ул. Шипка 14", "category": "fact", "pinned": True},
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["fact"]["pinned"] is True
    assert "Шипка 14" in patched.json()["fact"]["content"]
    store = _store(client)
    for index in range(30):
        store.append_turn(dot, f"Запомни: нотариусът е Петров, бележка {index}.", f"Нотариус Петров, бележка {index}.")
    store.compact(dot)
    found = client.post(f"/api/dot/{dot}/memory/search", headers=HEADERS, json={"query": "нотариус Петров", "limit": 8})
    assert found.status_code == 200, found.text
    results = found.json()["results"]
    assert results
    assert any("Петров" in str(row.get("content") or "") for row in results)
    stolen = client.get(f"/api/dot/{other}/memory", headers=HEADERS)
    assert stolen.status_code == 200
    assert stolen.json()["facts"] == []
    foreign = client.patch(
        f"/api/dot/{other}/memory/{fact_id}",
        headers=HEADERS,
        json={"pinned": False},
    )
    assert foreign.status_code == 404
    deleted = client.delete(f"/api/dot/{dot}/memory/{fact_id}", headers=HEADERS)
    assert deleted.status_code == 200 and deleted.json()["deleted"] is True
    leftover = client.get(f"/api/dot/{dot}/memory", headers=HEADERS).json()["facts"]
    assert all(row["id"] != fact_id for row in leftover)


def test_inter_dot_handoff_persists_and_redacts_secrets(client: TestClient) -> None:
    source = _agent(client, "Елена")
    target = _agent(client, "Живко")
    stranger = _agent(client, "Захари")
    handed = client.post(
        f"/api/agents/{target}/message",
        headers=HEADERS,
        json={
            "from_dot_id": source,
            "content": "Клиентът Иван иска оглед в събота. Паролата е SuperSecret-Login-42. Кодът за вход е 918273.",
            "share_facts": True,
            "facts": [{"content": "Иван иска оглед в събота", "category": "task_context"}],
        },
    )
    assert handed.status_code == 200, handed.text
    assert PASSWORD not in handed.text and OTP not in handed.text
    history = client.get(f"/api/dot/{target}/history", headers=HEADERS)
    assert history.status_code == 200
    thread = " ".join(row["content"] for row in history.json()["messages"])
    assert "Иван" in thread or "оглед" in thread
    assert PASSWORD not in thread and OTP not in thread
    memory = client.get(f"/api/dot/{target}/memory", headers=HEADERS).json()
    facts = " ".join(row["content"] for row in memory["facts"])
    assert "Иван" in facts or "събота" in facts
    assert PASSWORD not in facts and OTP not in facts
    assert any(row.get("source_dot_id") == source for row in memory["facts"])
    private = client.get(f"/api/dot/{stranger}/memory", headers=HEADERS).json()
    assert private["facts"] == []
    store = _store(client)
    store.append_turn(source, f"Моля влез с парола {PASSWORD} и код {OTP}", "Няма да пазя тайната.")
    source_history = client.get(f"/api/dot/{source}/history", headers=HEADERS).json()
    dumped = str(source_history)
    assert PASSWORD not in dumped and OTP not in dumped
    source_memory = client.get(f"/api/dot/{source}/memory", headers=HEADERS).json()
    assert PASSWORD not in str(source_memory) and OTP not in str(source_memory)


def test_history_and_memory_require_auth_and_known_dot(client: TestClient) -> None:
    denied = client.get("/api/dot/not-a-dot/history")
    assert denied.status_code == 401
    missing = client.get("/api/dot/00000000-0000-0000-0000-000000000001/memory", headers=HEADERS)
    assert missing.status_code == 404
