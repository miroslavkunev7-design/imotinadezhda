"""Effort levels: Light, Medium, High, Extra High, Max and Ultra.

The levels are data. The names of the local models come from the settings; which of them answers is decided here, so a
model that is not on the server yet is replaced by the best one that is, and the person is told.

The live CRM sends the six Codex ids. Older studio names stay as aliases: basic→light, pro→medium,
extra_high→xhigh, ultracode→max.
"""

from __future__ import annotations

import os
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Annotated, Any, Literal

from pydantic import BeforeValidator

DEFAULT_LEVEL = "medium"


@dataclass(frozen=True)
class EffortLevel:
    id: str
    title: str
    # Какво получава човекът, с негови думи. Показва се в менюто „Ниво“.
    hint: str
    # Настройката, в която стои името на модела.
    model_setting: str
    num_ctx: int
    num_predict: int
    # Може ли да мисли на глас. Включва се и с onyx_thinking: на процесор това са минути преди първата дума.
    think: bool
    # Знаци от разговора, които влизат в заявката.
    history_chars: int
    # Страници, които се четат при едно проучване.
    sources: int
    # complex = само през „план, отговор, преглед“ за сложен въпрос; always = и бързият отговор се преглежда.
    second_pass: str
    code_check: bool
    # Трудност на картинките: 1 бързо, 2 нормално, 3 старателно.
    image: int
    first_token_seconds: int
    total_seconds: int


LEVELS: tuple[EffortLevel, ...] = (
    EffortLevel(
        id="light",
        title="Light",
        hint="Най-бързо. За кратки въпроси, преводи и ежедневни задачи.",
        model_setting="onyx_basic_model",
        num_ctx=16384,
        num_predict=3072,
        think=False,
        history_chars=9000,
        sources=2,
        second_pass="never",
        code_check=False,
        image=1,
        first_token_seconds=240,
        total_seconds=900,
    ),
    EffortLevel(
        id="medium",
        title="Medium",
        hint="По-силно и с повече памет за разговора. За повечето задачи.",
        model_setting="onyx_pro_model",
        num_ctx=24576,
        num_predict=4096,
        think=False,
        history_chars=14000,
        sources=3,
        second_pass="complex",
        code_check=False,
        image=2,
        first_token_seconds=420,
        total_seconds=1500,
    ),
    EffortLevel(
        id="high",
        title="High",
        hint="Планира и преглежда отговора. По-бавно, за по-трудни задачи.",
        model_setting="onyx_ultra_model",
        num_ctx=32768,
        num_predict=6144,
        think=True,
        history_chars=20000,
        sources=4,
        second_pass="always",
        code_check=False,
        image=3,
        first_token_seconds=900,
        total_seconds=2700,
    ),
    EffortLevel(
        id="xhigh",
        title="Extra High",
        hint="Extra High за програмиране. Проверява кода и го поправя, преди да ти го покаже.",
        # Същият модел като Ultra и същият num_ctx, за да не се зарежда втори път.
        model_setting="onyx_ultra_model",
        num_ctx=32768,
        num_predict=8192,
        think=True,
        history_chars=20000,
        sources=4,
        second_pass="always",
        code_check=True,
        image=3,
        first_token_seconds=900,
        total_seconds=3600,
    ),
    EffortLevel(
        id="max",
        title="Max",
        hint="Най-дълъг контекст и проверка на кода. За големи задачи.",
        model_setting="onyx_ultra_model",
        num_ctx=49152,
        num_predict=9216,
        think=True,
        history_chars=24000,
        sources=5,
        second_pass="always",
        code_check=True,
        image=3,
        first_token_seconds=900,
        total_seconds=3600,
    ),
    EffortLevel(
        id="ultra",
        title="Ultra",
        hint="Най-силно. Планира, проверява фактите и преглежда отговора си. По-бавно.",
        model_setting="onyx_ultra_model",
        num_ctx=32768,
        num_predict=10240,
        think=True,
        history_chars=24000,
        sources=5,
        second_pass="always",
        code_check=False,
        image=3,
        first_token_seconds=900,
        total_seconds=3600,
    ),
)
_BY_ID = {level.id: level for level in LEVELS}
# Старите настройки за дълбочина продължават да работят.
_FROM_DEPTH = {"fast": "light", "deep": "ultra"}
# Старите имена на нивата и изписванията от CRM.
_ALIASES = {
    "basic": "light",
    "low": "light",
    "pro": "medium",
    "extrahigh": "xhigh",
    "ultracode": "max",
    "obsidian": "ultra",
}
# Effort changes reasoning depth, context and token budget. It never hides a tool or a skill.
TOOLS_FOLLOW_EFFORT = False
CODER_CONTEXT = 16384
# Старите имена на модела. Сочат към нивото на текущия отговор и към Ultra.
_LEGACY = ("onyx_core_model", "onyx_deep_model")

