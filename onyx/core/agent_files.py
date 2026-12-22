"""Where an agent keeps its files. An isolated agent has a folder nobody else can reach."""

from __future__ import annotations

import re
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from core.agents import is_isolated
from core.config import Settings


def agents_root(settings: Settings) -> Path:
    # До общата папка, а не вътре в нея: иначе общите агенти щяха да стигат до личните файлове.
    return Path(f"{settings.onyx_workspace_dir}-agents")


def settings_for_agent(settings: Settings, agent: dict[str, Any] | None) -> Settings:
    if not is_isolated(agent):
        return settings
    return settings.model_copy(update={"onyx_workspace_dir": agents_root(settings) / _folder(agent["id"])})


def trash_folder(settings: Settings, agent_id: str) -> Path:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    return agents_root(settings) / ".trash" / f"{_folder(agent_id)}-{stamp}"


def retire_files(settings: Settings, agent_id: str, skills: list[str] | None = None) -> Path | None:
    """Move the files of a deleted agent aside instead of destroying them. Returns the trash folder if any."""
    target = trash_folder(settings, agent_id)
    moved = False
    own = agents_root(settings) / _folder(agent_id)
    if own.is_dir():
        target.mkdir(parents=True, exist_ok=True)
        shutil.move(str(own), str(target / "files"))
        moved = True
    for slug in skills or []:
        folder = settings.onyx_workspace_dir / "skills" / _folder(slug)
        if folder.is_dir():
            (target / "skills").mkdir(parents=True, exist_ok=True)
            shutil.move(str(folder), str(target / "skills" / folder.name))
            moved = True
    return target if moved else None


def _folder(value: Any) -> str:
    name = re.sub(r"[^A-Za-z0-9_-]", "", str(value))
    if not name:
        raise ValueError("невалиден идентификатор")
    return name
