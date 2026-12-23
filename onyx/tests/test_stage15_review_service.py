"""Stage 15 review, the service part: routines, approvals, whose a row is, the audit log, files and the server scripts."""

import asyncio
import io
import json
import os
import shutil
import socket
import subprocess
import tarfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, suppress
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from psycopg.errors import InvalidTextRepresentation

from core.automation.engine import AutomationEngine
from core.automation.nl_compiler import compile_nl_routine
from core.automation.runner import AutomationRunner
from core.automation.store import AutomationStore
from core.automation.triggers import build_trigger
from core.db import Database
from core.domain import auto_import, property_auctions
from core.files import save_upload
from core.visual_cards import VisualCardStore

ROOT = Path(__file__).resolve().parents[1]
UNKNOWN = "11111111-1111-1111-1111-111111111111"


@pytest.fixture
def api(client, auth_header):
    def call(method: str, url: str, body: dict | None = None, **params):
        return client.request(method, url, headers=auth_header, json=body, params=params)

    return call


@pytest.fixture
def agents(api, fake_db):
    """An isolated agent and a shared one. The test database has no agents table, so it is told who is private."""

    def new(name: str, scope: str) -> str:
        agent = api("POST", "/api/agents", {"name": name, "memory_scope": scope, "system_prompt": f"ПРАВИЛА {name}"}).json()["agent"]
        if scope == "isolated":
            fake_db.private_agents.add(agent["id"])
        return agent["id"]

    return new("Анна", "isolated"), new("Борис", "shared")


def routine(api, agent: str | None, **extra) -> dict:
    body = {"name": "Отчет", "prompt": "Направи кратък отчет", "trigger_type": "interval", "agent_id": agent, **extra}
    response = api("POST", "/api/automations", body)
    assert response.status_code == 200, response.text
    return response.json()["automation"]


# ---------------------------------------------------------------- ISO-1: a wrong time


@pytest.mark.parametrize(
    ("text", "cron"),
    [
        ("всеки ден в 9:30 кажи добро утро", "30 9 * * *"),
        ("всеки ден в 9 часа кажи добро утро", "0 9 * * *"),
        ("всеки ден 7 часа сутринта кажи добро утро", "0 7 * * *"),
        ("всеки ден 30 минути преди работа ми напомни за разходка", "0 9 * * *"),
        ("всеки ден 2 часа преди работа ми напомни за разходка", "0 9 * * *"),
        ("всеки ден 3 пъти провери пощата", "0 9 * * *"),
        ("всеки ден 7 часа кажи добро утро", "0 7 * * *"),
        ("всеки ден в 9 минали сделки за Варна", "0 9 * * *"),
        ("всеки ден в 9.30 кажи добро утро", "30 9 * * *"),
        ("всеки ден в 8 часа вечерта прочети новините", "0 20 * * *"),
        ("всеки ден в 2 часа след обяд прочети новините", "0 14 * * *"),
        ("всеки понеделник в 10 часа направи отчет", "0 10 * * 1"),
        ("всяка неделя направи отчет", "0 9 * * 0"),
        ("всеки ден 5 новини за имоти", "0 9 * * *"),
        ("всяка вечер в 21 прочети новините", "0 21 * * *"),
        ("всяка вечер в 9 прочети новините", "0 21 * * *"),
        ("всяка вечер прочети новините", "0 20 * * *"),
        ("всяка сутрин в 7 кажи добро утро", "0 7 * * *"),
        ("всяка сутрин кажи добро утро", "0 8 * * *"),
        ("всеки понеделник сутрин в 7:15 направи отчет", "15 7 * * 1"),
        ("ежедневно в 8 кажи добро утро", "0 8 * * *"),
        ("всеки делник в 18 часа направи отчет", "0 18 * * 1-5"),
        ("всеки работен ден направи отчет", "0 9 * * 1-5"),
        ("всеки месец направи отчет", "0 9 1 * *"),
        ("всеки месец на 5-то число в 10 часа направи отчет", "0 10 5 * *"),
    ],
)
def test_minutes_before_something_are_not_an_hour(text, cron) -> None:
    assert compile_nl_routine(text)["trigger_config"] == {"cron": cron}


