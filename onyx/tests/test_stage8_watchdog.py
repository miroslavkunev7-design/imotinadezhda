from fastapi.testclient import TestClient

from core.automation.store import AutomationStore
from ops.watchdog import Watchdog, disk_severity


def test_disk_thresholds() -> None:
    assert disk_severity(80) is None
    assert disk_severity(80.1) == "warn"
    assert disk_severity(90) == "warn"
    assert disk_severity(90.1) == "critical"


def test_watchdog_restarts_down_service_once(settings) -> None:
    store = AutomationStore()
    state = {"onyx-core": False}
    restarts: list[str] = []

    def active(name: str, _kind: str) -> bool:
        if name == "onyx-core":
            return state["onyx-core"]
        return True

    def restart(name: str, _kind: str) -> bool:
        restarts.append(name)
        state[name] = True
        return True

    report = Watchdog(
        settings,
        store,
        disk_percent=lambda: 91.0,
        ram_percent=lambda: 40.0,
        service_active=active,
        restart_service=restart,
    ).run(restart=True)
    assert report["disk_severity"] == "critical"
    assert restarts == ["onyx-core"]
    assert any(item["name"] == "onyx-core" and item["restarted"] for item in report["services"])
    notes = store.list_notifications()
    assert any("рестарт" in item["title"] for item in notes)
    assert any(item["severity"] == "critical" and "диск" in item["title"].lower() or "Диск" in item["title"] for item in notes)


def test_watchdog_endpoint(client: TestClient, auth_header: dict[str, str]) -> None:
    assert client.get("/api/system/watchdog").status_code == 401
    response = client.get("/api/system/watchdog", headers=auth_header)
    assert response.status_code == 200
    report = response.json()["report"]
    assert "disk_percent" in report
    assert "services" in report
