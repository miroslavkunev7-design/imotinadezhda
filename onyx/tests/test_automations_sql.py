from pathlib import Path

SQL_PATH = Path(__file__).resolve().parents[1] / "core" / "migrations" / "003_automations.sql"


def test_automations_migration_filename_and_tables() -> None:
    assert SQL_PATH.name == "003_automations.sql"
    sql = SQL_PATH.read_text(encoding="utf-8")
    assert "CREATE TABLE IF NOT EXISTS automations" in sql
    assert "CREATE TABLE IF NOT EXISTS automation_runs" in sql
    assert "CREATE TABLE IF NOT EXISTS notifications" in sql
    assert "prompt_template TEXT NOT NULL" in sql
    assert "webhook_slug TEXT UNIQUE" in sql
    assert "next_run_at TIMESTAMPTZ" in sql
    assert "status IN ('queued', 'running', 'success', 'failed')" in sql
    assert "severity IN ('info', 'warn', 'critical')" in sql
    assert "source_run_id" in sql