@pytest.mark.parametrize(
    ("days", "expected"),
    [("1", {0}), ("0", {6}), ("7", {6}), ("1-5", {0, 1, 2, 3, 4}), ("0-6", set(range(7))), ("1,3", {0, 2}), ("mon-fri", {0, 1, 2, 3, 4})],
)
def test_a_weekday_routine_runs_on_that_day(days, expected) -> None:
    trigger = build_trigger({"trigger_type": "cron", "trigger_config": {"cron": f"0 9 * * {days}"}})
    moment, seen = datetime(2026, 12, 20, tzinfo=timezone.utc), set()
    for _ in range(7):
        moment = trigger.get_next_fire_time(None, moment)
        seen.add(moment.weekday())
        moment += timedelta(minutes=1)
    assert seen == expected


def test_a_paused_routine_from_the_chat_stays_paused(client, agents) -> None:
    app, seen = client.app, []
    app.state.automation_engine.schedule = seen.append
    app.state.permissions.set_policy("create_automation", "always_allow", None)
    for enabled in (False, True):
        args = {"routine": {"name": "Отчет", "prompt": "р", "trigger_type": "interval", "trigger_config": {"seconds": 3600}, "enabled": enabled}}
        assert client.portal.call(lambda args=args: app.state.tools.run("create_automation", args, agent_id=agents[0]))["ok"]
    assert [row["enabled"] for row in seen] == [True]


def test_unclear_time_is_refused_with_plain_words(api) -> None:
    unclear = [
        {"text": "всеки ден в 25:70 кажи добро утро"},
        {"name": "Р", "prompt": "р", "trigger_type": "cron", "trigger_config": {"cron": "0 30 * * *"}},
        {"name": "Р", "prompt": "р", "trigger_type": "interval", "trigger_config": {"seconds": "скоро"}},
        {"name": "Р", "prompt": "р", "trigger_type": "нещо"},
    ]
    for body in unclear:
        response = api("POST", "/api/automations", body)
        assert response.status_code == 400, body
        assert "не е ясно кога" in response.json()["detail"]
    assert "трябват име" in api("POST", "/api/automations", {"name": "Р"}).json()["detail"]
    assert api("GET", "/api/automations").json()["automations"] == []

    good = routine(api, None)
    assert api("PATCH", f"/api/automations/{good['id']}", {"trigger_type": "cron", "trigger_config": {"cron": "лошо"}}).status_code == 400
    assert api("GET", "/api/automations").json()["automations"][0]["trigger_type"] == "interval"


def test_one_broken_routine_does_not_stop_the_server(settings, tmp_path) -> None:
    store = AutomationStore()
    row = {"name": "Разходка", "prompt": "р", "trigger_type": "cron", "agent_id": "a-1"}
    broken, good = store.create_automation(row), store.create_automation({**row, "name": "Добра"})
    # Така изглежда ред, записан преди проверката.
    broken["trigger_config"] = {"cron": "0 30 * * *"}
    engine = AutomationEngine(settings, store, AutomationRunner(store, None))
    try:
        engine.start()
        jobs = [job.id for job in engine.scheduler.get_jobs()]
    finally:
        engine.shutdown()
    assert f"auto-{good['id']}" in jobs and f"auto-{broken['id']}" not in jobs
    assert store.get_automation(broken["id"])["enabled"] is False
    [note] = store.list_notifications(agent_id="a-1")
    assert "Разходка" in note["title"] and "пауза" in note["body"]


# ---------------------------------------------------------------- ISO-6: an agent deleted while its routine works


def test_deleting_an_agent_stops_its_routine(client, api, agents, settings, monkeypatch) -> None:
    anna, _boris = agents
    job = routine(api, anna, max_retries=3)
    started, calls = threading.Event(), []

    async def chat(messages, model=None, stream=False, **_):
        calls.append("ПРАВИЛА Анна" in str(messages))
        if len(calls) == 1:
            started.set()
            await asyncio.sleep(5)
        return 'TOOL_CALL {"name":"documents","arguments":{"action":"report","filename":"sled.csv","kind":"csv","rows":[["x"]]}}'

    monkeypatch.setattr(client.app.state.llm, "chat", chat)
    client.app.state.automation_runner.sleeper = lambda _seconds: asyncio.sleep(0)
    with ThreadPoolExecutor(1) as pool:
        run = pool.submit(api, "POST", f"/api/automations/{job['id']}/run", None, agent_id=anna)
        assert started.wait(5)
        begin = time.monotonic()
        assert api("DELETE", f"/api/agents/{anna}").status_code == 200
        answer = run.result(5)
    assert time.monotonic() - begin < 4, "рутината спира веднага, а не чак когато моделът отговори"
    assert answer.status_code == 404 and "изтрита" in answer.json()["detail"]
    assert calls == [True], "няма нови опити без правилата на агента"
    assert not (settings.onyx_workspace_dir / "outputs" / "sled.csv").exists()


