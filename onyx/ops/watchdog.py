"""Local watchdog for disk, RAM, and Onyx services."""

from __future__ import annotations

import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import psutil

from core.config import Settings

SERVICES = (
    ("onyx-core", "systemd"),
    ("onyx-voice", "systemd"),
    ("ollama", "systemd"),
    ("onyx-postgres", "docker"),
    ("onyx-searxng", "docker"),
    ("onyx-livekit", "docker"),
    ("onyx-caddy", "docker"),
)


def disk_severity(percent: float) -> str | None:
    if percent > 90:
        return "critical"
    if percent > 80:
        return "warn"
    return None


class Watchdog:
    def __init__(
        self,
        settings: Settings,
        store: Any,
        *,
        disk_percent: Callable[[], float] | None = None,
        ram_percent: Callable[[], float] | None = None,
        service_active: Callable[[str, str], bool] | None = None,
        restart_service: Callable[[str, str], bool] | None = None,
    ) -> None:
        self.settings = settings
        self.store = store
        self.disk_percent = disk_percent or (lambda: float(psutil.disk_usage("/").percent))
        self.ram_percent = ram_percent or (lambda: float(psutil.virtual_memory().percent))
        self.service_active = service_active or _service_active
        self.restart_service = restart_service or _restart_service

    @property
    def report_path(self) -> Path:
        return self.settings.onyx_memory_dir / "watchdog-last.json"

    def run(self, restart: bool = True) -> dict[str, Any]:
        disk = self.disk_percent()
        ram = self.ram_percent()
        severity = disk_severity(disk)
        services: list[dict[str, Any]] = []
        notifications: list[dict[str, Any]] = []
        if severity:
            notifications.append(
                self.store.add_notification(
                    title="Watchdog диск",
                    body=f"Дискът е запълнен на {disk:.1f}%",
                    severity=severity,
                )
            )
        if ram > 90:
            notifications.append(
                self.store.add_notification(
                    title="Watchdog RAM",
                    body=f"RAM е на {ram:.1f}%",
                    severity="warn" if ram <= 95 else "critical",
                )
            )
        for name, kind in SERVICES:
            active = self.service_active(name, kind)
            restarted = False
            recovered = active
            if not active and restart:
                restarted = bool(self.restart_service(name, kind))
                recovered = self.service_active(name, kind)
                notifications.append(
                    self.store.add_notification(
                        title=f"Watchdog рестарт: {name}",
                        body=(
                            f"{name} беше down. Направен е един автоматичен рестарт. "
                            f"След опита услугата е {'active' if recovered else 'все още down'}."
                        ),
                        severity="critical" if not recovered else "warn",
                    )
                )
            services.append(
                {
                    "name": name,
                    "kind": kind,
                    "active": recovered if restarted else active,
                    "restarted": restarted,
                }
            )
        report = {
            "ok": all(item["active"] for item in services) and severity != "critical",
            "checked_at": datetime.now(timezone.utc).isoformat(),
            "disk_percent": disk,
            "ram_percent": ram,
            "disk_severity": severity,
            "services": services,
            "notifications": len(notifications),
        }
        self.report_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.report_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(self.report_path)
        return report

    def last_or_live(self) -> dict[str, Any]:
        if self.report_path.is_file():
            return json.loads(self.report_path.read_text(encoding="utf-8"))
        return self.run(restart=False)


def _service_active(name: str, kind: str) -> bool:
    command = (
        ["systemctl", "is-active", "--quiet", name]
        if kind == "systemd"
        else ["docker", "inspect", "-f", "{{.State.Running}}", name]
    )
    try:
        completed = subprocess.run(command, check=False, capture_output=True, text=True)
    except FileNotFoundError:
        return False
    if kind == "systemd":
        return completed.returncode == 0
    return completed.returncode == 0 and completed.stdout.strip() == "true"


def _restart_service(name: str, kind: str) -> bool:
    command = ["systemctl", "restart", name] if kind == "systemd" else ["docker", "restart", name]
    try:
        completed = subprocess.run(command, check=False, capture_output=True)
    except FileNotFoundError:
        return False
    return completed.returncode == 0


def main() -> None:
    from core.automation.store import AutomationStore
    from core.config import get_settings
    from core.db import Database

    settings = get_settings()
    db = Database(settings)
    db.open()
    try:
        report = Watchdog(settings, AutomationStore(db)).run(restart=True)
        print(json.dumps(report, ensure_ascii=False))
    finally:
        db.close()


if __name__ == "__main__":
    main()
