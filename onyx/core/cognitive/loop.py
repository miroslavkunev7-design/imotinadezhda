"""Plan → Act → Reflect loop for deep requests, with safe fallback."""

from __future__ import annotations

from typing import Any


class PlanActReflectLoop:
    def __init__(self, llm: Any) -> None:
        self.llm = llm

    async def run(
        self,
        messages: list[dict[str, str]],
        model: str,
        include_reasoning: bool = False,
    ) -> dict[str, Any]:
        reasoning: dict[str, str] = {}
        try:
            plan = await self._step(
                model,
                messages,
                "PLAN",
                "Направи кратък план за отговора. Не давай финалния текст към Миро.",
            )
            reasoning["plan"] = plan
        except Exception as exc:
            return await self._fallback(messages, model, include_reasoning, f"plan_failed: {exc}")

        try:
            act_messages = messages + [
                {"role": "assistant", "content": f"План:\n{plan}"},
                {
                    "role": "user",
                    "content": "ACT: Изпълни плана и напиши пълен чернови отговор на български.",
                },
            ]
            draft = await self.llm.chat(act_messages, model=model, stream=False)
            reasoning["act"] = str(draft)
        except Exception as exc:
            return await self._fallback(messages, model, include_reasoning, f"act_failed: {exc}", reasoning)

        try:
            reflect_messages = messages + [
                {"role": "assistant", "content": str(draft)},
                {
                    "role": "user",
                    "content": (
                        "REFLECT: Направи критичен самопреглед. Поправи грешки, липси и рискове. "
                        "Върни само финалния отговор към Миро, без бележки за процеса."
                    ),
                },
            ]
            final = await self.llm.chat(reflect_messages, model=model, stream=False)
            reasoning["reflect"] = str(final)
        except Exception:
            final = draft
            reasoning["reflect"] = "reflect_failed_fallback_to_draft"

        result = {"reply": str(final).strip() or str(draft).strip(), "used_loop": True}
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
        reasoning: dict[str, str] | None = None,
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
