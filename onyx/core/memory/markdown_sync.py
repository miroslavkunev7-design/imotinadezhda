"""Atomically write human-readable memory files."""

from __future__ import annotations

from pathlib import Path
from typing import Any


def atomic_write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_name(path.name + ".tmp")
    tmp_path.write_text(content, encoding="utf-8")
    tmp_path.replace(path)


def _fmt_time(value: Any) -> str:
    return str(value) if value is not None else ""


def render_profile(preferences: list[dict[str, Any]], memories: list[dict[str, Any]]) -> str:
    lines = ["# Onyx profile", "", "## Preferences", ""]
    if preferences:
        for item in preferences:
            lines.append(f"- **{item['key']}**: {item['value']}")
    else:
        lines.append("- няма записани предпочитания")
    lines.extend(["", "## Important memories", ""])
    important = [item for item in memories if int(item.get("importance") or 0) >= 3]
    if important:
        for item in important:
            lines.append(
                f"- ({item.get('importance')}/5, {item.get('category')}) {item.get('content')}"
            )
    else:
        lines.append("- няма важни спомени")
    lines.append("")
    return "\n".join(lines)


def render_projects(projects: list[dict[str, Any]]) -> str:
    lines = ["# Onyx projects", ""]
    if not projects:
        lines.append("Няма записани проекти.")
        lines.append("")
        return "\n".join(lines)
    for item in projects:
        lines.append(f"## {item.get('name')}")
        lines.append(f"- status: {item.get('status')}")
        if item.get("summary"):
            lines.append(f"- summary: {item['summary']}")
        if item.get("next_steps"):
            lines.append(f"- next: {item['next_steps']}")
        if item.get("updated_at"):
            lines.append(f"- updated: {_fmt_time(item['updated_at'])}")
        lines.append("")
    return "\n".join(lines)


def render_decisions(decisions: list[dict[str, Any]]) -> str:
    lines = ["# Onyx decisions", ""]
    if not decisions:
        lines.append("Няма записани решения.")
        lines.append("")
        return "\n".join(lines)
    for item in decisions:
        lines.append(f"## {item.get('topic')}")
        lines.append(f"- decision: {item.get('decision')}")
        if item.get("rationale"):
            lines.append(f"- rationale: {item['rationale']}")
        if item.get("created_at"):
            lines.append(f"- created: {_fmt_time(item['created_at'])}")
        lines.append("")
    return "\n".join(lines)


def sync_markdown(
    memory_dir: Path,
    preferences: list[dict[str, Any]],
    memories: list[dict[str, Any]],
    projects: list[dict[str, Any]],
    decisions: list[dict[str, Any]],
) -> dict[str, str]:
    files = {
        "profile.md": render_profile(preferences, memories),
        "projects.md": render_projects(projects),
        "decisions.md": render_decisions(decisions),
    }
    written: dict[str, str] = {}
    for name, content in files.items():
        path = memory_dir / name
        atomic_write(path, content)
        written[name] = str(path)
    return written