def test_deleting_an_agent_right_after_its_routine_ended_is_fine() -> None:
    loop = asyncio.new_event_loop()
    ended = loop.create_future()
    loop.close()
    runner = AutomationRunner(AutomationStore(), None)
    runner._working[ended] = "a-1"
    runner.stop_agent("a-1")


def test_a_missing_agent_never_falls_back_to_the_common_folder(client, settings) -> None:
    args = {"action": "report", "filename": "chuzhd.csv", "kind": "csv", "rows": [["x"]]}
    result = client.portal.call(lambda: client.app.state.tools.run("documents", args, agent_id=UNKNOWN))
    assert result["ok"] is False and "изтрит" in result["error"]
    assert not (settings.onyx_workspace_dir / "outputs" / "chuzhd.csv").exists()


# ---------------------------------------------------------------- ISO-7: approvals


def test_two_presses_of_approve_run_the_tool_once(client, api, agents, monkeypatch) -> None:
    anna, _boris = agents
    api("PUT", "/api/permissions/tools", {"tool_name": "documents", "policy": "needs_approval", "agent_id": anna})
    call = {"name": "documents", "agent_id": anna, "arguments": {"action": "report", "filename": "q.csv", "kind": "csv", "rows": [["x"]]}}
    waiting = api("POST", "/api/tools/run", call).json()["approval_id"]
    tools, runs = client.app.state.tools, []

    async def slow(name, args, call):
        runs.append(name)
        await asyncio.sleep(0.3)
        return {"id": uuid4()}

    monkeypatch.setattr(tools, "_dispatch", slow)
    with ThreadPoolExecutor(2) as pool:
        url = f"/api/approvals/{waiting}/approve"
        codes = sorted(answer.status_code for answer in pool.map(lambda _: api("POST", url, agent_id=anna), range(2)))
    assert codes == [200, 404] and runs == ["documents"]
    assert api("GET", "/api/approvals", agent_id=anna).json()["approvals"] == []
    assert api("GET", "/api/approvals", status="executed", agent_id=anna).json()["approvals"][0]["id"] == waiting
    assert api("POST", f"/api/approvals/{waiting}/deny", agent_id=anna).status_code == 404


def test_approval_result_with_ids_and_dates_is_saved_in_postgres() -> None:
    seen = []

    class Connection:
        def execute(self, sql, params):
            seen.append((sql, params))
            return SimpleNamespace(fetchone=lambda: None)

    @contextmanager
    def connection():
        yield Connection()

    db = Database.__new__(Database)
    db.pool = SimpleNamespace(connection=connection)
    created = {"id": uuid4(), "created_at": datetime.now(timezone.utc)}
    assert db.decide_tool_approval("a", "executed", {"ok": True, "result": created}, only_pending=True) is None
    [(sql, params)] = seen
    assert "status = 'pending'" in sql
    assert json.loads(params[1])["result"]["id"] == str(created["id"])


# ---------------------------------------------------------------- ISO-8: the audit log


def test_audit_log_is_out_of_reach_and_goes_with_its_agent(client, api, agents, settings, fake_db) -> None:
    anna, boris = agents
    old = settings.onyx_workspace_dir / "audit.jsonl"
    old.write_text(json.dumps({"tool": "documents", "agent_id": anna, "result_preview": "7501011234"}) + "\nстар ред\n", encoding="utf-8")
    client.app.state.tools.move_old_audit()
    client.app.state.tools.move_old_audit()
    log = settings.audit_log
    assert not old.exists() and settings.onyx_workspace_dir not in log.parents and log.is_relative_to(settings.onyx_workspace_dir.parent)
    for agent in (anna, boris):
        call = {"name": "documents", "agent_id": agent, "arguments": {"action": "report", "filename": "z.csv", "kind": "csv", "rows": [["ЕГН"]]}}
        assert api("POST", "/api/tools/run", call).json()["ok"]
    assert not old.exists()
    assert api("GET", "/api/files/download", path="audit.jsonl", agent_id=boris).status_code == 400
    assert [row["agent_id"] for row in fake_db.tool_audit] == [anna, boris]
    assert log.read_text(encoding="utf-8").count(anna) >= 2

    assert api("DELETE", f"/api/agents/{anna}").status_code == 200
    rest = log.read_text(encoding="utf-8")
    assert anna not in rest and "7501011234" not in rest
    assert boris in rest and "стар ред" in rest


