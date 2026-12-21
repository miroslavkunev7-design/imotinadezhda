from pathlib import Path

from core.automation.engine import AutomationEngine
from core.automation.runner import AutomationRunner
from core.automation.store import AutomationStore
from core.config import Settings


class DummyLLM:
    async def chat(self, messages, model=None, stream=False):
        return "ok"


def test_engine_restore_schedules_enabled_cron(tmp_path: Path) -> None:
    settings = Settings(
        postgres_password="p",
        onyx_api_token="t",
        onyx_workspace_dir=tmp_path / "workspace",
        onyx_inbox_dir=tmp_path / "workspace" / "inbox",
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
    )
    store = AutomationStore()
    created = store.create_automation(
        {
            "name": "morning",
            "webhook_slug": "morning",
            "trigger_type": "cron",
            "trigger_config": {"cron": "0 9 * * *"},
            "prompt_template": "бриф",
            "enabled": True,
        }
    )
    engine = AutomationEngine(settings, store, AutomationRunner(store, DummyLLM()))
    engine.start()
    try:
        restored = engine.restore()
        assert created["id"] in restored
        assert engine.scheduler is not None
        assert engine.scheduler.get_job(f"auto-{created['id']}") is not None
        assert str(engine.scheduler.timezone) == "Europe/Sofia"
    finally:
        engine.shutdown()
