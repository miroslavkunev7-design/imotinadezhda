"""Screen understanding: computer screenshot or uploaded capture → local VLM."""

from __future__ import annotations

import shutil
import uuid
from pathlib import Path
from typing import Any, Callable

from core.config import Settings
from core.tools.documents import resolve_inside, workspace_paths
from core.tools.vision import VisionError, analyze_image, prepare_image, resolve_image, save_thumbnail

SCREEN_PROMPT = (
    "Това е екранна снимка на интерфейс. Намери UI елементи, бутони, форми, грешки, цени "
    "и следващи действия. Върни JSON: "
    '{"summary":"...","elements":[{"kind":"button|form|error|price|text","label":"..."}],'
    '"buttons":["..."],"forms":["..."],"errors":["..."],"prices":["..."],"next_steps":["..."]}'
)


class ScreenVisionError(RuntimeError):
    pass


def _copy_into_workspace(settings: Settings, source: Path) -> str:
    paths = workspace_paths(settings)
    paths["root"].mkdir(parents=True, exist_ok=True)
    folder = paths["root"] / "uploads"
    folder.mkdir(parents=True, exist_ok=True)
    name = f"screen-{uuid.uuid4().hex[:8]}.png"
    target = resolve_inside(folder, name)
    shutil.copyfile(source, target)
    return str(target.relative_to(paths["root"]))


def capture_computer_screen(computer: Any, settings: Settings, agent_id: str | None) -> str:
    if computer is None:
        raise ScreenVisionError("липсва локален компютър")
    try:
        shot = computer.screenshot_path(agent_id=agent_id)
    except Exception:
        shot = None
    if shot is None or not Path(shot).is_file():
        try:
            status = computer.status(agent_id=agent_id) if hasattr(computer, "status") else {}
        except Exception:
            status = {}
        if not (status or {}).get("active"):
            raise ScreenVisionError("няма снимка на екрана. Отвори страница в Компютър или качи screenshot.")
        try:
            # Take a fresh screenshot when a session is already open.
            if hasattr(computer, "action"):
                computer.action("screenshot", {}, agent_id=agent_id)
            shot = computer.screenshot_path(agent_id=agent_id)
        except Exception as exc:
            raise ScreenVisionError("не успях да снимам екрана на компютъра") from exc
    return _copy_into_workspace(settings, Path(shot))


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
    chosen = (source or "upload").strip().lower()
    relative = (path or "").strip()
    if chosen in {"computer", "browser", "screen"} and not relative:
        relative = capture_computer_screen(computer, settings, agent_id)
    if not relative:
        raise ScreenVisionError("качи снимка на екрана или отвори Компютър")
    try:
        image = resolve_image(settings, relative)
    except VisionError as exc:
        raise ScreenVisionError(str(exc)) from exc

    instruction = SCREEN_PROMPT
    if prompt and prompt.strip():
        instruction = f"{instruction}\nДопълнителна задача: {prompt.strip()}"
    try:
        seen = analyze_image(
            settings,
            relative,
            mode="describe",
            prompt=instruction,
            runner=runner,
            available_models=available_models if runner is None else [],
        )
    except VisionError as exc:
        raise ScreenVisionError(str(exc)) from exc

    findings = seen.get("findings") or {}
    thumbnail = seen.get("thumbnail") or save_thumbnail(settings, prepare_image(image), stem="screen")
    return {
        "capability": 41,
        "source": chosen if chosen in {"computer", "browser", "screen"} else "upload",
        "path": seen["path"],
        "thumbnail": thumbnail,
        "model": seen.get("model"),
        "summary": str(findings.get("summary") or seen.get("summary") or "")[:800],
        "elements": findings.get("elements") or [],
        "buttons": findings.get("buttons") or [],
        "forms": findings.get("forms") or [],
        "errors": findings.get("errors") or [],
        "prices": findings.get("prices") or [],
        "next_steps": findings.get("next_steps") or [],
        "findings": findings,
        "resized": seen.get("resized"),
    }
