from core.memory.manager import parse_json_object


def test_parse_json_object_accepts_fenced_and_noisy_text() -> None:
    raw = ' noise\n```json\n{"memories": [], "preferences": []}\n```\n'
    parsed = parse_json_object(raw)
    assert parsed == {"memories": [], "preferences": []}


def test_parse_json_object_returns_none_on_garbage() -> None:
    assert parse_json_object("това не е json") is None
    assert parse_json_object("") is None
