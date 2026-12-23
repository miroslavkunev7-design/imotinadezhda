"""Routines on a live scheduler: they fire, carry their data, survive a restart and never lose a result."""

from __future__ import annotations

import asyncio
import json
import os
import threading
import time
from collections.abc import Callable, Iterator
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from fastapi.testclient import TestClient

from core.app import create_app
from core.automation import runner as runner_module
from core.automation.engine import AutomationEngine
from core.automation.runner import AutomationRunner
from core.automation.store import INTERRUPTED, AutomationStore
from core.computer.session import ComputerRuntime, FakeDriver
from core.memory.manager import MemoryManager
from tests.conftest import FakeEmbeddings, FakeLLM

SOON = 12.0


def wait_for(check: Callable[[], Any], seconds: float = SOON) -> Any:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if found := check():
            return found
        time.sleep(0.05)
    raise AssertionError("не се случи навреме")


class Desk:
    """An engine whose model writes down what it was asked. A second Desk on the same store is the server after a restart."""

    def __init__(self, settings, store: AutomationStore | None = None, answer: str = "Готово, прочетох го.") -> None:
        self.store = store or AutomationStore()
        self.asked: list[dict[str, Any]] = []
        self.answer = answer
        self.gate: threading.Event | None = None
        self.runner = AutomationRunner(self.store, None)
        self.runner.executor = self._work
        self.engine = AutomationEngine(settings, self.store, self.runner)

    async def _work(self, agent_id, prompt, data="", mode="ops", depth=None) -> str:
        self.asked.append({"agent": agent_id, "prompt": prompt, "data": json.loads(data) if data else {}})
        while self.gate is not None and not self.gate.is_set():
            await asyncio.sleep(0.02)
        return self.answer

    def add(self, trigger: str, config: dict | None = None, **extra: Any) -> dict[str, Any]:
        row = self.store.create_automation(
            {"name": "Проба", "prompt": "Обобщи го", "trigger_type": trigger, "trigger_config": config or {}, **extra}
        )
        self.engine.schedule(row)
        return row

    def runs(self, row: dict[str, Any]) -> list[dict[str, Any]]:
        return self.store.list_runs(row["id"], 500)


@pytest.fixture
def desk(settings) -> Iterator[Desk]:
    one = Desk(settings)
    one.engine.start()
    yield one
    one.engine.shutdown()


def at(delta: timedelta) -> str:
    return (datetime.now(timezone.utc) + delta).isoformat()


# ------------------------------------------------------------------ the clock


def test_a_repeating_routine_fires_by_itself(desk) -> None:
    row = desk.add("interval", {"seconds": 1})
    runs = wait_for(lambda: (done := [run for run in desk.runs(row) if run["status"] == "success"])[1:] and done)
    assert {run["trigger_source"] for run in runs} == {"interval"} and runs[0]["output"] == "Готово, прочетох го."
    assert desk.engine.view(row)["next_run_at"] > datetime.now(timezone.utc) - timedelta(seconds=2)


def test_a_one_time_routine_runs_once_and_rests(desk) -> None:
    row = desk.add("once", {"at": at(timedelta(seconds=1))})
    assert desk.engine.view(row)["next_run_at"] is not None
    wait_for(lambda: desk.store.get_automation(row["id"])["enabled"] is False)
    assert [run["status"] for run in desk.runs(row)] == ["success"]
    assert desk.engine.view(desk.store.get_automation(row["id"]))["next_run_at"] is None


def test_a_passed_hour_is_refused_when_asked_and_when_switched_on(desk) -> None:
    with pytest.raises(ValueError, match="вече е минал"):
        desk.add("once", {"at": at(timedelta(minutes=-5))})
    row = desk.add("once", {"at": at(timedelta(minutes=-5))}, enabled=False)
    with pytest.raises(ValueError, match="вече е минал"):
        desk.store.update_automation(row["id"], {"enabled": True})


