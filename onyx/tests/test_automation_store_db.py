from core.automation.store import AutomationStore
from core.db import Database


class FakePostgres:
    pool = object()

    def __init__(self) -> None:
        self.rows = [{"id": "db-1", "name": "from-postgres", "enabled": True}]

    def list_automations(self):
        return list(self.rows)

    def get_automation(self, automation_id: str):
        return self.rows[0] if automation_id == "db-1" else None


def test_database_exposes_automation_crud() -> None:
    for name in (
        "list_automations",
        "get_automation",
        "get_automation_by_webhook_slug",
        "create_automation",
        "update_automation",
        "delete_automation",
        "create_automation_run",
        "update_automation_run",
        "list_automation_runs",
        "add_notification",
        "list_notifications",
        "mark_notification_read",
    ):
        assert hasattr(Database, name)


def test_store_uses_postgres_when_db_has_pool_and_crud() -> None:
    store = AutomationStore(FakePostgres())
    assert store._use_db() is True
    assert store.list_automations()[0]["name"] == "from-postgres"


def test_store_stays_in_memory_without_db() -> None:
    store = AutomationStore()
    created = store.create_automation(
        {
            "name": "local",
            "webhook_slug": "local",
            "trigger_type": "interval",
            "prompt_template": "ping",
        }
    )
    assert store.uses_postgres() is False
    assert store.get_automation(created["id"])["name"] == "local"
