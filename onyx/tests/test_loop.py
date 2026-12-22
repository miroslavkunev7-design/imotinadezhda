import asyncio

from core.cognitive.loop import PlanActReflectLoop


class RecordingLLM:
    def __init__(self, fail_on: str | None = None) -> None:
        self.fail_on = fail_on
        self.calls: list[str] = []
        self.prompts: list[list[dict[str, str]]] = []

    async def chat(self, messages, model=None, stream=False):
        last = messages[-1]["content"]
        self.calls.append(last)
        self.prompts.append(messages)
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


def test_reflect_gets_the_logical_problems_of_the_draft_as_material() -> None:
    llm = RecordingLLM()
    loop = PlanActReflectLoop(llm)
    result = asyncio.run(
        loop.run(
            [{"role": "user", "content": "до 80 000 евро"}],
            model="onyx:deep",
            include_reasoning=True,
            reflect_check=lambda draft: ["85 000 € е над посочения бюджет (до 80 000 евро)"] if "чернова" in draft else [],
        )
    )
    assert result["reply"] == "финален отговор" and result["reasoning"]["logic"] == ["85 000 € е над посочения бюджет (до 80 000 евро)"]
    note = llm.prompts[-1][-2]["content"]
    assert "Проверка на логиката на черновата" in note and "85 000 €" in note
    assert llm.calls[-1].startswith("REFLECT:") and llm.prompts[-1][-3]["content"] == "чернова"


def test_reflect_gets_no_extra_message_for_a_sound_draft() -> None:
    llm = RecordingLLM()
    asyncio.run(PlanActReflectLoop(llm).run([{"role": "user", "content": "x"}], model="onyx:deep", reflect_check=lambda _draft: []))
    assert llm.calls[-1].startswith("REFLECT:") and llm.prompts[-1][-2]["content"] == "чернова"


def test_reflect_awaits_an_async_logical_check() -> None:
    llm = RecordingLLM()

    async def check(draft: str) -> list[str]:
        return ["85 000 € е над посочения бюджет (до 80 000 евро)"] if "чернова" in draft else []

    result = asyncio.run(PlanActReflectLoop(llm).run([{"role": "user", "content": "до 80 000 евро"}], model="onyx:deep", include_reasoning=True, reflect_check=check))
    assert result["reply"] == "финален отговор" and result["reasoning"]["logic"] == ["85 000 € е над посочения бюджет (до 80 000 евро)"]
    assert "85 000 €" in llm.prompts[-1][-2]["content"] and llm.calls[-1].startswith("REFLECT:")