def test_a_busy_process_does_not_lose_a_run(desk) -> None:
    job = desk.engine.scheduler.get_job(f"auto-{desk.add('cron', {'cron': '0 9 * * *'})['id']}")
    assert job.misfire_grace_time == 3600 and job.coalesce is True


# ------------------------------------------------------------------ a restart


def restarted(settings, before: Desk, **kwargs: Any) -> Desk:
    after = Desk(settings, before.store, **kwargs)
    after.engine.start()
    return after


def test_what_was_missed_while_the_server_was_off_runs_once(settings) -> None:
    before = Desk(settings)
    past = datetime.now(timezone.utc) - timedelta(days=3)
    daily = before.store.create_automation({"name": "Бриф", "prompt": "бриф", "trigger_type": "cron", "trigger_config": {"cron": "0 9 * * *"}})
    fresh = before.store.create_automation({"name": "Нова", "prompt": "нова", "trigger_type": "cron", "trigger_config": {"cron": "0 9 * * *"}})
    once = before.store.create_automation({"name": "Ток", "prompt": "Плати тока", "trigger_type": "once", "trigger_config": {"at": at(timedelta(days=1))}})
    daily["next_run_at"], once["trigger_config"] = past, {"at": past.isoformat()}
    after = restarted(settings, before)
    try:
        wait_for(lambda: before.store.get_automation(once["id"])["enabled"] is False)
        wait_for(lambda: len(before.store.list_notifications()) == 2)
        assert [run["trigger_source"] for run in after.runs(daily)] == ["missed"]
        assert after.runs(fresh) == [], "рутина, която още не е трябвало да тръгне, не тръгва"
        assert all("със закъснение" in note["title"] for note in before.store.list_notifications())
        assert wait_for(lambda: before.store.get_automation(daily["id"])["next_run_at"]) > datetime.now(timezone.utc)
        after.engine.restore()
        time.sleep(0.3)
        assert len(after.runs(daily)) == 1
    finally:
        after.engine.shutdown()


def test_a_run_cut_by_a_restart_is_marked_and_done_again(settings) -> None:
    before = Desk(settings)
    before.gate = threading.Event()
    before.engine.start()
    row = before.add("once", {"at": at(timedelta(seconds=0.5))})
    wait_for(lambda: before.asked)
    before.engine.shutdown()
    [cut] = wait_for(lambda: [run for run in before.runs(row) if run["status"] == "failed"])
    assert cut["error"] == INTERRUPTED and before.store.list_notifications() == []
    assert before.store.get_automation(row["id"])["enabled"] is True
    after = restarted(settings, before)
    try:
        wait_for(lambda: before.store.get_automation(row["id"])["enabled"] is False)
        assert sorted(run["status"] for run in after.runs(row)) == ["failed", "success"]
    finally:
        after.engine.shutdown()


def test_a_run_left_behind_by_a_crash_does_not_stay_running(settings) -> None:
    before = Desk(settings)
    row = before.store.create_automation({"name": "А", "prompt": "а", "trigger_type": "webhook"})
    run = before.store.create_run(row["id"], "webhook")
    before.store.update_run(run["id"], {"status": "running"})
    after = restarted(settings, before)
    after.engine.shutdown()
    assert (run["status"], run["error"]) == ("failed", INTERRUPTED) and run["finished_at"]


# ------------------------------------------------------------------ new files


def test_a_new_file_starts_the_routine_with_its_name_and_text(desk, settings) -> None:
    desk.add("file_watch")
    time.sleep(0.2)
    (settings.onyx_inbox_dir / "договор_Лозенец.txt").write_text("Наемът е 800 евро.", encoding="utf-8")
    asked = wait_for(lambda: desk.asked)[0]
    assert asked["data"] == {"file": "inbox/договор_Лозенец.txt", "bytes": len("Наемът е 800 евро.".encode()), "text": "Наемът е 800 евро."}


