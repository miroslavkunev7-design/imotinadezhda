from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_production_fix_markers() -> None:
    requirements = (ROOT / "requirements.txt").read_text(encoding="utf-8")
    assert "piper-tts>=1.3.0" in requirements
    assert "requests>=2.32.0" in requirements
    db = (ROOT / "core" / "db.py").read_text(encoding="utf-8")
    assert "embedding <=> %s::vector" in db
    sandbox = (ROOT / "core" / "tools" / "code_sandbox.py").read_text(encoding="utf-8")
    assert "chmod(0o777)" in sandbox
    core = (ROOT / "models" / "onyx-core.Modelfile").read_text(encoding="utf-8")
    deep = (ROOT / "models" / "onyx-deep.Modelfile").read_text(encoding="utf-8")
    assert "num_ctx 32768" in core and "num_predict -1" in core
    assert "num_ctx 32768" in deep and "num_predict -1" in deep
    llm = (ROOT / "core" / "llm.py").read_text(encoding="utf-8")
    assert "level.first_token_seconds" in llm and "level.total_seconds" in llm
    stage1 = (ROOT / "scripts" / "stage1-verify.sh").read_text(encoding="utf-8")
    stage2 = (ROOT / "scripts" / "stage2-verify.sh").read_text(encoding="utf-8")
    assert r"grep -qP '[\x{0400}-\x{04FF}]'" in stage1
    assert r"grep -qP '[\x{0400}-\x{04FF}]'" in stage2
    caddy = (ROOT / "Caddyfile").read_text(encoding="utf-8")
    assert "https://127.0.0.1" in caddy
    assert "ONYX_PUBLIC_IP" in caddy