_CURRENT: ContextVar[EffortLevel] = ContextVar("onyx_effort_level", default=_BY_ID[DEFAULT_LEVEL])


# --------------------------------------------------------------------------- choosing the level


def level_id(value: Any) -> str:
    """A known level, or an empty string for everything else. Legacy aliases become the Codex id."""
    text = str(value or "").strip().lower().replace(" ", "").replace("-", "").replace("_", "")
    text = _ALIASES.get(text, text)
    return text if text in _BY_ID else ""


# За заявките отвън: „Medium“ и „medium“ са едно и също, а „pro“ става medium.
EffortId = Annotated[
    Literal["light", "medium", "high", "xhigh", "max", "ultra"],
    BeforeValidator(lambda value: level_id(value) or value),
]


def get_level(value: Any) -> EffortLevel:
    return _BY_ID[level_id(value) or DEFAULT_LEVEL]


def rank(value: Any) -> int:
    known = level_id(value)
    return next((index for index, level in enumerate(LEVELS) if level.id == known), -1)


def pick_level(effort: Any = None, depth: Any = None, agent: dict[str, Any] | None = None) -> EffortLevel:
    """What the person chose now, then the old depth field, then the agent's own settings, then Medium.

    An agent may have a floor: Obsidian 7.1 never works below Ultra.
    """
    own = agent or {}
    chosen = (
        level_id(effort)
        or _FROM_DEPTH.get(str(depth or "").strip().lower(), "")
        or level_id(own.get("default_effort"))
        or _FROM_DEPTH.get(str(own.get("default_depth") or "").strip().lower(), "")
        or DEFAULT_LEVEL
    )
    floor = level_id(own.get("min_effort"))
    return _BY_ID[floor if rank(floor) > rank(chosen) else chosen]


def is_strict(agent: dict[str, Any] | None) -> bool:
    """The strengthened manner: plan first, check facts and numbers, name what is not proven."""
    return rank((agent or {}).get("min_effort")) >= rank("ultra")


def current() -> EffortLevel:
    """The level of the answer being prepared. Tools and searches started by it read the same level."""
    return _CURRENT.get()


def tools_for_level(_level: Any = None) -> None:
    """Every effort level offers the same tools. ``None`` means the registry decides, never the level."""
    return None


def set_current(level: EffortLevel) -> None:
    """For a task of its own: the choice ends with the task."""
    _CURRENT.set(level)


@contextmanager
def working_at(level: EffortLevel) -> Iterator[None]:
    token = _CURRENT.set(level)
    try:
        yield
    finally:
        _CURRENT.reset(token)


# --------------------------------------------------------------------------- choosing the model


def plain_name(name: Any) -> str:
    """„gemma3“ and „gemma3:latest“ are the same model."""
    return str(name or "").strip().removesuffix(":latest")


def model_of(settings: Any, level: EffortLevel) -> str:
    return str(getattr(settings, level.model_setting))


def fast_model(settings: Any) -> str:
    """For short readings into JSON. A small model leaves the big one's cache with the conversation untouched."""
    return str(settings.onyx_fast_model or settings.onyx_basic_model)


def _chain(settings: Any, level: EffortLevel) -> list[str]:
    """The level's own model, then the weaker ones, then whatever stronger there is."""
    core, deep = (str(getattr(settings, name)) for name in _LEGACY)
    basic, pro, ultra = settings.onyx_basic_model, settings.onyx_pro_model, settings.onyx_ultra_model
    order = {
        "light": (basic, pro, core, deep, ultra),
        "medium": (pro, basic, core, deep, ultra),
    }.get(level.id, (ultra, deep, core, pro, basic))
    return list(dict.fromkeys(order))


def installed_model(chain: Iterable[str], installed: Iterable[str] | None) -> str | None:
    """The first of ``chain`` that is on the server. None when none is, or when the server did not say."""
    names = {plain_name(name) for name in installed or ()}
    return next((name for name in chain if plain_name(name) in names), None)


