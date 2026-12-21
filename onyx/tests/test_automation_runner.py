import asyncio

from core.automation.runner import AutomationRunner
from core.automation.store import AutomationStore


class FlakyLLM:
    def __init__(self, fail_times: int) -> None:
        self.fail_times = fail_times
        self.calls = 0

    async def chat(self, messages, model=None, stream=False):
        self.calls += 1
        if self.calls <= self.fail_times:
            raise RuntimeError("temporary")
        return "готово"


def test_runner_retries_then_notifies_success() -> None:
    store = AutomationStore()
    automation = store.create_automation(
        {
            "name": "retry-me",
            "webhook_slug": "retry-me",
            "trigger_type": "interval",
            "trigger_config": {"seconds": 60},
            "prompt_template": "направи отчет",
            "max_retries": 2,
        }
    )
    sleeps: list[float] = []

    async def fake_sleep(seconds: float) -> None:
        sleeps.append(seconds)

    runner = AutomationRunner(store, FlakyLLM(fail_times=1), sleeper=fake_sleep)
    run = asyncio.run(runner.run(automation["id"], trigger_source="manual"))
    assert run["status"] == "success"
    assert sleeps == [1]
    notes = store.list_notifications()
    assert notes and notes[0]["severity"] == "info"


def test_runner_notifies_after_exhausted_retries() -> None:
    store = AutomationStore()
    automation = store.create_automation(
        {
            "name": "fail-me",
            "webhook_slug": "fail-me",
            "trigger_type": "interval",
            "prompt_template": "падни",
            "max_retries": 1,
        }
    )

    async def fake_sleep(_seconds: float) -> None:
        return None

    runner = AutomationRunner(store, FlakyLLM(fail_times=5), sleeper=fake_sleep)
    run = asyncio.run(runner.run(automation["id"]))
    assert run["status"] == "failed"
    assert store.list_notifications()[0]["severity"] == "critical"
