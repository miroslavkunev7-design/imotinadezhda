"""APScheduler engine with Europe/Sofia timezone and restore-on-restart."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from core.automation.runner import AutomationRunner
from core.automation.store import AutomationStore
from core.config import Settings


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
            if automation.get("enabled"):
                self.schedule(automation)
                restored.append(str(automation["id"]))
        return restored

    def schedule(self, automation: dict[str, Any]) -> None:
        if self.scheduler is None:
            return
        trigger_type = automation.get("trigger_type")
        job_id = f"auto-{automation['id']}"
        if self.scheduler.get_job(job_id):
            self.scheduler.remove_job(job_id)
        if trigger_type == "cron":
            from apscheduler.triggers.cron import CronTrigger

            expr = (automation.get("trigger_config") or {}).get("cron") or "0 9 * * *"
            trigger = CronTrigger.from_crontab(expr, timezone="Europe/Sofia")
            self.scheduler.add_job(self._run_job, trigger, id=job_id, args=[str(automation["id"]), "cron"])
        elif trigger_type == "interval":
            seconds = int((automation.get("trigger_config") or {}).get("seconds") or 3600)
            self.scheduler.add_job(
                self._run_job,
                "interval",
                seconds=max(1, seconds),
                id=job_id,
                args=[str(automation["id"]), "interval"],
            )

    def unschedule(self, automation_id: str) -> None:
        if self.scheduler is None:
            return
        job_id = f"auto-{automation_id}"
        if self.scheduler.get_job(job_id):
            self.scheduler.remove_job(job_id)

    def _run_job(self, automation_id: str, source: str) -> None:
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