def test_a_file_is_read_only_when_it_is_whole(desk, settings) -> None:
    desk.add("file_watch")
    time.sleep(0.2)
    folder = settings.onyx_inbox_dir
    (folder / ".скрит").write_text("x", encoding="utf-8")
    (folder / "сваля-се.pdf.crdownload").write_text("x", encoding="utf-8")
    with (folder / "голям.csv").open("w", encoding="utf-8") as handle:
        for number in range(4):
            handle.write(f"ред,{number}\n")
            handle.flush()
            time.sleep(0.5)
    asked = wait_for(lambda: desk.asked)
    time.sleep(1.5)
    text = asked[0]["data"]["text"]
    assert len(asked) == 1 and all(piece in text for piece in ("ред", "0", "1", "2", "3"))


def test_a_file_renamed_into_the_folder_counts_once(desk, settings) -> None:
    desk.add("file_watch")
    time.sleep(0.2)
    part = settings.onyx_inbox_dir / ".качва-се.part"
    part.write_text("Готов текст", encoding="utf-8")
    part.rename(settings.onyx_inbox_dir / "качен.txt")
    wait_for(lambda: desk.asked)
    time.sleep(1.5)
    assert [asked["data"]["file"] for asked in desk.asked] == ["inbox/качен.txt"]


def test_a_broken_file_is_said_and_not_hidden(desk, settings) -> None:
    desk.add("file_watch")
    time.sleep(0.2)
    (settings.onyx_inbox_dir / "счупен.pdf").write_bytes(b"not a pdf")
    asked = wait_for(lambda: desk.asked)[0]["data"]
    assert asked["file"] == "inbox/счупен.pdf" and "не може да се прочете" in asked["note"] and "text" not in asked


def test_files_that_came_while_the_server_was_off_are_not_forgotten(settings) -> None:
    before = Desk(settings)
    row = before.store.create_automation({"name": "Папка", "prompt": "Обобщи", "trigger_type": "file_watch"})
    settings.onyx_inbox_dir.mkdir(parents=True, exist_ok=True)
    old, new = settings.onyx_inbox_dir / "стар.txt", settings.onyx_inbox_dir / "нов.txt"
    for path in (old, new):
        path.write_text(path.stem, encoding="utf-8")
    os.utime(old, (time.time() - 9000,) * 2)
    os.utime(new, (time.time() + 1,) * 2)
    for _ in range(2):
        after = restarted(settings, before)
        wait_for(lambda: before.runs(row) and all(run["status"] == "success" for run in before.runs(row)))
        time.sleep(0.2)
        after.engine.shutdown()
        assert [run["input"]["file"] for run in before.runs(row)] == ["inbox/нов.txt"]


# ------------------------------------------------------------------ results


def test_a_long_result_is_never_cut_silently(desk) -> None:
    desk.answer = "Наемът по този договор е висок. " * 80
    row = desk.add("webhook")
    asyncio.run(desk.runner.run(row["id"]))
    [note] = desk.store.list_notifications()
    assert len(note["body"]) < 700 and "Това е само началото" in note["body"] and "Автоматизации" in note["body"]
    assert desk.store.get_run(note["source_run_id"])["output"] == desk.answer


def test_a_failure_is_told_in_bulgarian_and_an_empty_answer_is_a_failure(desk, monkeypatch) -> None:
    async def no_pause(_seconds: float) -> None:
        return None

    desk.runner.sleeper = no_pause

    async def broken(*_args, **_kwargs) -> str:
        raise ConnectionError("All connection attempts failed")

    row = desk.add("webhook", max_retries=1)
    desk.runner.executor = broken
    run = asyncio.run(desk.runner.run(row["id"]))
    assert run["status"] == "failed" and run["attempt"] == 2 and "connection" not in run["error"].lower()
    desk.answer, desk.runner.executor = "  ", desk._work
    assert asyncio.run(desk.runner.run(row["id"]))["error"] == "моделът не върна отговор"

    async def endless(*_args, **_kwargs) -> str:
        await asyncio.sleep(60)
        return ""

    monkeypatch.setattr(runner_module, "RUN_SECONDS", 0.05)
    desk.runner.executor = endless
    slow = asyncio.run(desk.runner.run(row["id"]))
    assert slow["status"] == "failed" and slow["attempt"] == 1 and "беше спряна" in slow["error"]


