import asyncio

from core.cognitive.loop import PlanActReflectLoop


class RecordingLLM:
    def __init__(self, fail_on: str | None = None) -> None:
        self.fail_on = fail_on
        self.calls: list[str] = []

    async def chat(self, messages, model=None, stream=False):
        last = messages[-1]["content"]
        self.calls.append(last)
        if self.fail_on and self.fail_on in last:
            raise RuntimeError("boom")
        if last.startswith("PLAN:"):
            return "план"
        if last.startswith("ACT:"):
            return "чернова"
        if last.startswith("REFLECT:"):
            return "финален отговор"
        return "fallback отговор"


def test_plan_act_reflect_returns_final_answer() -> None:
    llm = RecordingLLM()
    loop = PlanActReflectLoop(llm)
    result = asyncio.run(
        loop.run([{"role": "user", "content": "стратегия"}], model="onyx:deep", include_reasoning=True)
    )
    assert result["used_loop"] is True
    assert result["reply"] == "финален отговор"
    assert result["reasoning"]["plan"] == "план"
    assert result["reasoning"]["reflect"] == "финален отговор"


def test_plan_failure_falls_back_to_single_chat() -> None:
    llm = RecordingLLM(fail_on="PLAN:")
    loop = PlanActReflectLoop(llm)
    result = asyncio.run(loop.run([{"role": "user", "content": "стратегия"}], model="onyx:deep"))
    assert result["used_loop"] is False
    assert result["reply"] == "fallback отговор"
    assert "plan_failed" in result["fallback"]
