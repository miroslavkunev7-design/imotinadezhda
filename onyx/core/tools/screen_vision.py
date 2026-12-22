"""Screen understanding: a fresh shot of „Компютър“, a shared screen or an uploaded capture, read by the local model."""

from __future__ import annotations

import re
import shutil
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Callable
from zoneinfo import ZoneInfo

from core.config import Settings
from core.tools.documents import resolve_inside, workspace_paths
from core.tools.vision import VisionError, look_at

# Снимка от затворена страница още казва нещо, но не след часове.
OLD_SHOT_SECONDS = 60 * 60
NO_SCREEN = "В „Компютър“ няма отворена страница. Отвори страница там, сподели екрана си или качи снимка на екрана."


class ScreenVisionError(RuntimeError):
    pass


def _copy_into_workspace(settings: Settings, source: Path) -> str:
    paths = workspace_paths(settings)
    folder = paths["root"] / "uploads"
    folder.mkdir(parents=True, exist_ok=True)
    target = resolve_inside(folder, f"screen-{uuid.uuid4().hex[:8]}.png")
    shutil.copyfile(source, target)
    return str(target.relative_to(paths["root"]))


def _taken(shot: Path) -> float:
    """When the shot was made. „Компютър“ writes the moment in the name of the file."""
    match = re.search(r"-(\d{13})\.png$", shot.name)
    return int(match[1]) / 1000 if match else shot.stat().st_mtime


def capture_computer_screen(computer: Any, settings: Settings, agent_id: str | None) -> tuple[str, str]:
    """The screen of this agent's browser as it is now, copied into its folder, and a note when it is not from now."""
    if computer is None:
        raise ScreenVisionError(NO_SCREEN)
    try:
        active = bool((computer.status(agent_id=agent_id) or {}).get("active"))
    except Exception:  # noqa: BLE001 - без сесия няма и екран
        active = False
    shot = None
    try:
        if active and hasattr(computer, "action"):
            made = computer.action("screenshot", {}, agent_id=agent_id) or {}
            shot = computer.screenshot_path(made.get("screenshot"), agent_id=agent_id)
        else:
            shot = computer.screenshot_path(agent_id=agent_id)
    except Exception as exc:  # noqa: BLE001 - причината е техническа, човекът получава какво да направи
        if active:
            raise ScreenVisionError("Не успях да снимам страницата в „Компютър“. Опитай пак.") from exc
    if shot is None or not Path(shot).is_file():
        raise ScreenVisionError(NO_SCREEN)
    taken = _taken(Path(shot))
    if not active and time.time() - taken > OLD_SHOT_SECONDS:
        raise ScreenVisionError(NO_SCREEN)
    moment = datetime.fromtimestamp(taken, ZoneInfo(settings.onyx_timezone))
    note = "" if active else f"Страницата в „Компютър“ вече е затворена. Това е последната ѝ снимка, от {moment:%H:%M} часа."
    return _copy_into_workspace(settings, Path(shot)), note


def understand_screen(
    settings: Settings,
    path: str | None = None,
    source: str = "upload",
    prompt: str | None = None,
    computer: Any | None = None,
    agent_id: str | None = None,
    runner: Callable[..., Any] | None = None,
    available_models: list[str] | None = None,
) -> dict[str, Any]:
    """What is on a screen. ``prompt`` is the person's question about it."""
    relative = (path or "").strip()
    computed = not relative and (source or "").strip().lower() in {"computer", "browser", "screen"}
    note = ""
    if computed:
        relative, note = capture_computer_screen(computer, settings, agent_id)
    if not relative:
        raise ScreenVisionError("Качи снимка на екрана, сподели екрана си или отвори страница в „Компютър“.")
    try:
        seen = look_at(settings, relative, "screen", prompt, runner=runner, available_models=available_models)
    except VisionError as exc:
        raise ScreenVisionError(str(exc)) from exc
    findings = seen["findings"]
    result = {
        **seen,
        "capability": 41,
        "source": "computer" if computed else "upload",
        **{key: findings.get(key) or [] for key in ("buttons", "forms", "errors", "prices", "next_steps")},
    }
    if note:
        result["note"] = note
    return result
