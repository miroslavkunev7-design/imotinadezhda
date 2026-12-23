"""APScheduler engine with Europe/Sofia timezone and restore-on-restart."""

from __future__ import annotations

import asyncio
import logging
import threading
from collections.abc import Callable
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from core.automation.inbox import InboxWatch, describe_file, is_ready_name, wait_until_whole
from core.automation.runner import AutomationRunner, Interrupted
from core.automation.store import AutomationStore
from core.automation.triggers import build_trigger, describe_schedule, once_at
from core.config import Settings

log = logging.getLogger("onyx.automation")

# Пропуснато пускане, докато процесът е бил зает, се изпълнява до един час по-късно.
GRACE_SECONDS = 3600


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
        self.inbox = InboxWatch(self._file_seen)
        # The files of one agent. create_app gives the real one: an isolated agent has a folder of its own.
        self.settings_for: Callable[[str | None], Settings] = lambda _agent_id: settings
        self._arriving: set[Path] = set()
        self._lock = threading.Lock()
        self._started = False

    @property
    def observer(self) -> Any:
        return self.inbox._observer

    def start(self) -> None:
        if self._started:
            return
        from apscheduler.schedulers.background import BackgroundScheduler

        self.scheduler = BackgroundScheduler(
            timezone="Europe/Sofia", job_defaults={"misfire_grace_time": GRACE_SECONDS, "coalesce": True}
        )
        self.scheduler.start()
        self.runner.closed = False
        self.store.fail_interrupted()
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
        self.inbox.stop()
        self.runner.close()
        if self.scheduler is not None:
            self.scheduler.shutdown(wait=False)
            self.scheduler = None
        self._started = False

    # ------------------------------------------------------------------ schedules

    def restore(self) -> list[str]:
        restored: list[str] = []
        for automation in self.store.list_automations():
            if not automation.get("enabled"):
                continue
            try:
                missed = self._was_missed(automation)
                self.schedule(automation)
            except Exception:  # noqa: BLE001 - една грешна рутина не бива да спира целия сървър
                log.exception("рутина %s не може да се насрочи и е спряна", automation["id"])
                self._pause_broken(automation)
                continue
            if missed:
                self.run_soon(str(automation["id"]), "missed")
            restored.append(str(automation["id"]))
        return restored

    def _was_missed(self, automation: dict[str, Any]) -> bool:
        """The server was off when this had to run. It then runs once now, however many times were missed."""
        now, kind = datetime.now(timezone.utc), automation.get("trigger_type")
        if kind == "once":
            return once_at(automation) <= now
        config = automation.get("trigger_config") or {}
        if kind != "cron" and not (kind == "interval" and "seconds" not in config):
            return False
        planned = automation.get("next_run_at")
        if isinstance(planned, str):
            planned = datetime.fromisoformat(planned)
        return bool(planned) and planned <= now - timedelta(seconds=1)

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
        kind = automation["trigger_type"]
        if kind == "file_watch":
            self._follow(automation)
        elif trigger is not None and not (kind == "once" and once_at(automation) <= datetime.now(timezone.utc)):
            self.scheduler.add_job(self._run_job, trigger, id=job_id, args=[str(automation["id"]), kind])
        self.store.set_next_run(str(automation["id"]), self.next_run(automation))

    def unschedule(self, automation_id: str) -> None:
        if self.scheduler is None:
            return
        job_id = f"auto-{automation_id}"
        if self.scheduler.get_job(job_id):
            self.scheduler.remove_job(job_id)
        self.store.set_next_run(automation_id, None)

    def next_run(self, automation: dict[str, Any]) -> datetime | None:
        """When it runs next, in Bulgarian time. None for a paused routine and for one that waits for an event."""
        if not automation.get("enabled"):
            return None
        job = self.scheduler.get_job(f"auto-{automation['id']}") if self.scheduler is not None else None
        if job is not None:
            return job.next_run_time
        with suppress(ValueError):
            trigger, now = build_trigger(automation), datetime.now(timezone.utc)
            moment = trigger.get_next_fire_time(None, now) if trigger is not None else None
            return moment if moment and moment > now else None
        return None

    def view(self, automation: dict[str, Any]) -> dict[str, Any]:
        """A routine as Studio and the chat see it: the schedule in words, the next run and never the secret."""
        row = {key: value for key, value in automation.items() if key != "webhook_secret"}
        row |= {"schedule": describe_schedule(automation), "next_run_at": self.next_run(automation)}
        if automation.get("trigger_type") == "webhook":
            row |= {"hook_path": f"/api/hooks/{automation['webhook_slug']}", "has_secret": bool(automation.get("webhook_secret"))}
        return row

    # ------------------------------------------------------------------ running

    def run_soon(self, automation_id: str, source: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        """Start a run in the background and return its row at once. A run may take minutes on this machine."""
        run = self.store.create_run(automation_id, source, payload or {})
        args = [automation_id, source, payload, run]
        if self.scheduler is not None:
            self.scheduler.add_job(self._run_job, args=args, misfire_grace_time=None)
        else:
            threading.Thread(target=self._run_job, args=args, daemon=True).start()
        return run

    def _run_job(
        self, automation_id: str, source: str, payload: dict[str, Any] | None = None, run: dict[str, Any] | None = None
    ) -> None:
        # Рутината може да е изтрита, докато чака или работи.
        with suppress(KeyError):
            try:
                asyncio.run(self.runner.run(automation_id, trigger_source=source, payload=payload, run=run))
            except Interrupted:
                # Сървърът спира. Записаният час остава минал и затова рутината тръгва пак при следващия старт.
                return
        self._after_run(automation_id, source)

    def _after_run(self, automation_id: str, source: str) -> None:
        automation = self.store.get_automation(automation_id)
        if not automation:
            return
        if automation["trigger_type"] == "once" and source in {"once", "missed"}:
            self.store.update_automation(automation_id, {"enabled": False})
            self.store.set_next_run(automation_id, None)
        elif automation.get("enabled"):
            self.store.set_next_run(automation_id, self.next_run(automation))

    # ------------------------------------------------------------------ new files

    def inbox_for(self, agent_id: str | None) -> Path:
        """An isolated agent has an inbox in its own folder. The others share the common one."""
        scoped = self.settings_for(agent_id)
        if scoped.onyx_workspace_dir == self.settings.onyx_workspace_dir:
            return Path(self.settings.onyx_inbox_dir)
        return scoped.onyx_workspace_dir / "inbox"

    def _start_file_watch(self) -> None:
        Path(self.settings.onyx_inbox_dir).mkdir(parents=True, exist_ok=True)
        for automation in self._waiting_for_files():
            self._follow(automation)
            self._catch_up(automation)

    def _waiting_for_files(self) -> list[dict[str, Any]]:
        return [row for row in self.store.list_automations() if row.get("enabled") and row.get("trigger_type") == "file_watch"]

    def _follow(self, automation: dict[str, Any]) -> None:
        # Без агент няма и папка: рутината се трие заедно с него.
        with suppress(LookupError):
            self.inbox.follow(self.inbox_for(automation.get("agent_id")))

    def _catch_up(self, automation: dict[str, Any]) -> None:
        """Files that came while the server was off and after the routine was last switched on or changed."""
        since = automation.get("updated_at") or automation.get("created_at")
        with suppress(LookupError, OSError):
            folder = self.inbox_for(automation.get("agent_id")).resolve()
            known = {str((run.get("input") or {}).get("file")) for run in self.store.list_runs(str(automation["id"]), 500)}
            scoped = self.settings_for(automation.get("agent_id"))
            for path in sorted(folder.iterdir(), key=lambda item: item.stat().st_mtime)[-20:]:
                came = datetime.fromtimestamp(path.stat().st_mtime, timezone.utc)
                if path.is_file() and is_ready_name(path) and since and came > since and _name_for(scoped, path) not in known:
                    self.run_soon(str(automation["id"]), "file_watch", describe_file(scoped, path))

    def _file_seen(self, folder: Path, path: Path) -> None:
        """Called by the folder watcher. The waiting and the work go to the scheduler's threads."""
        with self._lock:
            if path in self._arriving:
                return
            self._arriving.add(path)
        if self.scheduler is not None:
            self.scheduler.add_job(self._file_arrived, args=[folder, path], misfire_grace_time=None)
        else:
            threading.Thread(target=self._file_arrived, args=[folder, path], daemon=True).start()

    def _file_arrived(self, folder: Path, path: Path) -> None:
        try:
            whole = wait_until_whole(path)
        finally:
            with self._lock:
                self._arriving.discard(path)
        if not whole:
            return
        for automation in self._waiting_for_files():
            with suppress(LookupError, OSError):
                if self.inbox_for(automation.get("agent_id")).resolve() == folder:
                    scoped = self.settings_for(automation.get("agent_id"))
                    self.run_soon(str(automation["id"]), "file_watch", describe_file(scoped, path))


def _name_for(settings: Settings, path: Path) -> str:
    root = settings.onyx_workspace_dir.resolve()
    return str(path.relative_to(root)) if path.is_relative_to(root) else path.name
