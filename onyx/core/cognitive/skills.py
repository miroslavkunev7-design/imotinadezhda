"""Hot-reload Markdown skills from ONYX_SKILLS_DIR."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


@dataclass
class Skill:
    slug: str
    title: str
    tags: list[str] = field(default_factory=list)
    keywords: list[str] = field(default_factory=list)
    content: str = ""
    path: str = ""

    def public_dict(self) -> dict[str, Any]:
        return {
            "slug": self.slug,
            "title": self.title,
            "tags": self.tags,
            "keywords": self.keywords,
            "path": self.path,
        }


class SkillRegistry:
    def __init__(self, skills_dir: Path, extra_dirs: list[Path] | None = None) -> None:
        self.skills_dir = Path(skills_dir)
        self.extra_dirs = [Path(item) for item in (extra_dirs or [])]

    def load_all(self) -> list[Skill]:
        skills: list[Skill] = []
        seen: set[str] = set()
        if self.skills_dir.is_dir():
            for path in sorted(self.skills_dir.glob("*.md")):
                skill = self._parse(path)
                if skill and skill.slug not in seen:
                    skills.append(skill)
                    seen.add(skill.slug)
        for directory in self.extra_dirs:
            if not directory.is_dir():
                continue
            for path in sorted(directory.glob("*/SKILL.md")):
                skill = self._parse(path, slug=path.parent.name)
                if skill and skill.slug not in seen:
                    skills.append(skill)
                    seen.add(skill.slug)
        return skills

    def list_skills(self) -> list[dict[str, Any]]:
        return [skill.public_dict() for skill in self.load_all()]

    def match(self, query: str, limit: int = 3) -> list[Skill]:
        text = (query or "").lower()
        scored: list[tuple[int, Skill]] = []
        for skill in self.load_all():
            score = 0
            haystacks = [skill.title.lower(), skill.slug.lower(), skill.content.lower()]
            haystacks.extend(tag.lower() for tag in skill.tags)
            haystacks.extend(keyword.lower() for keyword in skill.keywords)
            if skill.slug.replace("-", " ") in text or skill.slug in text:
                score += 5
            if skill.title.lower() in text:
                score += 4
            for tag in skill.tags:
                if tag.lower() in text:
                    score += 3
            for keyword in skill.keywords:
                if keyword.lower() in text:
                    score += 3
            for token in _tokens(text):
                if any(token in item for item in haystacks):
                    score += 1
            if score:
                scored.append((score, skill))
        scored.sort(key=lambda item: item[0], reverse=True)
        return [skill for _, skill in scored[:limit]]

    def _parse(self, path: Path, slug: str | None = None) -> Skill | None:
        try:
            raw = path.read_text(encoding="utf-8")
        except OSError:
            return None
        meta, body = _split_frontmatter(raw)
        title = str(meta.get("title") or _first_heading(body) or path.stem)
        tags = _as_list(meta.get("tags"))
        keywords = _as_list(meta.get("keywords"))
        return Skill(
            slug=slug or path.stem,
            title=title,
            tags=tags,
            keywords=keywords,
            content=body.strip(),
            path=str(path),
        )


def skills_prompt(skills: list[Skill]) -> str:
    if not skills:
        return "Няма заредени допълнителни умения за тази заявка."
    blocks = []
    for skill in skills:
        blocks.append(f"## Умение: {skill.title} ({skill.slug})\n{skill.content}")
    return "\n\n".join(blocks)


def _split_frontmatter(raw: str) -> tuple[dict[str, Any], str]:
    if not raw.startswith("---"):
        return {}, raw
    parts = raw.split("---", 2)
    if len(parts) < 3:
        return {}, raw
    meta: dict[str, Any] = {}
    for line in parts[1].splitlines():
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        meta[key.strip()] = value.strip().strip("[]")
    return meta, parts[2]


def _as_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [str(item).strip() for item in value if str(item).strip()]
    text = str(value).strip()
    if not text:
        return []
    return [item.strip().strip("'\"") for item in text.split(",") if item.strip()]


def _first_heading(body: str) -> str | None:
    for line in body.splitlines():
        if line.startswith("#"):
            return line.lstrip("#").strip()
    return None


def _tokens(text: str) -> list[str]:
    return [token for token in re.split(r"[^\wа-яА-Я]+", text.lower()) if len(token) >= 4]
