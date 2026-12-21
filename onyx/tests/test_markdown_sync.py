from pathlib import Path

from core.memory.markdown_sync import atomic_write, sync_markdown


def test_atomic_write_replaces_file(tmp_path: Path) -> None:
    target = tmp_path / "profile.md"
    atomic_write(target, "първо\n")
    atomic_write(target, "второ\n")
    assert target.read_text(encoding="utf-8") == "второ\n"
    leftovers = list(tmp_path.glob("*.tmp"))
    assert leftovers == []


def test_sync_markdown_writes_three_files(tmp_path: Path) -> None:
    written = sync_markdown(
        memory_dir=tmp_path,
        preferences=[{"key": "language", "value": "bg"}],
        memories=[{"category": "preference", "content": "кафе сутрин", "importance": 5}],
        projects=[{"name": "Onyx", "status": "active", "summary": "локален мозък", "next_steps": "преглед"}],
        decisions=[{"topic": "етап", "decision": "Stage 2", "rationale": "памет"}],
    )
    assert set(written) == {"profile.md", "projects.md", "decisions.md"}
    profile = (tmp_path / "profile.md").read_text(encoding="utf-8")
    assert "language" in profile
    assert "кафе сутрин" in profile
    assert "Onyx" in (tmp_path / "projects.md").read_text(encoding="utf-8")
    assert "Stage 2" in (tmp_path / "decisions.md").read_text(encoding="utf-8")
