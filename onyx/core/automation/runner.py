"""Run automations through the local agent loop with retries and notifications."""

from __future__ import annotations

import asyncio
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
        last_error = None
        run = self.store.create_run(automation_id, trigger_source, payload or {})
        for attempt in range(1, max_retries + 2):
            self.store.update_run(
                run["id"],
                {
                    "status": "running",
                    "attempt": attempt,
                    "started_at": datetime.now(timezone.utc),
                },
            )
            try:
                output = await self._execute(automation, payload or {})
                finished = self.store.update_run(
                    run["id"],
                    {
                        "status": "success",
                        "output": output,
                        "error": None,
                        "finished_at": datetime.now(timezone.utc),
                    },
                )
                self.store.add_notification(
                    title=f"Автоматизация: {automation['name']}",
                    body=output[:500],
                    severity="info",
                    automation_id=automation_id,
                    source_run_id=run["id"],
                )
                return finished or run
            except Exception as exc:
                last_error = str(exc)
                if attempt <= max_retries:
                    await self.sleeper(2 ** (attempt - 1))
                    continue
                failed = self.store.update_run(
                    run["id"],
                    {
                        "status": "failed",
                        "error": last_error,
                        "finished_at": datetime.now(timezone.utc),
                    },
                )
                self.store.add_notification(
                    title=f"Грешка: {automation['name']}",
                    body=last_error,
                    severity="critical",
                    automation_id=automation_id,
                    source_run_id=run["id"],
                )
                return failed or run
        return run

    async def _execute(self, automation: dict[str, Any], payload: dict[str, Any]) -> str:
        prompt = automation.get("prompt_template") or automation.get("prompt") or ""
        if payload:
            prompt = f"{prompt}\n\nВход:\n{payload}"
        messages = [
            {
                "role": "system",
                "content": "Ти си Onyx 7.3. Изпълни локалната автоматизация кратко и точно.",
            },
            {"role": "user", "content": prompt},
        ]
        if self.loop is not None and automation.get("depth") == "deep":
            result = await self.loop.run(messages, model="onyx:deep", include_reasoning=False)
            return str(result.get("reply") or "")
        reply = await self.llm.chat(messages, model="onyx:core", stream=False)
        return str(reply)
