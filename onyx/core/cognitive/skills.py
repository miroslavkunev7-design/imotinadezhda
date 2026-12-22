"""Hot-reload Markdown skills from ONYX_SKILLS_DIR."""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from core.textmatch import stems

FRONTMATTER = re.compile(r"---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|$)", re.DOTALL)


@dataclass
class Skill:
    slug: str
    title: str
    tags: list[str] = field(default_factory=list)
    keywords: list[str] = field(default_factory=list)
    content: str = ""
    path: str = ""
    raw: str = ""
    # Умение само на един агент. Останалите са общи: вградените и тези отпреди отделните папки.
    own: bool = False

    @property
    def made(self) -> bool:
        """Added on this server, not part of Onyx."""
        return self.path.endswith("SKILL.md")

    def public_dict(self) -> dict[str, Any]:
        return {
            "slug": self.slug,
            "title": self.title,
            "tags": self.tags,
            "keywords": self.keywords,
            "path": self.path,
        }


class SkillRegistry:
    def __init__(
        self,
        skills_dir: Path,
        extra_dirs: list[Path] | None = None,
        own_dir: Callable[[str], Path] | None = None,
    ) -> None:
        self.skills_dir = Path(skills_dir)
        self.extra_dirs = [Path(item) for item in (extra_dirs or [])]
        self.own_dir = own_dir

    def load_all(self, agent_id: str | None = None) -> list[Skill]:
        """The common skills and those of this agent. The folders of other agents are not even opened."""
        own = self.own_dir(agent_id) if agent_id and self.own_dir else None
        skills: dict[str, Skill] = {}
        for folder in (own, self.skills_dir, *self.extra_dirs):
            if folder is None or not folder.is_dir():
                continue
            for path in sorted(folder.glob("*.md" if folder == self.skills_dir else "*/SKILL.md")):
                skill = self._parse(path, slug=None if folder == self.skills_dir else path.parent.name)
                if skill and skill.slug not in skills:
                    skill.own = folder == own
                    skills[skill.slug] = skill
        return list(skills.values())

    def list_skills(self) -> list[dict[str, Any]]:
        return [skill.public_dict() for skill in self.load_all()]

    def match(self, query: str, limit: int = 3, skills: list[Skill] | None = None) -> list[Skill]:
        """Skills about the topic of the message. One common word somewhere in the text is not a topic."""
        text = (query or "").lower()
        words = stems(text)
        scored: list[tuple[int, Skill]] = []
        for skill in self.load_all() if skills is None else skills:
            names = [skill.title, skill.slug.replace("-", " "), *skill.tags, *skill.keywords]
            named = len(words & stems(" ".join(names)))
            told = len(words & stems(skill.content))
            exact = sum(3 for name in names if len(name) > 3 and name.lower() in text)
            if named or exact or told >= 2:
                scored.append((exact + 3 * named + told, skill))
        scored.sort(key=lambda item: item[0], reverse=True)
        return [skill for _, skill in scored[:limit]]

    def _parse(self, path: Path, slug: str | None = None) -> Skill | None:
        try:
            raw = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            return None
        meta, body = _split_frontmatter(raw)
        title = str(meta.get("title") or _first_heading(body) or slug or path.stem)
        tags = _as_list(meta.get("tags"))
        keywords = _as_list(meta.get("keywords"))
        return Skill(
            slug=slug or path.stem,
            title=title,
            tags=tags,
            keywords=keywords,
            content=body.strip(),
            path=str(path),
            raw=raw.strip(),
        )


def skills_prompt(skills: list[Skill]) -> str:
    if not skills:
        return "Няма заредени допълнителни умения за тази заявка."
    blocks = []
    for skill in skills:
        blocks.append(f"## Умение: {skill.title} ({skill.slug})\n{skill.content}")
    return "\n\n".join(blocks)


def _split_frontmatter(raw: str) -> tuple[dict[str, Any], str]:
    """The header between two lines of dashes. A list may be on one line or have a dash for each item."""
    found = FRONTMATTER.match(raw)
    if not found:
        return {}, raw
    meta: dict[str, Any] = {}
    key = ""
    for line in found.group(1).splitlines():
        text = line.strip()
        if text.startswith("- ") and key:
            meta[key] = [*_as_list(meta[key]), text[2:].strip().strip("'\"")]
        elif key and str(meta[key]).startswith("[") and not str(meta[key]).endswith("]"):
            # Списък в скоби, продължен на следващия ред.
            meta[key] += f" {text}"
        elif ":" in text and not text.startswith("#"):
            key, _, value = text.partition(":")
            key = key.strip()
            meta[key] = value.strip()
    return meta, raw[found.end() :]


def _as_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [str(item).strip() for item in value if str(item).strip()]
    text = str(value).strip().strip("[]")
    if not text:
        return []
    return [item.strip().strip("'\"") for item in text.split(",") if item.strip()]


def _first_heading(body: str) -> str | None:
    for line in body.splitlines():
        if line.startswith("#"):
            return line.lstrip("#").strip()
    return None