def test_audit_table_knows_its_agent() -> None:
    sql = (ROOT / "core" / "migrations" / "010_agent_isolation.sql").read_text(encoding="utf-8")
    assert "ALTER TABLE tool_audit_log ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES agents(id) ON DELETE CASCADE" in sql


# ---------------------------------------------------------------- ISO-10: whose a row is


def test_a_row_answers_only_to_its_own_agent(client, api, agents) -> None:
    anna, boris = agents
    card = api("POST", "/api/visual-cards", {"topic": "План", "steps": ["Обади се"], "agent_id": anna}).json()["card"]
    step = {"subtask_id": "step-1", "done": True}
    note = client.app.state.automation_store.add_notification("Лично", "само за Анна", agent_id=anna)
    skill = {"slug": "lichno", "title": "Лично", "description": "Лично умение", "skill_markdown": "# Лично\n\nтекст", "agent_id": anna}
    proposal = api("POST", "/api/skill-proposals", skill).json()["proposal"]
    api("PUT", "/api/permissions/tools", {"tool_name": "documents", "policy": "needs_approval", "agent_id": anna})
    call = {"name": "documents", "agent_id": anna, "arguments": {"action": "report", "filename": "q.csv", "kind": "csv", "rows": [["x"]]}}
    waiting = [api("POST", "/api/tools/run", call).json()["approval_id"] for _ in range(2)]
    talk = api("POST", "/api/chat", {"message": "Здравей", "agent_id": anna}).json()["session_id"]
    job = routine(api, anna)["id"]
    routes = [
        ("PATCH", f"/api/automations/{job}", {"enabled": True}),
        ("GET", f"/api/automations/{job}/runs", None),
        ("POST", f"/api/automations/{job}/run", None),
        ("POST", f"/api/notifications/{note['id']}/read", None),
        ("GET", f"/api/visual-cards/{card['id']}", None),
        ("PATCH", f"/api/visual-cards/{card['id']}/subtask", step),
        ("POST", f"/api/approvals/{waiting[0]}/approve", None),
        ("POST", f"/api/approvals/{waiting[1]}/deny", None),
        ("POST", f"/api/skill-proposals/{proposal['id']}/install", None),
        ("GET", f"/api/sessions/{talk}/messages", None),
        ("DELETE", f"/api/automations/{job}", None),
        ("DELETE", f"/api/sessions/{talk}", None),
    ]
    for method, path, body in routes:
        for other in ({"agent_id": boris}, {}):
            assert api(method, path, body, **other).status_code == 404, (method, path, other)
    for method, path, body in routes:
        assert api(method, path, body, agent_id=anna).status_code == 200, (method, path)


def test_lists_without_an_agent_leave_isolated_agents_out(client, api, agents) -> None:
    anna, boris = agents
    lists = {"automations": "automations", "notifications": "notifications", "approvals": "approvals", "visual-cards": "cards", "skill-proposals": "proposals"}
    for agent in agents:
        routine(api, agent)
        client.app.state.automation_store.add_notification("Ново", "нещо", agent_id=agent)
        client.app.state.permissions.queue_approval("documents", {}, "needs_approval", "изисква одобрение", agent)
        api("POST", "/api/visual-cards", {"topic": "План", "steps": ["Обади се"], "agent_id": agent})
        api("POST", "/api/skill-proposals", {"slug": f"u-{agent[:8]}", "title": "Умение", "description": "Умение", "agent_id": agent})
    for path, key in lists.items():
        owners = {row["agent_id"] for row in api("GET", f"/api/{path}").json()[key]}
        assert boris in owners and anna not in owners, path
        assert {row["agent_id"] for row in api("GET", f"/api/{path}", agent_id=anna).json()[key]} == {anna}, path