def resolve_model(settings: Any, name: str | None, installed: Iterable[str] | None, level: EffortLevel | None = None) -> str:
    """The model that will really answer.

    The old main name follows the level of the current answer, so a translation asked for on Light does not wake up the
    big model. A name that is not on the server falls to the level's own choice.
    """
    level = level or current()
    asked = str(name or settings.onyx_core_model)
    by_level = _chain(settings, level)
    if asked == settings.onyx_core_model:
        chain = by_level
    elif asked == settings.onyx_deep_model:
        chain = _chain(settings, _BY_ID["ultra"])
    else:
        owner = next((item for item in LEVELS if model_of(settings, item) == asked), None)
        chain = [asked, *(_chain(settings, owner) if owner and asked != fast_model(settings) else by_level)]
    return installed_model(chain, installed) or chain[0]


@dataclass(frozen=True)
class Choice:
    """The level the person asked for and what will really answer."""

    level: EffortLevel
    model: str
    note: str = ""

    def as_dict(self) -> dict[str, Any]:
        shown = {"id": self.level.id, "title": self.level.title}
        return shown | ({"note": self.note} if self.note else {})


def choose(settings: Any, level: EffortLevel, installed: Iterable[str] | None) -> Choice:
    """The model for a level, with a plain sentence when it is not the level's own."""
    model = resolve_model(settings, model_of(settings, level), installed, level)
    if installed is None:
        return Choice(level, model)
    missing = f"Ниво {level.title} още не е готово на сървъра"
    if installed_model(_chain(settings, level), installed) is None:
        return Choice(level, model, f"{missing} и няма с кое да го заменя.")
    if plain_name(model) == plain_name(model_of(settings, level)):
        return Choice(level, model)
    if model in {str(getattr(settings, name)) for name in _LEGACY}:
        # За Ultra това е същата сила, качена под старото си име. За по-леките нива е по-тежката.
        heavier = level.id not in {"high", "xhigh", "max", "ultra"}
        return Choice(level, model, f"{missing}. Отговарям с по-силното, което е налично, затова е по-бавно." if heavier else "")
    used = next(item for item in LEVELS if model_of(settings, item) == model)
    slower = ", затова е по-бавно" if rank(used.id) > rank(level.id) else ""
    return Choice(level, model, f"{missing}. Отговарям с {used.title}{slower}.")


def levels_status(settings: Any, installed: Iterable[str] | None) -> list[dict[str, Any]]:
    """The six Codex levels for the menu. ``ready`` is false when a level answers with a borrowed model."""
    rows = []
    for level in LEVELS:
        choice = choose(settings, level, installed)
        rows.append({"id": level.id, "title": level.title, "hint": level.hint, "ready": not choice.note, "note": choice.note})
    return rows


# --------------------------------------------------------------------------- what the local server is asked for


def thinks(settings: Any, level: EffortLevel) -> bool:
    return bool(settings.onyx_thinking) and level.think


def threads(settings: Any) -> int:
    """Two cores stay for the database, the voice and the site."""
    return int(settings.onyx_num_thread) or max(1, (os.cpu_count() or 1) - 2)


def context_of(settings: Any, model: str) -> int:
    """One size per model. Asking the same model for another size makes the server load it again."""
    sizes = [level.num_ctx for level in LEVELS if model_of(settings, level) == model]
    if model in {str(getattr(settings, name)) for name in _LEGACY}:
        sizes.append(_BY_ID["ultra"].num_ctx)
    if sizes:
        return max(sizes)
    if model == settings.onyx_site_model:
        return int(settings.onyx_site_context)
    return CODER_CONTEXT if model == settings.onyx_coder_model else _BY_ID[DEFAULT_LEVEL].num_ctx


def model_options(settings: Any, model: str) -> dict[str, Any]:
    """The options that decide how a model is loaded. They are the same in every call, on purpose."""
    return {"num_ctx": context_of(settings, model), "num_thread": threads(settings)}


def sources(settings: Any) -> int:
    """Pages for one web check. The setting is the number for Medium, the other levels read a little less or more."""
    more = current().sources - _BY_ID[DEFAULT_LEVEL].sources
    return max(1, int(settings.onyx_autolearn_max_pages) + more)


def keep_alive(settings: Any, model: str, main: str) -> str:
    """The model of the conversation stays longest. When room is needed, the shortest stay leaves first."""
    return settings.onyx_keep_alive if plain_name(model) == plain_name(main) else settings.onyx_helper_keep_alive
