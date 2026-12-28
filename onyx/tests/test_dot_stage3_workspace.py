"""Stage 3 DOT backend: independent recurring tasks, lists, instructions and rules."""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

from core.dot_tasks import compute_next_run

HEADERS = {"Authorization": "Bearer test-token"}
SOFIA = ZoneInfo("Europe/Sofia")
ALPHA = "ALPHA_CRITERIA_ONLY: провери новите обяви в Лозенец и върни броя."
BETA = "BETA_CRITERIA_ONLY: провери входящата поща и върни непрочетените."
INSTRUCTION = "INSTRUCTION_MARK_STAGE3: винаги пиши кратко и на български."
RULE_HIGH = "RULE_HIGH_MARK: никога не измисляй цени."
RULE_LOW = "RULE_LOW_MARK: питай преди обаждане."
RULE_OFF = "RULE_DISABLED_MARK: това правило е изключено."


def _agent(client: TestClient, name: str) -> str:
    created = client.post("/api/agents", headers=HEADERS, json={"name": name, "memory_scope": "isolated"})
    assert created.status_code == 200, created.text
    return created.json()["agent"]["id"]


def _llm_blob(client: TestClient) -> str:
    messages = client.app.state.llm.last_messages or []
    return "\n".join(str(item.get("content") or "") for item in messages)


def test_schedule_computation_daily_weekly_interval_cron_in_sofia() -> None:
    monday_morning = datetime(2026, 12, 28, 10, 0, tzinfo=SOFIA)
    daily = compute_next_run("daily", "09:00", "Europe/Sofia", after=monday_morning)
    assert daily.astimezone(SOFIA) == datetime(2026, 12, 29, 9, 0, tzinfo=SOFIA)

    later_same_day = compute_next_run("daily", "18:30", "Europe/Sofia", after=monday_morning)
    assert later_same_day.astimezone(SOFIA) == datetime(2026, 12, 28, 18, 30, tzinfo=SOFIA)

    weekly = compute_next_run("weekly", "mon,wed,fri 08:30", "Europe/Sofia", after=monday_morning)
    assert weekly.astimezone(SOFIA) == datetime(2026, 12, 30, 8, 30, tzinfo=SOFIA)

    interval = compute_next_run("interval", "every:60m", "Europe/Sofia", after=monday_morning)
    assert interval.astimezone(SOFIA) == datetime(2026, 12, 28, 11, 0, tzinfo=SOFIA)

    cron = compute_next_run("cron", "0 9 * * *", "Europe/Sofia", after=monday_morning)
    assert cron.astimezone(SOFIA) == datetime(2026, 12, 29, 9, 0, tzinfo=SOFIA)