def test_a_cancelled_run_is_written_down(desk) -> None:
    desk.gate = threading.Event()
    row = desk.add("webhook")

    async def cancelled() -> None:
        task = asyncio.create_task(desk.runner.run(row["id"]))
        while not desk.asked:
            await asyncio.sleep(0.01)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    asyncio.run(cancelled())
    assert desk.runs(row)[0]["status"] == "failed" and desk.runs(row)[0]["error"] == INTERRUPTED


# ------------------------------------------------------------------ through the API, with agents


@pytest.fixture
def live(settings, fake_db) -> Iterator[TestClient]:
    """The whole application with a working scheduler."""
    llm, embeddings = FakeLLM(), FakeEmbeddings()
    app = create_app(
        settings=settings,
        db=fake_db,
        llm=llm,
        embeddings=embeddings,
        memory=MemoryManager(settings, fake_db, llm, embeddings),
        computer=ComputerRuntime(settings, driver_factory=FakeDriver),
        run_migrations=False,
    )
    with TestClient(app, headers={"Authorization": "Bearer test-token"}) as client:
        yield client


def agent(client: TestClient, name: str, scope: str = "isolated") -> str:
    row = client.post("/api/agents", json={"name": name, "system_prompt": f"Ти си {name}.", "memory_scope": scope})
    return row.json()["agent"]["id"]


def test_an_upload_starts_only_the_routine_of_its_agent(live) -> None:
    anna, boris = agent(live, "Анна"), agent(live, "Борис")
    asked: list[tuple[str, str]] = []

    async def work(agent_id, prompt, data="", mode="ops", depth=None) -> str:
        asked.append((agent_id, data))
        return "Прочетох го."

    live.app.state.automation_runner.executor = work
    for owner in (anna, boris):
        made = live.post("/api/automations", json={"text": "когато дойде нов файл го обобщи", "agent_id": owner})
        assert made.json()["automation"]["schedule"] == "когато в папката за нови файлове се появи файл"
    time.sleep(0.2)
    sent = live.post(
        f"/api/files/upload?agent_id={anna}&folder=inbox", files={"file": ("оферта.txt", "Цена 90 000 евро", "text/plain")}
    ).json()
    assert sent["path"] == "inbox/оферта.txt"
    wait_for(lambda: asked)
    time.sleep(0.5)
    [(owner, data)] = asked
    assert owner == anna and json.loads(data) == {"file": "inbox/оферта.txt", "bytes": len("Цена 90 000 евро".encode()), "text": "Цена 90 000 евро"}
    live.post(f"/api/files/upload?agent_id={anna}&folder=inbox", files={"file": ("цени.csv", "град,цена\nСофия,90000\n", "text/csv")})
    tools = live.app.state.tools
    read = live.portal.call(lambda: tools.run("documents", {"action": "read", "path": "inbox/цени.csv"}, agent_id=anna))
    assert read["ok"] and "София" in read["result"]["text"] and "90000" in read["result"]["text"]
    assert live.get(f"/api/files/list?agent_id={boris}&path=inbox").json()["entries"] == []