def test_unknown_agent_is_a_plain_404(api) -> None:
    assert api("PUT", "/api/permissions/tools", {"tool_name": "documents", "policy": "blocked", "agent_id": UNKNOWN}).status_code == 404
    assert api("GET", "/api/skill-proposals", agent_id=UNKNOWN).status_code == 404
    proposal = {"slug": "a", "title": "а", "description": "а", "agent_id": UNKNOWN}
    assert api("POST", "/api/skill-proposals", proposal).status_code == 404


# ---------------------------------------------------------------- ISO-12: the same routine for two agents


def test_two_agents_can_have_the_same_routine(client, api, agents) -> None:
    api("PUT", "/api/permissions/tools", {"tool_name": "create_automation", "policy": "always_allow"})
    slugs = []
    for agent in agents:
        call = {"name": "create_automation", "agent_id": agent, "arguments": {"text": "всеки ден в 6 кажи добро утро"}}
        assert api("POST", "/api/tools/run", call).json()["ok"]
        [row] = api("GET", "/api/automations", agent_id=agent).json()["automations"]
        slugs.append(row["webhook_slug"])
    assert len(set(slugs)) == 2


def test_routine_written_the_way_gemma_writes_it(client, agents) -> None:
    app = client.app
    app.state.permissions.set_policy("create_automation", "always_allow", None)
    said = "Напомняй ми всяка сутрин в 8:15 да си пия лекарството."
    named = {"text": said, "routine": "daily_reminder_815_medicine"}
    for arguments in (named, json.dumps(named, ensure_ascii=False), {"routine": said}, {"text": said, "routine": {"time": "8:15"}}):
        line = "TOOL_CALL " + json.dumps({"name": "create_automation", "arguments": arguments}, ensure_ascii=False)
        [result] = client.portal.call(lambda line=line: app.state.tools.run_from_text(line, agent_id=agents[0]))
        assert result["ok"], result
        row = app.state.automation_store.list_automations(agents[0])[0]
        assert (row["trigger_type"], row["trigger_config"]) == ("cron", {"cron": "15 8 * * *"})
    [result] = client.portal.call(
        lambda: app.state.tools.run_from_text('TOOL_CALL {"name":"create_automation","arguments":{"routine":"daily"}}', agent_id=agents[0])
    )
    assert not result["ok"]


# ---------------------------------------------------------------- SEC-9: a slow page


@pytest.fixture
def dripping_page(monkeypatch):
    """A site that sends one byte now and then. Only the address check is replaced."""
    monkeypatch.setattr(property_auctions, "assert_safe_url", lambda url: url)
    monkeypatch.setattr(auto_import, "assert_safe_url", lambda url: url)
    monkeypatch.setattr(property_auctions, "FETCH_SECONDS", 1.0)
    server, stop = socket.create_server(("127.0.0.1", 0)), threading.Event()

    def serve() -> None:
        while not stop.is_set():
            with suppress(OSError):
                peer, _address = server.accept()
                with peer:
                    peer.recv(4096)
                    peer.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n")
                    for _ in range(40):
                        time.sleep(0.1)
                        peer.sendall(b"a")

    threading.Thread(target=serve, daemon=True).start()
    yield f"http://127.0.0.1:{server.getsockname()[1]}/x"
    stop.set()
    server.close()


def test_a_slow_auction_page_does_not_hold_the_other_chats(api, dripping_page) -> None:
    main = api("GET", "/api/agents").json()["agents"][0]["id"]
    with ThreadPoolExecutor(1) as pool:
        begin = time.monotonic()
        slow = pool.submit(api, "POST", f"/api/agents/{main}/auctions", {"url": dripping_page})
        time.sleep(0.2)
        asked = time.monotonic()
        assert api("GET", "/api/modes").status_code == 200
        assert time.monotonic() - asked < 0.6
        assert slow.result(10).status_code == 400
    assert time.monotonic() - begin < 3


def test_listing_pages_have_the_same_limit(dripping_page) -> None:
    with pytest.raises(httpx.TimeoutException) as error:
        auto_import._fetch(dripping_page)
    assert "не отговори" in auto_import._fetch_error(error.value)


# ---------------------------------------------------------------- SEC-11: files


