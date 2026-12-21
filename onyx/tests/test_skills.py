from pathlib import Path

from core.cognitive.skills import SkillRegistry

ROOT = Path(__file__).resolve().parents[1]


def test_starter_skills_match_real_estate_query() -> None:
    registry = SkillRegistry(ROOT / "skills")
    loaded = {item["slug"] for item in registry.list_skills()}
    assert {
        "real-estate-strategist",
        "creative-ideation",
        "code-architect",
        "executive-brief",
    } <= loaded
    matched = registry.match("стратегия за продажба на апартамент")
    assert matched
    assert matched[0].slug == "real-estate-strategist"


def test_skill_registry_hot_reload(tmp_path: Path) -> None:
    registry = SkillRegistry(tmp_path)
    assert registry.list_skills() == []
    skill_path = tmp_path / "night-ops.md"
    skill_path.write_text(
        "---\ntitle: Night Ops\ntags: нощна, проверка\nkeywords: нощна проверка\n---\n# Night Ops\nНощен чеклист.\n",
        encoding="utf-8",
    )
    loaded = registry.list_skills()
    assert loaded[0]["slug"] == "night-ops"
    matched = registry.match("пусни нощна проверка")
    assert matched[0].slug == "night-ops"
