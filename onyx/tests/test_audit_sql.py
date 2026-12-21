from pathlib import Path

SQL_PATH = Path(__file__).resolve().parents[1] / "core" / "migrations" / "002_tool_audit.sql"


def test_audit_migration_is_idempotent() -> None:
    sql = SQL_PATH.read_text(encoding="utf-8")
    assert "CREATE TABLE IF NOT EXISTS tool_audit_log" in sql
    assert "CREATE INDEX IF NOT EXISTS tool_audit_log_created_idx" in sql