def test_the_key_of_a_webhook_is_shown_once_and_opens_only_its_own_routine(live) -> None:
    make = lambda text: live.post("/api/automations", json={"text": text}).json()["automation"]  # noqa: E731
    first, second = make("пусни webhook когато дойде заявка"), make("пусни webhook когато дойде сигнал")
    key, address = first["webhook_secret"], first["hook_path"]
    assert len(key) >= 30 and key != second["webhook_secret"] and address == "/api/hooks/pusni-webhook-kogato-doyde-zayavka"
    listed = live.get("/api/automations").json()["automations"]
    assert all("webhook_secret" not in row and row["has_secret"] for row in listed)
    call = lambda path, token: live.post(path, json={"text": "x"}, headers={"Authorization": f"Bearer {token}".encode()}).status_code  # noqa: E731
    assert call(address, key) == 200 and call(second["hook_path"], key) == 401 and call(address, "ключ") == 401
    changed = live.patch(f"/api/automations/{first['id']}", json={"new_secret": True}).json()["automation"]
    assert changed["webhook_secret"] != key and call(address, key) == 401 and call(address, changed["webhook_secret"]) == 200


def test_a_caller_need_not_wait_for_the_model(live) -> None:
    made = live.post("/api/automations", json={"text": "пусни webhook когато дойде заявка"}).json()["automation"]
    answer = live.post(f"{made['hook_path']}?wait=false", json=["списък"]).json()["run"]
    assert set(answer) == {"id", "status", "created_at"}
    run = wait_for(lambda: (row := live.get(f"/api/automation-runs/{answer['id']}").json()["run"])["status"] == "success" and row)
    assert run["input"] == {"data": ["списък"]} and run["output"]
    started = live.post(f"/api/automations/{made['id']}/run?wait=false").json()["run"]
    assert started["status"] == "queued"
    wait_for(lambda: live.get(f"/api/automation-runs/{started['id']}").json()["run"]["status"] == "success")


def test_a_run_is_seen_only_by_its_own_agent(live) -> None:
    anna, boris = agent(live, "Анна"), agent(live, "Борис")
    made = live.post("/api/automations", json={"text": "всеки ден в 9 направи бриф", "agent_id": anna}).json()["automation"]
    run = live.post(f"/api/automations/{made['id']}/run?agent_id={anna}").json()["run"]
    assert live.get(f"/api/automation-runs/{run['id']}?agent_id={anna}").json()["run"]["output"]
    assert live.get(f"/api/automation-runs/{run['id']}?agent_id={boris}").status_code == 404
    assert live.get(f"/api/automation-runs/{run['id']}").status_code == 404


def test_the_answer_says_when_it_will_run_and_the_time_can_be_changed(live) -> None:
    made = live.post("/api/automations", json={"text": "всеки понеделник и четвъртък в 10 направи бриф"}).json()["automation"]
    assert made["schedule"] == "всеки понеделник и четвъртък в 10:00 ч." and made["mode"] == "strategist"
    assert datetime.fromisoformat(made["next_run_at"]).hour == 10
    changed = live.patch(f"/api/automations/{made['id']}", json={"text": "всеки ден в 7 направи бриф"}).json()["automation"]
    assert changed["schedule"] == "всеки ден в 7:00 ч." and datetime.fromisoformat(changed["next_run_at"]).hour == 7
    paused = live.patch(f"/api/automations/{made['id']}", json={"enabled": False}).json()["automation"]
    assert paused["next_run_at"] is None
    refused = live.patch(f"/api/automations/{made['id']}", json={"text": "направи бриф от време на време"})
    assert refused.status_code == 400 and "не е ясно кога" in refused.json()["detail"]


def test_a_new_hour_wakes_up_a_reminder_that_is_over(live) -> None:
    made = live.post("/api/automations", json={"text": "утре в 10 ми напомни за огледа"}).json()["automation"]
    # Така остава, след като е свършила.
    live.patch(f"/api/automations/{made['id']}", json={"enabled": False})
    again = live.patch(f"/api/automations/{made['id']}", json={"text": "след 3 дни в 11 ми напомни за огледа"}).json()["automation"]
    assert again["enabled"] is True and datetime.fromisoformat(again["next_run_at"]).hour == 11
