"""Run automations through the local agent loop with retries and notifications."""

from __future__ import annotations

import asyncio
import json
import logging
import re
from collections.abc import Awaitable, Callable
from contextlib import suppress
from datetime import datetime, timezone
from typing import Any

from core.automation.store import INTERRUPTED, AutomationStore

log = logging.getLogger("onyx.automation")

# На този процесор един отговор отнема минути, но рутина без край би държала модела за всички.
RUN_SECONDS = 1800
NOTE_CHARS = 500


class Interrupted(RuntimeError):
    """The server is stopping. The routine did not fail and has to run again after the start."""


class AutomationRunner:
    def __init__(
        self,
        store: AutomationStore,
        llm: Any,
        tools: Any | None = None,
        loop: Any | None = None,
        sleeper: Any | None = None,
    ) -> None:
        self.store = store
        self.llm = llm
        self.tools = tools
        self.loop = loop
        self.sleeper = sleeper or asyncio.sleep
        # The chat engine: the routine speaks with its agent's rules, lessons and permissions.
        self.executor: Callable[..., Awaitable[str]] | None = None
        self._working: dict[asyncio.Future[str], str] = {}
        self.closed = False
        self.notify_success: Callable[[str | None], bool] = lambda _agent_id: True

    async def run(
        self,
        automation_id: str,
        trigger_source: str = "manual",
        payload: dict[str, Any] | None = None,
        run: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """The run row may be made in advance, so that the caller knows its number before the work starts."""
        automation = self.store.get_automation(automation_id)
        if not automation:
            raise KeyError("automation not found")
        max_retries = int(automation.get("max_retries") or 0)
        agent_id = automation.get("agent_id")
        run = run or self.store.create_run(automation_id, trigger_source, payload or {})
        for attempt in range(1, max_retries + 2):
            self._save_run(run["id"], status="running", attempt=attempt, started_at=datetime.now(timezone.utc))
            try:
                output = await self._work(automation, payload or {})
            except asyncio.CancelledError:
                self._interrupted(run["id"])
                raise
            except Exception as exc:
                if self.closed:
                    self._interrupted(run["id"])
                    raise Interrupted(INTERRUPTED) from exc
                last_error = _reason(exc)
                log.warning("рутина %s, опит %s: %s", automation_id, attempt, exc)
                # Втори опит след изтекло време само би държал модела още толкова.
                if attempt <= max_retries and not isinstance(exc, TimeoutError):
                    await self.sleeper(2 ** (attempt - 1))
                    continue
                failed = self._save_run(
                    run["id"], status="failed", error=last_error, finished_at=datetime.now(timezone.utc)
                )
                self.store.add_notification(
                    title=f"Грешка: {automation['name']}",
                    body=last_error,
                    severity="critical",
                    automation_id=automation_id,
                    source_run_id=run["id"],
                    agent_id=agent_id,
                )
                return failed
            finished = self._save_run(
                run["id"], status="success", output=output, error=None, finished_at=datetime.now(timezone.utc)
            )
            if self.notify_success(agent_id):
                self.store.add_notification(
                    title=f"Автоматизация{' (със закъснение)' if trigger_source == 'missed' else ''}: {automation['name']}",
                    body=shorten(output),
                    severity="info",
                    automation_id=automation_id,
                    source_run_id=run["id"],
                    agent_id=agent_id,
                )
            return finished
        return run

    def _interrupted(self, run_id: str) -> None:
        with suppress(KeyError):
            self._save_run(run_id, status="failed", error=INTERRUPTED, finished_at=datetime.now(timezone.utc))

    def _save_run(self, run_id: str, **patch: Any) -> dict[str, Any]:
        """The run goes away together with its automation, for example when the agent is deleted. Then the work ends here."""
        row = self.store.update_run(run_id, patch)
        if row is None:
            raise KeyError("automation not found")
        return row

    async def _work(self, automation: dict[str, Any], payload: dict[str, Any]) -> str:
        """A task of its own, so that stop_agent ends the routine and not the request that waits for it."""
        task = asyncio.ensure_future(asyncio.wait_for(self._execute(automation, payload), RUN_SECONDS))
        self._working[task] = str(automation.get("agent_id") or "")
        try:
            output = await task
            if not output.strip():
                raise RuntimeError("моделът не върна отговор")
            return output
        except asyncio.CancelledError:
            if (waiting := asyncio.current_task()) and waiting.cancelling():
                raise
            raise RuntimeError("рутината е спряна") from None
        finally:
            del self._working[task]

    def stop_agent(self, agent_id: str) -> None:
        """Called before an agent is deleted. Scheduled routines work in threads, each with a loop of its own."""
        self._cancel([task for task, owner in list(self._working.items()) if owner == str(agent_id)])

    def close(self) -> None:
        """The server stops: what works now is written down as interrupted and starts again with the next start."""
        self.closed = True
        self._cancel(list(self._working))

    def _cancel(self, tasks: list[asyncio.Future[str]]) -> None:
        for task in tasks:
            # The loop of a thread that has just finished is closed already.
            with suppress(RuntimeError):
                task.get_loop().call_soon_threadsafe(task.cancel)

    def _model(self, setting: str) -> str | None:
        """The name comes from the settings of the model client. Without them it chooses by itself."""
        return getattr(getattr(self.llm, "settings", None), setting, None)

    async def _execute(self, automation: dict[str, Any], payload: dict[str, Any]) -> str:
        prompt = automation.get("prompt_template") or automation.get("prompt") or ""
        data = json.dumps(payload, ensure_ascii=False, default=str) if payload else ""
        if self.executor is not None:
            return await self.executor(
                automation.get("agent_id"), prompt, data=data, mode=automation.get("mode") or "ops", depth=automation.get("depth")
            )
        if data:
            prompt = f"{prompt}\n\nВход:\n{data}"
        messages = [
            {
                "role": "system",
                "content": "Ти си Onyx 7.3. Изпълни локалната автоматизация кратко и точно.",
            },
            {"role": "user", "content": prompt},
        ]
        if self.loop is not None and automation.get("depth") == "deep":
            result = await self.loop.run(messages, model=self._model("onyx_deep_model"), include_reasoning=False)
            return str(result.get("reply") or "")
        reply = await self.llm.chat(messages, model=self._model("onyx_core_model"), stream=False)
        return str(reply)


def shorten(text: str, limit: int = NOTE_CHARS) -> str:
    """The start of a long result, and that it is only the start. The whole result stays in the run."""
    if len(text) <= limit:
        return text
    start = text[:limit].rsplit(None, 1)[0].rstrip(" ,;:-")
    return f"{start}…\n\nТова е само началото. Целият резултат е в историята на рутината, в „Автоматизации“."


def _reason(error: Exception) -> str:
    """What went wrong, in words for the person. The original error goes to the log."""
    if isinstance(error, TimeoutError):
        return f"работата отне повече от {RUN_SECONDS // 60} минути и беше спряна"
    said = str(error).strip()
    return said if re.search("[а-я]", said, re.IGNORECASE) else "вътрешна грешка: моделът или инструмент не отговори"
