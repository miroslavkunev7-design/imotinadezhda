"""Decide how much work a question needs: a direct answer, or plan, answer and review."""

from __future__ import annotations

import re
from dataclasses import dataclass, replace

from core.auto_learn import courtesy_only
from core.cognitive.modes import normalize_mode
from core.config import Settings
from core.effort import EffortLevel, model_of

# Причината, когато дълбокият път е избран само заради няколко въпроса в едно съобщение.
COMPOSITE_QUESTION = "съставен въпрос"

DEEP_KEYWORDS = (
    "стратег",
    "strategy",
    "анализ",
    "analysis",
    "архитектур",
    "architecture",
    "код",
    "code",
    "креатив",
    "creative",
    "creativity",
    "дизайн на система",
    "plan-act",
)

COMPLEX_MODES = {"strategist", "builder"}
# „код“ е цяла дума за програма. „Кодексът“ и „пощенски код“ не са такава дума.
_POSTAL_CODE = re.compile(r"пощенск\w*\s+код\w*", re.IGNORECASE)
_CODE_WORD = re.compile(r"(?<!\w)(?:код(?:ът|а|ове(?:те)?)?|code)(?!\w)", re.IGNORECASE)
# По-кратък въпрос към строгия агент не иска план, а само преглед на отговора.
STRICT_CHARS = 40


@dataclass(frozen=True)
class RouteDecision:
    depth: str
    route: str
    model: str
    reason: str
    mode: str


class CognitiveRouter:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def classify(
        self,
        message: str,
        mode: str | None = "ops",
        depth: str | None = "auto",
        effort: EffortLevel | None = None,
        strict: bool = False,
    ) -> RouteDecision:
        """With ``effort`` the level names the model, and the question only says whether it is worth a plan."""
        if effort is None:
            return self._classify(message, mode, depth)
        decision = self._classify(message, mode, "fast" if effort.second_pass == "never" else depth)
        if strict and decision.route == "fast" and len(message.strip()) >= STRICT_CHARS and not courtesy_only(message):
            decision = self._decision("deep", decision.mode, "строг агент")
        return replace(decision, model=model_of(self.settings, effort))

    def _classify(self, message: str, mode: str | None, depth: str | None) -> RouteDecision:
        resolved_mode = normalize_mode(mode)
        requested = (depth or "auto").strip().lower()
        if requested not in {"auto", "fast", "deep"}:
            requested = "auto"

        if requested == "fast":
            return self._decision("fast", resolved_mode, "explicit depth=fast")
        if requested == "deep":
            return self._decision("deep", resolved_mode, "explicit depth=deep")

        text = (message or "").strip()
        lowered = text.lower()
        keyword_hit = _deep_keyword(lowered)
        long_message = len(text) >= 280
        multi_part = text.count("?") >= 2 or text.count("\n") >= 3
        complex_mode = resolved_mode in COMPLEX_MODES

        if keyword_hit or long_message or multi_part or (complex_mode and (len(text) >= 80 or keyword_hit)):
            reasons = []
            if keyword_hit:
                reasons.append("ключова дума за дълбок анализ")
            if long_message:
                reasons.append("дълго съобщение")
            if multi_part:
                reasons.append(COMPOSITE_QUESTION)
            if complex_mode:
                reasons.append(f"режим {resolved_mode}")
            return self._decision("deep", resolved_mode, "; ".join(reasons) or "auto deep")

        if complex_mode and len(text) >= 40:
            return self._decision("deep", resolved_mode, f"режим {resolved_mode} за нетривиална задача")

        return self._decision("fast", resolved_mode, "кратка оперативна заявка")

    def _decision(self, depth: str, mode: str, reason: str) -> RouteDecision:
        model = self.settings.onyx_deep_model if depth == "deep" else self.settings.onyx_core_model
        route = "deep" if depth == "deep" else "fast"
        return RouteDecision(depth=depth, route=route, model=model, reason=reason, mode=mode)


def _deep_keyword(lowered: str) -> bool:
    text = _POSTAL_CODE.sub(" ", lowered)
    if _CODE_WORD.search(text):
        return True
    return any(keyword in text for keyword in DEEP_KEYWORDS if keyword not in {"код", "code"})