def test_only_harmless_files_open_in_the_browser(client, auth_header, api) -> None:
    names = {
        "oferta.html": "attachment", "logo.svg": "attachment", "data.xml": "attachment", "a.js": "attachment",
        "page.xhtml": "attachment", "note.txt": "attachment",
        "dogovor.pdf": "inline", "snimka.PNG": "inline", "glas.wav": "inline",
    }  # fmt: skip
    for name, how in names.items():
        client.post("/api/files/upload", headers=auth_header, files={"file": (name, b"<script>1</script>", "text/html")})
        headers = api("GET", "/api/files/download", path=f"uploads/{name}").headers
        assert headers["content-disposition"].startswith(how), name
        assert headers["x-content-type-options"] == "nosniff"
        if how == "inline":
            assert headers["content-type"].split("/")[0] in {"application", "image", "audio"}


def test_upload_has_a_limit_and_is_written_in_pieces(client, auth_header, settings) -> None:
    def upload(size: int, name: str = "a.bin", **headers):
        return client.post("/api/files/upload", headers={**auth_header, **headers}, files={"file": (name, b"x" * size)})

    assert settings.onyx_upload_max_mb == 100
    refused = upload(10, **{"content-length": str(200 * 1024 * 1024)})
    assert refused.status_code == 413 and refused.json()["detail"] == "файлът е твърде голям: най-много 100 MB"
    settings.onyx_upload_max_mb = 1
    assert upload(1024 * 1024 + 1).status_code == 413
    assert upload(1024 * 1024).json()["path"] == "uploads/a.bin"

    class Source(io.BytesIO):
        def read(self, size=-1):
            assert 0 < size <= 1024 * 1024
            return super().read(size)

    paths = [save_upload(settings, "b.bin", Source(content))["path"] for content in (b"1" * 5000, b"2" * 5000, b"1" * 5000)]
    assert paths == ["uploads/b.bin", "uploads/b-2.bin", "uploads/b.bin"]
    names = {path.name for path in (settings.onyx_workspace_dir / "uploads").iterdir()}
    assert names == {"a.bin", "b.bin", "b-2.bin"}


def test_a_request_that_hides_its_size_is_cut_too(client, auth_header) -> None:
    def pieces():
        for _ in range(110):
            yield b" " * 1024 * 1024

    for path, headers in (("/api/auth/login", {}), ("/api/files/upload", auth_header)):
        kind = {"content-type": "application/json" if "login" in path else "multipart/form-data; boundary=b"}
        answer = client.post(path, headers={**headers, **kind}, content=pieces())
        assert answer.status_code == 413 and answer.json()["detail"] == "файлът е твърде голям: най-много 100 MB"


def test_an_id_the_database_cannot_read_is_not_a_server_error(api, monkeypatch) -> None:
    def refuse(*_args, **_kwargs):
        raise InvalidTextRepresentation("invalid input syntax for type uuid")

    monkeypatch.setattr(VisualCardStore, "get", refuse)
    answer = api("GET", "/api/visual-cards/abc")
    assert answer.status_code == 404 and answer.json()["detail"] == "няма такъв запис"


# ---------------------------------------------------------------- the server scripts


def stand_in(folder: Path, name: str, body: str) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_text(f"#!/usr/bin/env bash\n{body}\n", encoding="utf-8")
    (folder / name).chmod(0o755)


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


class RestoreBox:
    """ops/restore.sh with stand-ins for age, docker and systemctl. The real pg_dump and psql 16 were tried by hand."""

    def __init__(self, tmp: Path) -> None:
        self.root, self.bin, self.tmp = tmp / "onyx", tmp / "bin", tmp
        write(self.root / "ops" / "backup.key", "ключ")
        write(self.root / "memory" / "a.md", "сегашно")
        stand_in(self.bin, "age", 'cp "${@: -1}" "$5"')
        stand_in(self.bin, "systemctl", f'echo "$*" >> {tmp}/systemctl.log')
        stand_in(
            self.bin,
            "docker",
            f'[[ "$1" == ps ]] && {{ echo onyx-postgres; exit 0; }}\n[[ "$*" == *"SELECT 1"* ]] && exit 0\n'
            f'echo "$*" > {tmp}/psql.args; cat > {tmp}/psql.sql; [[ ! -e {tmp}/psql_fails ]]',
        )

    def archive(self, sql: str) -> Path:
        path = self.tmp / "onyx-daily.tar.gz.age"
        write(self.tmp / "payload" / "onyx.sql", sql)
        write(self.tmp / "payload" / "memory" / "a.md", "от архива")
        with tarfile.open(path, "w:gz") as tar:
            tar.add(self.tmp / "payload", ".")
        return path

    def run(self, sql: str) -> subprocess.CompletedProcess:
        env = {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}", "ONYX_ROOT": str(self.root), "ONYX_RESTORE_CONFIRM": "yes"}
        return subprocess.run(
            ["bash", str(ROOT / "ops" / "restore.sh"), str(self.archive(sql))], env=env, capture_output=True, text=True, timeout=30
        )


