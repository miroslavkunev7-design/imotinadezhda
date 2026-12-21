from pathlib import Path

SQL_PATH = Path(__file__).resolve().parents[1] / "core" / "migrations" / "003_automations.sql"


def test_automations_migration_filename_and_tables() -> None:
    assert SQL_PATH.name == "003_automations.sql"
    sql = SQL_PATH.read_text(encoding="utf-8")
    assert "CREATE TABLE IF NOT EXISTS automations" in sql
    assert "CREATE TABLE IF NOT EXISTS automation_runs" in sql
    assert "CREATE TABLE IF NOT EXISTS notifications" in sql
    assert "Europe/Sofia" in sql