def test_two_recurring_tasks_run_independently_with_audit_and_thread(client: TestClient) -> None:
    dot = _agent(client, "Ана")
    client.post(
        f"/api/dot/{dot}/memory",
        headers=HEADERS,
        json={"content": "Клиентът Мария търси тристаен в Лозенец", "category": "fact", "pinned": True},
    )
    first = client.post(
        f"/api/dot/{dot}/tasks",
        headers=HEADERS,
        json={
            "title": "Сутрешни обяви",
            "criteria": ALPHA,
            "schedule_type": "daily",
            "schedule_expr": "09:00",
            "timezone": "Europe/Sofia",
        },
    )
    second = client.post(
        f"/api/dot/{dot}/tasks",
        headers=HEADERS,
        json={
            "title": "Пощенска кутия",
            "criteria": BETA,
            "schedule_type": "interval",
            "schedule_expr": "every:60m",
        },
    )
    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    task_a = first.json()["task"]
    task_b = second.json()["task"]
    assert task_a["next_run_at"] and task_b["next_run_at"]
    assert task_a["criteria"] == ALPHA and task_b["criteria"] == BETA

    listed = client.get(f"/api/dot/{dot}/tasks", headers=HEADERS)
    assert listed.status_code == 200
    ids = {row["id"] for row in listed.json()["tasks"]}
    assert {task_a["id"], task_b["id"]} <= ids

    ran_a = client.post(f"/api/dot/{dot}/tasks/{task_a['id']}/run", headers=HEADERS)
    assert ran_a.status_code == 200, ran_a.text
    run_a = ran_a.json()["run"]
    assert run_a["status"] == "succeeded"
    assert run_a["criteria_snapshot"] == ALPHA
    assert run_a["criteria_met"]["met"] is True
    blob_a = _llm_blob(client)
    assert ALPHA in blob_a
    assert BETA not in blob_a
    assert "Критерии само на тази задача:" in blob_a

    ran_b = client.post(f"/api/dot/{dot}/tasks/{task_b['id']}/run", headers=HEADERS)
    assert ran_b.status_code == 200, ran_b.text
    run_b = ran_b.json()["run"]
    assert run_b["status"] == "succeeded"
    assert run_b["criteria_snapshot"] == BETA
    blob_b = _llm_blob(client)
    assert BETA in blob_b
    assert ALPHA not in blob_b

    runs_a = client.get(f"/api/dot/{dot}/tasks/{task_a['id']}/runs", headers=HEADERS)
    runs_b = client.get(f"/api/dot/{dot}/tasks/{task_b['id']}/runs", headers=HEADERS)
    assert runs_a.status_code == 200 and len(runs_a.json()["runs"]) == 1
    assert runs_b.status_code == 200 and len(runs_b.json()["runs"]) == 1
    assert runs_a.json()["runs"][0]["id"] == run_a["id"]
    assert runs_b.json()["runs"][0]["criteria_snapshot"] == BETA

    refreshed = {row["id"]: row for row in client.get(f"/api/dot/{dot}/tasks", headers=HEADERS).json()["tasks"]}
    assert refreshed[task_a["id"]]["last_status"] == "succeeded"
    assert refreshed[task_a["id"]]["last_run_at"]
    assert refreshed[task_a["id"]]["latest_run"]["id"] == run_a["id"]
    assert refreshed[task_b["id"]]["last_status"] == "succeeded"

    history = client.get(f"/api/dot/{dot}/history", headers=HEADERS, params={"limit": 50})
    assert history.status_code == 200
    thread = "\n".join(row["content"] for row in history.json()["messages"])
    assert "[постоянна задача]" in thread
    assert "Сутрешни обяви" in thread
    assert "Пощенска кутия" in thread
    assert ALPHA in thread and BETA in thread

    patched = client.patch(
        f"/api/dot/{dot}/tasks/{task_a['id']}",
        headers=HEADERS,
        json={"schedule_expr": "18:00", "enabled": False, "title": "Вечерни обяви"},
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["task"]["enabled"] is False
    assert patched.json()["task"]["title"] == "Вечерни обяви"
    assert patched.json()["task"]["next_run_at"]

    deleted = client.delete(f"/api/dot/{dot}/tasks/{task_b['id']}", headers=HEADERS)
    assert deleted.status_code == 200 and deleted.json()["deleted"] is True
    leftover = client.get(f"/api/dot/{dot}/tasks", headers=HEADERS).json()["tasks"]
    assert all(row["id"] != task_b["id"] for row in leftover)


def test_task_create_rejects_empty_fields_and_bad_schedule(client: TestClient) -> None:
    dot = _agent(client, "Борис")
    missing = client.post(
        f"/api/dot/{dot}/tasks",
        headers=HEADERS,
        json={"title": "", "criteria": ALPHA, "schedule_type": "daily", "schedule_expr": "09:00"},
    )
    assert missing.status_code == 422
    bad = client.post(
        f"/api/dot/{dot}/tasks",
        headers=HEADERS,
        json={"title": "X", "criteria": ALPHA, "schedule_type": "daily", "schedule_expr": "not-a-clock"},
    )
    assert bad.status_code == 400


def test_lists_full_crud_and_item_checking(client: TestClient) -> None:
    dot = _agent(client, "Вера")
    created = client.post(
        f"/api/dot/{dot}/lists",
        headers=HEADERS,
        json={"title": "Огледи", "description": "имоти за седмицата", "icon": "home"},
    )
    assert created.status_code == 200, created.text
    listing = created.json()["list"]
    assert listing["title"] == "Огледи" and listing["counts"]["total"] == 0

    item = client.post(
        f"/api/dot/{dot}/lists/{listing['id']}/items",
        headers=HEADERS,
        json={"text": "Оглед Лозенец 10:00", "priority": 2, "notes": "ключ от портиера", "due_date": "2026-12-29"},
    )
    assert item.status_code == 200, item.text
    item_id = item.json()["item"]["id"]
    assert item.json()["item"]["checked"] is False

    checked = client.patch(
        f"/api/dot/{dot}/lists/{listing['id']}/items/{item_id}",
        headers=HEADERS,
        json={"checked": True, "notes": "огледът мина"},
    )
    assert checked.status_code == 200, checked.text
    assert checked.json()["item"]["checked"] is True
    assert checked.json()["item"]["notes"] == "огледът мина"

    renamed = client.patch(
        f"/api/dot/{dot}/lists/{listing['id']}",
        headers=HEADERS,
        json={"title": "Огледи декември", "icon": "calendar"},
    )
    assert renamed.status_code == 200
    assert renamed.json()["list"]["title"] == "Огледи декември"

    packed = client.get(f"/api/dot/{dot}/lists", headers=HEADERS)
    assert packed.status_code == 200
    found = packed.json()["lists"][0]
    assert found["counts"] == {"total": 1, "checked": 1, "open": 0}
    assert found["items"][0]["text"] == "Оглед Лозенец 10:00"

    gone_item = client.delete(f"/api/dot/{dot}/lists/{listing['id']}/items/{item_id}", headers=HEADERS)
    assert gone_item.status_code == 200
    empty = client.get(f"/api/dot/{dot}/lists", headers=HEADERS).json()["lists"][0]
    assert empty["counts"]["total"] == 0

    gone = client.delete(f"/api/dot/{dot}/lists/{listing['id']}", headers=HEADERS)
    assert gone.status_code == 200
    assert client.get(f"/api/dot/{dot}/lists", headers=HEADERS).json()["lists"] == []


def test_instructions_and_rules_crud_inject_into_chat_and_task_context(client: TestClient) -> None:
    dot = _agent(client, "Георги")
    saved = client.put(
        f"/api/dot/{dot}/instructions",
        headers=HEADERS,
        json={"instructions_text": INSTRUCTION, "tone": "спокоен", "language": "bg"},
    )
    assert saved.status_code == 200, saved.text
    loaded = client.get(f"/api/dot/{dot}/instructions", headers=HEADERS)
    assert loaded.json()["instructions_text"] == INSTRUCTION
    assert loaded.json()["tone"] == "спокоен"

    high = client.post(
        f"/api/dot/{dot}/rules",
        headers=HEADERS,
        json={"rule_text": RULE_HIGH, "rule_type": "never", "priority": 20, "enabled": True},
    )
    low = client.post(
        f"/api/dot/{dot}/rules",
        headers=HEADERS,
        json={"rule_text": RULE_LOW, "rule_type": "always", "priority": 5, "enabled": True},
    )
    off = client.post(
        f"/api/dot/{dot}/rules",
        headers=HEADERS,
        json={"rule_text": RULE_OFF, "rule_type": "condition", "priority": 50, "enabled": False},
    )
    assert high.status_code == 200 and low.status_code == 200 and off.status_code == 200
    rules = client.get(f"/api/dot/{dot}/rules", headers=HEADERS).json()["rules"]
    assert [row["rule_text"] for row in rules][:2] == [RULE_OFF, RULE_HIGH] or rules[0]["priority"] >= rules[-1]["priority"]
    patched = client.patch(
        f"/api/dot/{dot}/rules/{low.json()['rule']['id']}",
        headers=HEADERS,
        json={"priority": 8, "rule_text": RULE_LOW},
    )
    assert patched.status_code == 200 and patched.json()["rule"]["priority"] == 8

    chat = client.post(
        "/api/chat",
        headers=HEADERS,
        json={"message": "Какви са правилата на тази точка?", "agent_id": dot, "stream": False},
    )
    assert chat.status_code == 200, chat.text
    chat_blob = _llm_blob(client)
    assert INSTRUCTION in chat_blob
    assert RULE_HIGH in chat_blob
    assert RULE_LOW in chat_blob
    assert RULE_OFF not in chat_blob
    assert chat_blob.index(RULE_HIGH) < chat_blob.index(RULE_LOW)

    task = client.post(
        f"/api/dot/{dot}/tasks",
        headers=HEADERS,
        json={"title": "Проверка правила", "criteria": ALPHA, "schedule_type": "cron", "schedule_expr": "0 9 * * 1-5"},
    )
    assert task.status_code == 200, task.text
    ran = client.post(f"/api/dot/{dot}/tasks/{task.json()['task']['id']}/run", headers=HEADERS)
    assert ran.status_code == 200, ran.text
    task_blob = _llm_blob(client)
    assert INSTRUCTION in task_blob
    assert RULE_HIGH in task_blob
    assert RULE_LOW in task_blob
    assert RULE_OFF not in task_blob
    assert ALPHA in task_blob
    workspace = client.app.state.dot_workspace
    context = workspace.build_task_context(dot, task.json()["task"])
    assert INSTRUCTION in context["prompt"]
    assert RULE_HIGH in context["prompt"]
    assert ALPHA in context["prompt"]
    assert BETA not in context["prompt"]

    deleted = client.delete(f"/api/dot/{dot}/rules/{high.json()['rule']['id']}", headers=HEADERS)
    assert deleted.status_code == 200
    leftover = [row["rule_text"] for row in client.get(f"/api/dot/{dot}/rules", headers=HEADERS).json()["rules"]]
    assert RULE_HIGH not in leftover


def test_cross_dot_isolation_for_tasks_lists_and_rules(client: TestClient) -> None:
    ana = _agent(client, "Дария")
    boris = _agent(client, "Емил")
    task = client.post(
        f"/api/dot/{ana}/tasks",
        headers=HEADERS,
        json={"title": "Само Ана", "criteria": ALPHA, "schedule_type": "weekly", "schedule_expr": "mon,wed,fri 08:30"},
    ).json()["task"]
    listing = client.post(
        f"/api/dot/{ana}/lists",
        headers=HEADERS,
        json={"title": "Опис на Ана", "description": "", "icon": ""},
    ).json()["list"]
    item = client.post(
        f"/api/dot/{ana}/lists/{listing['id']}/items",
        headers=HEADERS,
        json={"text": "ред на Ана"},
    ).json()["item"]
    rule = client.post(
        f"/api/dot/{ana}/rules",
        headers=HEADERS,
        json={"rule_text": RULE_HIGH, "rule_type": "never", "priority": 1},
    ).json()["rule"]
    client.put(
        f"/api/dot/{ana}/instructions",
        headers=HEADERS,
        json={"instructions_text": INSTRUCTION, "tone": "", "language": "bg"},
    )

    assert client.get(f"/api/dot/{boris}/tasks", headers=HEADERS).json()["tasks"] == []
    assert client.get(f"/api/dot/{boris}/lists", headers=HEADERS).json()["lists"] == []
    assert client.get(f"/api/dot/{boris}/rules", headers=HEADERS).json()["rules"] == []
    assert client.get(f"/api/dot/{boris}/instructions", headers=HEADERS).json()["instructions_text"] == ""

    stolen_task = client.patch(
        f"/api/dot/{boris}/tasks/{task['id']}",
        headers=HEADERS,
        json={"title": "открадната"},
    )
    assert stolen_task.status_code == 404
    stolen_run = client.post(f"/api/dot/{boris}/tasks/{task['id']}/run", headers=HEADERS)
    assert stolen_run.status_code == 404
    stolen_runs = client.get(f"/api/dot/{boris}/tasks/{task['id']}/runs", headers=HEADERS)
    assert stolen_runs.status_code == 404
    stolen_list = client.patch(
        f"/api/dot/{boris}/lists/{listing['id']}",
        headers=HEADERS,
        json={"title": "чужд опис"},
    )
    assert stolen_list.status_code == 404
    stolen_item = client.patch(
        f"/api/dot/{boris}/lists/{listing['id']}/items/{item['id']}",
        headers=HEADERS,
        json={"checked": True},
    )
    assert stolen_item.status_code == 404
    stolen_rule = client.delete(f"/api/dot/{boris}/rules/{rule['id']}", headers=HEADERS)
    assert stolen_rule.status_code == 404

    still = client.get(f"/api/dot/{ana}/tasks", headers=HEADERS).json()["tasks"]
    assert still[0]["title"] == "Само Ана"
    assert client.get(f"/api/dot/{ana}/lists", headers=HEADERS).json()["lists"][0]["items"][0]["checked"] is False


def test_stage3_routes_require_auth_and_keep_stage1_stage2(client: TestClient) -> None:
    denied = client.get("/api/dot/not-a-dot/tasks")
    assert denied.status_code == 401
    missing = client.get("/api/dot/00000000-0000-0000-0000-000000000001/lists", headers=HEADERS)
    assert missing.status_code == 404
    plugins = client.get("/api/dot/plugins", headers=HEADERS)
    assert plugins.status_code == 200 and "plugins" in plugins.json()
    dot = _agent(client, "Живко")
    history = client.get(f"/api/dot/{dot}/history", headers=HEADERS)
    memory = client.get(f"/api/dot/{dot}/memory", headers=HEADERS)
    assert history.status_code == 200 and memory.status_code == 200
