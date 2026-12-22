"""APScheduler engine with Europe/Sofia timezone and restore-on-restart."""

from __future__ import annotations

import asyncio
import logging
from contextlib import suppress
from pathlib import Path
from typing import Any

from core.automation.runner import AutomationRunner
from core.automation.store import AutomationStore
from core.automation.triggers import build_trigger
from core.config import Settings

log = logging.getLogger("onyx.automation")


class AutomationEngine:
    def __init__(
        self,
        settings: Settings,
        store: AutomationStore,
        runner: AutomationRunner,
    ) -> None:
        self.settings = settings
        self.store = store
        self.runner = runner
        self.scheduler = None
        self.observer = None
        self._started = False

    def start(self) -> None:
        if self._started:
            return
        from apscheduler.schedulers.background import BackgroundScheduler

        self.scheduler = BackgroundScheduler(timezone="Europe/Sofia")
        self.scheduler.start()
        self.restore()
        self._start_file_watch()
        self.schedule_sleep()
        self.schedule_auction_reminders()
        self._started = True

    def schedule_auction_reminders(self) -> None:
        if self.scheduler is None:
            return
        if self.scheduler.get_job("onyx-auction-reminders"):
            self.scheduler.remove_job("onyx-auction-reminders")
        self.scheduler.add_job(self._run_auction_reminders, "interval", hours=6, id="onyx-auction-reminders")

    def _run_auction_reminders(self) -> None:
        callback = getattr(self, "auction_reminder", None)
        if callback is None:
            return
        callback()

    def schedule_sleep(self) -> None:
        if self.scheduler is None:
            return
        from apscheduler.triggers.cron import CronTrigger

        if self.scheduler.get_job("onyx-sleep"):
            self.scheduler.remove_job("onyx-sleep")
        self.scheduler.add_job(
            self._run_sleep,
            CronTrigger(hour=3, minute=0, timezone="Europe/Sofia"),
            id="onyx-sleep",
        )

    def _run_sleep(self) -> None:
        callback = getattr(self, "sleep_runner", None)
        if callback is None:
            return
        asyncio.run(callback())

    def shutdown(self) -> None:
        if self.observer is not None:
            self.observer.stop()
            self.observer.join(timeout=2)
            self.observer = None
        if self.scheduler is not None:
            self.scheduler.shutdown(wait=False)
            self.scheduler = None
        self._started = False

    def restore(self) -> list[str]:
        restored: list[str] = []
        for automation in self.store.list_automations():
            if not automation.get("enabled"):
                continue
            try:
                self.schedule(automation)
            except Exception:  # noqa: BLE001 - една грешна рутина не бива да спира целия сървър
                log.exception("рутина %s не може да се насрочи и е спряна", automation["id"])
                self._pause_broken(automation)
                continue
            restored.append(str(automation["id"]))
        return restored

    def _pause_broken(self, automation: dict[str, Any]) -> None:
        automation_id = str(automation["id"])
        self.store.update_automation(automation_id, {"enabled": False})
        self.store.add_notification(
            title=f"Спряна рутина: {automation['name']}",
            body="Не е ясно кога да тръгва, затова е на пауза. "
            "Изтрий я и я създай отново с ясен час, например „всеки ден в 9:30“.",
            severity="warn",
            automation_id=automation_id,
            agent_id=automation.get("agent_id"),
        )

    def schedule(self, automation: dict[str, Any]) -> None:
        if self.scheduler is None:
            return
        trigger = build_trigger(automation)
        job_id = f"auto-{automation['id']}"
        if self.scheduler.get_job(job_id):
            self.scheduler.remove_job(job_id)
        if trigger is not None:
            self.scheduler.add_job(
                self._run_job, trigger, id=job_id, args=[str(automation["id"]), automation["trigger_type"]]
            )

    def unschedule(self, automation_id: str) -> None:
        if self.scheduler is None:
            return
        job_id = f"auto-{automation_id}"
        if self.scheduler.get_job(job_id):
            self.scheduler.remove_job(job_id)

    def _run_job(self, automation_id: str, source: str) -> None:
        # Рутината може да е изтрита, докато чака или работи.
        with suppress(KeyError):
            asyncio.run(self.runner.run(automation_id, trigger_source=source))

    def _start_file_watch(self) -> None:
        inbox = Path(self.settings.onyx_inbox_dir)
        inbox.mkdir(parents=True, exist_ok=True)
        try:
            from watchdog.events import FileSystemEventHandler
            from watchdog.observers import Observer
        except ImportError:
            return

        engine = self

        class Handler(FileSystemEventHandler):
            def on_created(self, event):  # type: ignore[no-untyped-def]
                if event.is_directory:
                    return
                for automation in engine.store.list_automations():
                    if automation.get("enabled") and automation.get("trigger_type") == "file_watch":
                        engine._run_job(str(automation["id"]), "file_watch")

        self.observer = Observer()
        self.observer.schedule(Handler(), str(inbox), recursive=False)
        self.observer.start()
