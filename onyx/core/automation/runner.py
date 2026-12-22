"""Run automations through the local agent loop with retries and notifications."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable
from contextlib import suppress
from datetime import datetime, timezone
from typing import Any

from core.automation.store import AutomationStore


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
        self.notify_success: Callable[[str | None], bool] = lambda _agent_id: True

    async def run(
        self,
        automation_id: str,
        trigger_source: str = "manual",
        payload: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        automation = self.store.get_automation(automation_id)
        if not automation:
            raise KeyError("automation not found")
        max_retries = int(automation.get("max_retries") or 0)
        agent_id = automation.get("agent_id")
        run = self.store.create_run(automation_id, trigger_source, payload or {})
        for attempt in range(1, max_retries + 2):
            self._save_run(run["id"], status="running", attempt=attempt, started_at=datetime.now(timezone.utc))
            try:
                output = await self._work(automation, payload or {})
            except Exception as exc:
                last_error = str(exc) or type(exc).__name__
                if attempt <= max_retries:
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
                    title=f"Автоматизация: {automation['name']}",
                    body=output[:500],
                    severity="info",
                    automation_id=automation_id,
                    source_run_id=run["id"],
                    agent_id=agent_id,
                )
            return finished
        return run

    def _save_run(self, run_id: str, **patch: Any) -> dict[str, Any]:
        """The run goes away together with its automation, for example when the agent is deleted. Then the work ends here."""
        row = self.store.update_run(run_id, patch)
        if row is None:
            raise KeyError("automation not found")
        return row

    async def _work(self, automation: dict[str, Any], payload: dict[str, Any]) -> str:
        """A task of its own, so that stop_agent ends the routine and not the request that waits for it."""
        task = asyncio.ensure_future(self._execute(automation, payload))
        self._working[task] = str(automation.get("agent_id") or "")
        try:
            return await task
        except asyncio.CancelledError:
            if (waiting := asyncio.current_task()) and waiting.cancelling():
                raise
            raise RuntimeError("рутината е спряна") from None
        finally:
            del self._working[task]

    def stop_agent(self, agent_id: str) -> None:
        """Called before an agent is deleted. Scheduled routines work in threads, each with a loop of its own."""
        for task, owner in list(self._working.items()):
            if owner == str(agent_id):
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
