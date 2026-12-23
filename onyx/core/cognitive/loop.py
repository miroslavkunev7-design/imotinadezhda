"""Plan → Act → Reflect loop for deep requests, with safe fallback and tools."""

from __future__ import annotations

import inspect
from collections.abc import Awaitable, Callable
from typing import Any

from core.cognitive.steps import SITE_STEPS, Steps, material, tool_lines
from core.llm import MATERIAL
from core.reasoning import reflect_material

__all__ = ["PlanActReflectLoop", "tool_lines"]


class PlanActReflectLoop:
    def __init__(self, llm: Any, tools: Any | None = None) -> None:
        self.llm = llm
        self.tools = tools

    async def run(
        self,
        messages: list[dict[str, str]],
        model: str,
        include_reasoning: bool = False,
        allowed_tools: list[str] | None = None,
        agent_id: str | None = None,
        conversation_id: str | None = None,
        use_tools: bool = True,
        excluded: set[str] | None = None,
        said: list[str] | None = None,
        plan_messages: list[dict[str, str]] | None = None,
        reflect_check: Callable[[str], list[str] | Awaitable[list[str]]] | None = None,
        steps: Steps | None = None,
    ) -> dict[str, Any]:
        """PLAN asks for the first action. ACT sees its result and either asks for the next one or writes the draft.

        ``plan_messages`` is the same request without anything taken from the web. ``steps`` carries the limits and the
        rule for text from others; without it the loop makes its own.

        ``reflect_check`` reads the draft and names its logical problems (it may be async); REFLECT gets them as one
        extra message.
        """
        reasoning: dict[str, Any] = {}
        try:
            plan = await self._step(
                model,
                plan_messages or messages,
                "PLAN",
                "Направи кратък план за отговора. Ако трябва инструмент, добави ред TOOL_CALL. Не давай финалния текст към Миро.",
            )
            reasoning["plan"] = plan
        except Exception as exc:
            return await self._fallback(messages, model, include_reasoning, f"plan_failed: {exc}")

        if steps is None and self.tools is not None and use_tools:
            steps = Steps(
                self.tools, allowed=allowed_tools, agent_id=agent_id, conversation_id=conversation_id, said=said, excluded=excluded
            )
        start = len(steps.results) if steps else 0
        facts: list[dict[str, str]] = []
        draft = ""
        text = plan
        for _round in range(SITE_STEPS + 1):
            try:
                # Планът е без думи от мрежата, черновата вече може да ги е видяла.
                acted = bool(steps) and await steps.act(text, outside=bool(plan_messages) and text is not plan)
            except Exception as exc:
                reasoning["tools_error"] = str(exc)
                acted = False
            if text is not plan and not acted:
                break
            if steps and steps.results[start:]:
                reasoning["tools"] = steps.results[start:]
                facts = [{"role": "user", "content": material(steps.results[start:], more=steps.more)}]
            try:
                act_messages = [
                    *messages,
                    {"role": "assistant", "content": f"План:\n{plan}"},
                    *facts,
                    {
                        "role": "user",
                        "content": "ACT: Изпълни плана и напиши пълен чернови отговор на български.",
                    },
                ]
                draft = str(await self.llm.chat(act_messages, model=model, stream=False))
                reasoning["act"] = draft
            except Exception as exc:
                outcome = await self._fallback([*messages[:-1], *facts, *messages[-1:]], model, include_reasoning, f"act_failed: {exc}", reasoning)
                return {**outcome, "tool_results": steps.results[start:] if steps else []}
            text = draft

        if facts and steps:
            facts = [{"role": "user", "content": material(steps.results[start:])}]
        try:
            # Логическата проверка на черновата влиза като материал: моделът поправя, програмата не пренаписва.
            problems = reflect_check(str(draft)) if reflect_check else []
            if inspect.isawaitable(problems):
                problems = await problems
            if problems:
                reasoning["logic"] = problems
            notes = [{"role": "user", "content": f"{MATERIAL} {reflect_material(problems)}"}] if problems else []
            reflect_messages = [
                *messages,
                *facts,
                {"role": "assistant", "content": str(draft)},
                *notes,
                {
                    "role": "user",
                    "content": (
                        "REFLECT: Направи критичен самопреглед. Поправи грешки, липси и рискове. "
                        "Махни или отбележи като непотвърдено всяко число, име, дата и правило без опора в данните. "
                        "Върни само финалния отговор, без бележки за процеса."
                    ),
                },
            ]
            final = await self.llm.chat(reflect_messages, model=model, stream=False)
            reasoning["reflect"] = str(final)
        except Exception:
            final = draft
            reasoning["reflect"] = "reflect_failed_fallback_to_draft"

        done = steps.results[start:] if steps else []
        result = {
            "reply": str(final).strip() or str(draft).strip(),
            "used_loop": True,
            "tools_used": [item.get("tool") for item in done if item.get("tool")],
            "tool_results": done,
        }
        if include_reasoning:
            result["reasoning"] = reasoning
        return result

    async def _step(
        self,
        model: str,
        messages: list[dict[str, str]],
        label: str,
        instruction: str,
    ) -> str:
        step_messages = messages + [{"role": "user", "content": f"{label}: {instruction}"}]
        reply = await self.llm.chat(step_messages, model=model, stream=False)
        text = str(reply).strip()
        if not text:
            raise RuntimeError(f"{label} върна празен текст")
        return text

    async def _fallback(
        self,
        messages: list[dict[str, str]],
        model: str,
        include_reasoning: bool,
        reason: str,
        reasoning: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        reply = await self.llm.chat(messages, model=model, stream=False)
        result: dict[str, Any] = {
            "reply": str(reply),
            "used_loop": False,
            "fallback": reason,
        }
        if include_reasoning:
            payload = dict(reasoning or {})
            payload["fallback"] = reason
            result["reasoning"] = payload
        return result