DUMP = "CREATE TABLE public.agents (id uuid);\n--\n-- PostgreSQL database dump complete\n--\n"


def test_restore_empties_the_base_first_and_stops_the_service(tmp_path) -> None:
    box = RestoreBox(tmp_path)
    done = box.run(DUMP)
    assert done.returncode == 0, done.stderr
    sql, args = (tmp_path / "psql.sql").read_text(encoding="utf-8"), (tmp_path / "psql.args").read_text(encoding="utf-8")
    assert sql.index("DROP SCHEMA public CASCADE") < sql.index("CREATE SCHEMA public") < sql.index("CREATE TABLE public.agents")
    assert "ON_ERROR_STOP=1" in args and "--single-transaction" in args
    assert (box.root / "memory" / "a.md").read_text(encoding="utf-8") == "от архива"
    units = [line for line in (tmp_path / "systemctl.log").read_text().splitlines() if not line.startswith("is-enabled")]
    assert units[0] == "stop onyx-watchdog.timer" and "stop onyx-core" in units
    assert units[-1].startswith("start ") and "onyx-core" in units[-1]


@pytest.mark.parametrize("trouble", ["psql", "cut"])
def test_failed_restore_says_so_and_changes_nothing(tmp_path, trouble) -> None:
    box = RestoreBox(tmp_path)
    if trouble == "psql":
        write(tmp_path / "psql_fails", "")
    done = box.run(DUMP if trouble == "psql" else "CREATE TABLE public.agents (id")
    assert done.returncode != 0 and "нищо не е сменено" in done.stderr
    assert (box.root / "memory" / "a.md").read_text(encoding="utf-8") == "сегашно"
    if trouble == "psql":
        assert (tmp_path / "systemctl.log").read_text().splitlines()[-1].startswith("start ")


class DeployBox:
    """scripts/stage15-setup.sh in a folder of its own, with stand-ins for everything outside it."""

    def __init__(self, tmp: Path) -> None:
        self.src, self.root, self.bin, self.tmp = tmp / "src", tmp / "opt", tmp / "bin", tmp
        write(self.src / "scripts" / "setup-local-computer.sh", "exit 0")
        shutil.copy(ROOT / "scripts" / "stage15-setup.sh", self.src / "scripts")
        for folder in (self.src, self.root):
            stand_in(folder / "ops", "backup.sh", "exit 0")
        write(self.src / "ops" / "restore.sh", "")
        self.release("НОВО")
        write(self.root / "core" / "version", "СТАРО")
        write(self.root / "studio" / "dist" / "index.html", "СТАРО")
        write(self.root / ".env", "")
        write(self.root / "models" / "onyx-brain.txt", "мозък")
        for folder in ("public", "dist"):
            for number in range(7):
                write(self.root / "studio" / folder / "brand" / f"logo{number}.svg", "лого")
            for number in range(50):
                write(self.root / "studio" / folder / "avatars" / f"{number}.webp", "лице")
        stand_in(self.root / ".venv" / "bin", "python", "exit 0")
        stand_in(self.root / ".venv" / "bin", "pip", f"[[ ! -e {tmp}/pip_fails ]]")
        stand_in(self.bin, "sleep", "exit 0")
        stand_in(self.bin, "df", "echo Avail; echo 9999M")
        stand_in(
            self.bin,
            "npm",
            f'[[ "$1" == ci ]] && exit 0\n[[ -e {tmp}/npm_fails ]] && exit 1\nmkdir -p dist && cp -a public/. dist/ && cp version dist/index.html',
        )
        # Пълен диск: спира само копирането на новото Studio, не и връщането.
        stand_in(
            self.bin,
            "rsync",
            f'if [[ -e {tmp}/disk_full && "$*" == *"stage15-build/ {self.root}/studio/" ]]; then\n'
            f'  cp {self.src}/studio/version {self.root}/studio/dist/index.html; echo "No space left on device" >&2; exit 11\nfi\n'
            f"exec {shutil.which('rsync')} \"$@\"",
        )
        stand_in(self.bin, "cp", f'[[ -e {tmp}/copy_fails && "$*" == *.part/core ]] && exit 1\nexec {shutil.which("cp")} "$@"')
        new = f'grep -q НОВО {self.root}/core/version'
        stand_in(self.bin, "systemctl", f'echo "$*" >> {tmp}/systemctl.log\n[[ -e {tmp}/restart_fails ]] && {new} && exit 1\nexit 0')
        stand_in(self.bin, "curl", f"[[ -e {tmp}/service_fails ]] && {new} && exit 7\nexit 0")

    def release(self, version: str) -> None:
        for path in ("core/version", "studio/version", "studio/public/icon.svg", "requirements.txt"):
            write(self.src / path, version)
        write(self.src / "core" / "migrations" / "010_agent_isolation.sql", version)

    def run(self, *args: str, trouble: str | None = None) -> subprocess.CompletedProcess:
        if trouble:
            write(self.tmp / trouble, "")
        env = {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}", "ONYX_ROOT": str(self.root)}
        script = str(self.src / "scripts" / "stage15-setup.sh")
        done = subprocess.run(["bash", script, *args], env=env, capture_output=True, text=True, timeout=60)
        if trouble:
            (self.tmp / trouble).unlink()
        assert not (self.root / "backups" / "stage15-build").exists()
        studio = self.root / "studio"
        for folder in ("public", "dist"):
            assert len(list((studio / folder / "brand").iterdir())) >= 7
            assert len(list((studio / folder / "avatars").iterdir())) >= 50
        assert (self.root / "models" / "onyx-brain.txt").read_text(encoding="utf-8") == "мозък"
        return done

    def live(self) -> tuple[str, str]:
        return tuple((self.root / path).read_text(encoding="utf-8") for path in ("core/version", "studio/dist/index.html"))


