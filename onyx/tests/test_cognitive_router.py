from core.cognitive.router import CognitiveRouter
from core.config import Settings


def _router() -> CognitiveRouter:
    return CognitiveRouter(Settings(onyx_api_token="t", postgres_password="p"))


def test_short_ops_routes_fast() -> None:
    decision = _router().classify("Какъв е статусът?", mode="ops", depth="auto")
    assert decision.route == "fast"
    assert decision.model == "onyx:core"


def test_strategy_keyword_routes_deep() -> None:
    decision = _router().classify(
        "Направи стратегия за продажба на имот",
        mode="strategist",
        depth="auto",
    )
    assert decision.route == "deep"
    assert decision.model == "onyx:deep"


def test_explicit_depth_overrides_auto() -> None:
    fast = _router().classify("архитектура на системата", mode="builder", depth="fast")
    deep = _router().classify("здравей", mode="ops", depth="deep")
    assert fast.route == "fast"
    assert deep.route == "deep"
