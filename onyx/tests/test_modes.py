from core.cognitive.modes import get_mode, list_modes, mode_system_prompt, normalize_mode


def test_three_modes_have_bulgarian_structure() -> None:
    modes = {item["id"]: item for item in list_modes()}
    assert set(modes) == {"ops", "strategist", "builder"}
    for item in modes.values():
        assert item["instructions"]
        assert item["structure"]
        assert "1." in item["structure"]


def test_unknown_mode_falls_back_to_ops() -> None:
    assert normalize_mode("unknown") == "ops"
    assert get_mode("strategist")["id"] == "strategist"
    assert "STRATEGIST" in mode_system_prompt("strategist")