@pytest.fixture
def box(tmp_path):
    if os.geteuid() != 0 or not shutil.which("rsync"):
        pytest.skip("скриптът иска root и rsync")
    return DeployBox(tmp_path)


def test_deploy_check_changes_nothing(box) -> None:
    done = box.run("--check")
    assert done.returncode == 0, done.stderr
    assert "studio/public/avatars=50" in done.stdout and "studio/public/brand=7" in done.stdout
    assert box.live() == ("СТАРО", "СТАРО") and not (box.root / "backups").exists()


@pytest.mark.parametrize("trouble", ["npm_fails", "pip_fails", "copy_fails", "disk_full", "restart_fails", "service_fails"])
def test_failed_deploy_leaves_the_old_version_working(box, trouble) -> None:
    done = box.run(trouble=trouble)
    assert done.returncode != 0 and "ERROR" in done.stderr
    assert box.live() == ("СТАРО", "СТАРО")
    assert not (box.root / "core" / "migrations").exists()
    assert not list(box.root.glob("backups/*.part")), "недовършеното копие не остава да заема място"
    early = trouble in {"npm_fails", "pip_fails", "copy_fails"}
    assert (box.tmp / "systemctl.log").exists() is not early, "услугата се пуска отново само ако нещо е сменено"
    assert ("върнах предишната версия" in done.stdout) is not early


def test_rollback_returns_the_version_before_stage15_and_keeps_new_images(box) -> None:
    done = box.run()
    assert done.returncode == 0, done.stderr
    assert box.live() == ("НОВО", "НОВО")
    for folder in ("public", "dist"):
        write(box.root / "studio" / folder / "avatars" / "нов.webp", "ново лице")
        write(box.root / "studio" / folder / "brand" / "logo0.svg", "ново лого")

    box.release("НОВО-ДВЕ")
    assert box.run(trouble="npm_fails").returncode != 0
    assert box.live() == ("НОВО", "НОВО")
    assert box.run(trouble="service_fails").returncode != 0
    assert box.live() == ("НОВО", "НОВО"), "връща се това, което е работило преди опита"
    assert box.run().returncode == 0
    assert box.live() == ("НОВО-ДВЕ", "НОВО-ДВЕ")

    done = box.run("--rollback")
    assert done.returncode == 0, done.stderr
    assert box.live() == ("СТАРО", "СТАРО")
    for folder in ("public", "dist"):
        assert (box.root / "studio" / folder / "avatars" / "нов.webp").is_file()
        assert (box.root / "studio" / folder / "brand" / "logo0.svg").read_text(encoding="utf-8") == "ново лого"
