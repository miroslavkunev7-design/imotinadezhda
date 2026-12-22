"""Where an agent keeps its files and skills. Nobody else can reach the folder of an isolated agent."""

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


def own_skills_dir(settings: Settings, agent_id: str) -> Path:
    """The folder is the owner. It is outside the common files, so no tool of another agent can open it."""
    return agents_root(settings) / _folder(agent_id) / "skills"


def scope_note(before: str, after: str) -> str:
    """What happens to the files when the person switches an agent between common and separate."""
    if before == after:
        return ""
    if after == "isolated":
        return "Агентът вече има своя папка. Файловете му отпреди остават в общата и се виждат при агентите с обща памет."
    return "Агентът вече ползва общите файлове. Личната му папка е запазена и се вижда пак, ако го направиш отделен."


def trash_folder(settings: Settings, agent_id: str) -> Path:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    return agents_root(settings) / ".trash" / f"{_folder(agent_id)}-{stamp}"


def retire_files(settings: Settings, agent_id: str) -> Path | None:
    """Move the files and skills of a deleted agent aside instead of destroying them. Returns the trash folder if any."""
    own = agents_root(settings) / _folder(agent_id)
    if not own.is_dir():
        return None
    target = trash_folder(settings, agent_id)
    target.mkdir(parents=True, exist_ok=True)
    shutil.move(str(own), str(target / "files"))
    return target


def _folder(value: Any) -> str:
    name = re.sub(r"[^A-Za-z0-9_-]", "", str(value))
    if not name:
        raise ValueError("невалиден идентификатор")
    return name
